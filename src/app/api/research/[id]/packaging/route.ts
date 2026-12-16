import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAmazonSizeTier } from "@/lib/fba-size-tier";
import { serializeResearch } from "@/lib/research-serializer";
import { buildEvaluationSummaryDbFields } from "@/lib/seed-data";

export const dynamic = "force-dynamic";

interface IncomingBomItem {
  materialName?: string;
  specNote?: string;
  quantityPerUnit?: number;
  unitPriceRmb?: number;
  checked?: boolean;
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as {
      lengthCm?: number;
      widthCm?: number;
      heightCm?: number;
      weightG?: number;
      bareWeightG?: number;
      packagingCostRmb?: number;
      fbaSizeTier?: string;
      ukFbaFeeGbp?: number;
      deFbaFeeEur?: number;
      packagingNote?: string;
      bomItems?: IncomingBomItem[];
    };

    const existing = await prisma.productResearch.findUnique({
      where: { id },
      include: {
        competitors: { orderBy: { monthlySales: "desc" } },
        product: true,
      },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "未找到对应的选品课题" },
        { status: 404 }
      );
    }

    const lengthCm = Math.max(0, Number(body.lengthCm ?? existing.lengthCm) || 0);
    const widthCm = Math.max(0, Number(body.widthCm ?? existing.widthCm) || 0);
    const heightCm = Math.max(0, Number(body.heightCm ?? existing.heightCm) || 0);
    const weightG = Math.max(0, Math.round(Number(body.weightG ?? existing.weightG) || 0));
    const packagingCostRmb = Math.max(
      0,
      Math.round((Number(body.packagingCostRmb ?? existing.packagingCostRmb) || 0) * 100) /
        100
    );

    const ukTier = getAmazonSizeTier("UK", lengthCm, widthCm, heightCm, weightG);
    const deTier = getAmazonSizeTier("DE", lengthCm, widthCm, heightCm, weightG);

    const fbaSizeTier =
      String(body.fbaSizeTier || "").trim() ||
      (existing.targetSite === "DE" ? deTier?.tierLabel : ukTier?.tierLabel) ||
      existing.fbaSizeTier;

    const ukFbaFeeGbp =
      Number(body.ukFbaFeeGbp) > 0
        ? Math.round(Number(body.ukFbaFeeGbp) * 100) / 100
        : ukTier?.ukFeeGbp ?? existing.ukFbaFeeGbp;

    const deFbaFeeEur =
      Number(body.deFbaFeeEur) > 0
        ? Math.round(Number(body.deFbaFeeEur) * 100) / 100
        : deTier?.deFeeEur ?? existing.deFbaFeeEur;

    // 1. Update Research Block C fields
    await prisma.productResearch.update({
      where: { id },
      data: {
        lengthCm,
        widthCm,
        heightCm,
        weightG,
        packagingCostRmb,
        fbaSizeTier,
        ukFbaFeeGbp,
        deFbaFeeEur,
      },
    });

    // 2. If already approved & linked to a Product SKU, synchronize packaging dims & BOM items!
    let syncedProductSku: string | null = null;
    if (existing.product) {
      syncedProductSku = existing.product.localSku;
      const checkedBom = Array.isArray(body.bomItems)
        ? body.bomItems.filter(
            (b) => b && b.checked !== false && String(b.materialName || "").trim()
          )
        : [];

      await prisma.$transaction(async (tx) => {
        await tx.product.update({
          where: { id: existing.product!.id },
          data: {
            packageLengthCm: lengthCm > 0 ? lengthCm : existing.product!.packageLengthCm,
            packageWidthCm: widthCm > 0 ? widthCm : existing.product!.packageWidthCm,
            packageHeightCm: heightCm > 0 ? heightCm : existing.product!.packageHeightCm,
            grossWeightG: weightG > 0 ? weightG : existing.product!.grossWeightG,
            netWeightG:
              Number(body.bareWeightG) > 0
                ? Number(body.bareWeightG)
                : existing.product!.netWeightG,
            packagingNote:
              body.packagingNote?.trim() || existing.product!.packagingNote,
          },
        });

        if (checkedBom.length > 0) {
          await tx.packagingBomItem.deleteMany({
            where: { productId: existing.product!.id },
          });
          await tx.packagingBomItem.createMany({
            data: checkedBom.map((item) => ({
              productId: existing.product!.id,
              materialName: String(item.materialName || "").trim().slice(0, 120),
              specNote: String(item.specNote || "").trim().slice(0, 240) || null,
              quantityPerUnit: Math.max(0.01, Number(item.quantityPerUnit) || 1),
              unitPriceRmb: Math.max(0, Number(item.unitPriceRmb) || 0),
            })),
          });
        }
      });
    }

    // 3. Reload & persist refreshed evaluation summary fields (UK/DE margins, net profit, total score)
    const refreshed = await prisma.productResearch.findUniqueOrThrow({
      where: { id },
      include: {
        competitors: { orderBy: { monthlySales: "desc" } },
        product: true,
      },
    });
    const serialized = serializeResearch(refreshed);
    await prisma.productResearch.update({
      where: { id },
      data: buildEvaluationSummaryDbFields(serialized.evaluation),
    });

    return NextResponse.json({
      ok: true,
      syncedProductSku,
      item: serialized,
      message: syncedProductSku
        ? `已将推荐外包装（${lengthCm}×${widthCm}×${heightCm}cm · ${weightG}g · ${fbaSizeTier}）与包材 BOM 成本（¥${packagingCostRmb.toFixed(
            2
          )}）回写至工作台区块 C，并同步更新商品主档 ${syncedProductSku}。`
        : `已将推荐外包装（${lengthCm}×${widthCm}×${heightCm}cm · ${weightG}g · ${fbaSizeTier}）与包材 BOM 成本（¥${packagingCostRmb.toFixed(
            2
          )}）一键回写至工作台区块 C 并重算英德利润。`,
    });
  } catch (error) {
    console.error("PATCH /api/research/[id]/packaging error:", error);
    return NextResponse.json(
      { error: "回写包材参数到工作台区块 C 失败，请稍后重试。" },
      { status: 500 }
    );
  }
}
