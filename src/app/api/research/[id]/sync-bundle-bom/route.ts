import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeResearch } from "@/lib/research-serializer";
import { buildEvaluationSummaryDbFields } from "@/lib/seed-data";
import type { BundleSchemeItem } from "@/lib/evaluation";

export const dynamic = "force-dynamic";

/**
 * POST /api/research/[id]/sync-bundle-bom
 * One-click sync of a selected anti-price-war Bundle scheme's accessories into:
 * 1) ProductResearch Block C (`packagingCostRmb` increased by accessories RMB cost & score recalculated)
 * 2) Linked Product's `PackagingBomItem` rows in Product Center (if already approved)
 */
export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as {
      scheme?: BundleSchemeItem;
    };

    const scheme = body?.scheme;
    if (!scheme || !Array.isArray(scheme.accessories) || scheme.accessories.length === 0) {
      return NextResponse.json(
        { error: "请提供包含有效搭配小配件的防比价 Bundle 方案。" },
        { status: 400 }
      );
    }

    const record = await prisma.productResearch.findUnique({
      where: { id },
      include: {
        competitors: { orderBy: { monthlySales: "desc" } },
        product: { include: { packagingBomItems: true } },
      },
    });
    if (!record) {
      return NextResponse.json(
        { error: "未找到对应的选品调研课题" },
        { status: 404 }
      );
    }

    const addedCost =
      Math.round(
        scheme.accessories.reduce(
          (sum, a) =>
            sum + Math.max(0, Number(a.unitCostRmb) || 0) * Math.max(1, Number(a.quantityPerUnit) || 1),
          0
        ) * 100
      ) / 100;

    const nextPackagingCostRmb =
      Math.round((Math.max(0, record.packagingCostRmb || 0) + addedCost) * 100) / 100;

    let syncedProductSku: string | null = null;
    let addedBomRows = 0;

    await prisma.$transaction(async (tx) => {
      await tx.productResearch.update({
        where: { id: record.id },
        data: {
          packagingCostRmb: nextPackagingCostRmb,
        },
      });

      if (record.product) {
        syncedProductSku = record.product.localSku;
        const existingNames = new Set(
          record.product.packagingBomItems.map((b) => b.materialName.trim().toLowerCase())
        );

        for (const acc of scheme.accessories) {
          const matName = `[Bundle配件] ${acc.name}`.trim().slice(0, 120);
          if (existingNames.has(matName.toLowerCase())) continue;
          await tx.packagingBomItem.create({
            data: {
              productId: record.product.id,
              materialName: matName,
              specNote: `${scheme.schemeTitle}｜${acc.specNote || "防比价搭配小配件"}`.slice(0, 240),
              quantityPerUnit: Math.max(1, Number(acc.quantityPerUnit) || 1),
              unitPriceRmb: Math.max(0, Number(acc.unitCostRmb) || 0),
              supplierNote: "1688 配套采购 · 国内手工打包",
            },
          });
          addedBomRows += 1;
        }
      }
    });

    const refreshed = await prisma.productResearch.findUniqueOrThrow({
      where: { id: record.id },
      include: {
        competitors: { orderBy: { monthlySales: "desc" } },
        product: true,
      },
    });
    const serialized = serializeResearch(refreshed);
    await prisma.productResearch.update({
      where: { id: record.id },
      data: buildEvaluationSummaryDbFields(serialized.evaluation),
    });

    return NextResponse.json({
      ok: true,
      addedCostRmb: addedCost,
      nextPackagingCostRmb,
      syncedProductSku,
      addedBomRows,
      item: serialized,
      message: syncedProductSku
        ? `已将「${scheme.schemeTitle}」的 ${scheme.accessories.length} 项小配件同步写入商品中心（${syncedProductSku} 新增 ${addedBomRows} 条 BOM），并将区块 C 包材与配件费更新为 ¥${nextPackagingCostRmb.toFixed(2)}。`
        : `已将「${scheme.schemeTitle}」的配件成本 +¥${addedCost.toFixed(2)} 计入区块 C 包材杂费（更新为 ¥${nextPackagingCostRmb.toFixed(2)}）；待立项进入商品中心后自动带入包材 BOM。`,
    });
  } catch (error) {
    console.error("POST /api/research/[id]/sync-bundle-bom error:", error);
    return NextResponse.json(
      { error: "同步 Bundle 配件至包材 BOM 失败，请稍后重试。" },
      { status: 500 }
    );
  }
}
