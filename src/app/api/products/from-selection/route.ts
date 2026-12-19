import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  buildProductPayloadFromResearch,
  generateNextLocalSku,
  normalizeLocalSkuCode,
  PRODUCT_FULL_INCLUDE,
  serializeProduct,
} from "@/lib/product-server";
import { serializeResearch } from "@/lib/research-serializer";
import { buildEvaluationSummaryDbFields } from "@/lib/seed-data";

export const dynamic = "force-dynamic";

/**
 * POST /api/products/from-selection
 * Converts an approved selection research record into a PREPARING local SKU in Product Center.
 * Strictly deduplicates on `selectionId` (returns existing product without duplicating).
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      selectionId?: string;
      localSku?: string;
    };

    const selectionId = String(body?.selectionId || "").trim();
    if (!selectionId) {
      return NextResponse.json(
        { error: "缺少选品调研记录 ID（selectionId）" },
        { status: 400 }
      );
    }

    // 1. Anti-duplicate check on selectionId
    const existingProduct = await prisma.product.findUnique({
      where: { selectionId },
      include: PRODUCT_FULL_INCLUDE,
    });

    if (existingProduct) {
      return NextResponse.json({
        ok: true,
        alreadyExists: true,
        localSku: existingProduct.localSku,
        product: serializeProduct(existingProduct),
        message: `该选品已完成立项，对应本地 SKU 为「${existingProduct.localSku}」，已自动为您定位避免重复创建。`,
      });
    }

    // 2. Load source selection research
    const research = await prisma.productResearch.findUnique({
      where: { id: selectionId },
      include: {
        competitors: { orderBy: { monthlySales: "desc" } },
        product: true,
      },
    });

    if (!research) {
      return NextResponse.json(
        { error: "未找到对应的选品调研记录" },
        { status: 404 }
      );
    }

    const serializedResearch = serializeResearch(research);
    if (
      serializedResearch.evaluation.quantDecision.overallVerdict === "PENDING" ||
      serializedResearch.evaluation.onsite.sampleCount === 0
    ) {
      return NextResponse.json(
        { error: "请先在区块 B 录入或导入至少 1 条竞品样本后再确认立项。" },
        { status: 400 }
      );
    }
    if (serializedResearch.evaluation.isVetoed) {
      return NextResponse.json(
        {
          error: `当前项目触发一票否决红线，暂不允许立项：${serializedResearch.evaluation.vetoReasons.join(
            "；"
          )}`,
        },
        { status: 400 }
      );
    }

    const customSkuRaw = String(body?.localSku || "").trim();
    const localSku = customSkuRaw
      ? normalizeLocalSkuCode(customSkuRaw)
      : await generateNextLocalSku(research.targetSite);

    if (!localSku || localSku.length < 2) {
      return NextResponse.json(
        { error: "本地 SKU 编码需至少 2 位英文字母或数字（如 HOME-001）" },
        { status: 400 }
      );
    }

    const createdProduct = await prisma.$transaction(async (tx) => {
      await tx.productResearch.update({
        where: { id: research.id },
        data: {
          status: "APPROVED",
          ...buildEvaluationSummaryDbFields(serializedResearch.evaluation),
          isVetoed: false,
          vetoReasons: "[]",
        },
      });

      const payload = buildProductPayloadFromResearch(research, localSku);
      const created = await tx.product.create({
        data: payload,
        include: PRODUCT_FULL_INCLUDE,
      });
      await tx.vocReview.updateMany({
        where: { researchId: research.id, productId: null },
        data: { productId: created.id },
      });
      return created;
    });

    return NextResponse.json(
      {
        ok: true,
        alreadyExists: false,
        localSku: createdProduct.localSku,
        product: serializeProduct(createdProduct),
        message: `已成功立项并生成本地 SKU「${createdProduct.localSku}」，已自动同步至商品与包材中心及运营工作台海运排期看板。`,
      },
      { status: 201 }
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "该本地 SKU 编码已存在，请更换其他唯一编码后再立项。" },
        { status: 409 }
      );
    }
    console.error("POST /api/products/from-selection error:", error);
    return NextResponse.json(
      { error: "选品立项转入商品中心失败，请稍后重试" },
      { status: 500 }
    );
  }
}
