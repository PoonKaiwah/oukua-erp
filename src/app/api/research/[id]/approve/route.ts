import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { ResearchFormInput } from "@/lib/evaluation";
import {
  buildEvaluationSummaryDbFields,
  prepareResearchPersistenceData,
} from "@/lib/seed-data";
import { serializeResearch } from "@/lib/research-serializer";
import { normalizeAndDedupeCompetitors } from "@/lib/competitor-utils";
import {
  buildProductPayloadFromResearch,
  generateNextLocalSku,
  normalizeLocalSkuCode,
} from "@/lib/product-server";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    let payload: (ResearchFormInput & { localSku?: string }) | null = null;
    let customSkuRaw = "";
    try {
      const json = await request.json();
      if (json && typeof json === "object") {
        if (typeof json.localSku === "string") {
          customSkuRaw = json.localSku.trim();
        }
        if ("name" in json) {
          payload = json as ResearchFormInput & { localSku?: string };
        }
      }
    } catch {
      // Optional body: if omitted, approve using currently persisted DB state
    }

    const existing = await prisma.productResearch.findUnique({
      where: { id },
      include: { competitors: true, product: true },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "未找到该选品调研记录" },
        { status: 404 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      let currentRecord = existing;

      if (payload) {
        const prepared = prepareResearchPersistenceData({
          ...payload,
          status: "APPROVED",
        });

        if (
          prepared.evaluation.quantDecision.overallVerdict === "PENDING" ||
          prepared.evaluation.onsite.sampleCount === 0
        ) {
          throw new Error(
            "PENDING:请先在区块 B 录入或导入至少 1 条竞品样本后再确认立项"
          );
        }
        if (prepared.evaluation.isVetoed) {
          throw new Error(
            `VETO:${prepared.evaluation.vetoReasons.join("；")}`
          );
        }

        const competitors = normalizeAndDedupeCompetitors(
          Array.isArray(payload.competitors) ? payload.competitors : []
        );

        await tx.competitor.deleteMany({ where: { researchId: id } });
        currentRecord = await tx.productResearch.update({
          where: { id },
          data: {
            ...prepared.dbFields,
            status: "APPROVED",
            competitors: {
              create: competitors,
            },
          },
          include: { competitors: true, product: true },
        });
      } else {
        const serialized = serializeResearch(existing);
        if (
          serialized.evaluation.quantDecision.overallVerdict === "PENDING" ||
          serialized.evaluation.onsite.sampleCount === 0
        ) {
          throw new Error(
            "PENDING:请先在区块 B 录入或导入至少 1 条竞品样本后再确认立项"
          );
        }
        if (serialized.evaluation.isVetoed) {
          throw new Error(
            `VETO:${serialized.evaluation.vetoReasons.join("；")}`
          );
        }
        currentRecord = await tx.productResearch.update({
          where: { id },
          data: {
            status: "APPROVED",
            ...buildEvaluationSummaryDbFields(serialized.evaluation),
            isVetoed: false,
            vetoReasons: "[]",
          },
          include: { competitors: true, product: true },
        });
      }

      // Anti-duplicate guard on selectionId: return existing product without creating duplicates
      const existingProduct = await tx.product.findUnique({
        where: { selectionId: currentRecord.id },
      });

      let alreadyExists = false;
      if (existingProduct) {
        alreadyExists = true;
      } else {
        const localSku = customSkuRaw
          ? normalizeLocalSkuCode(customSkuRaw)
          : await generateNextLocalSku(currentRecord.targetSite, tx);

        if (!localSku || localSku.length < 2) {
          throw new Error(
            "SKU:本地 SKU 编码需包含至少 2 位英文字母或数字（如 HOME-001）"
          );
        }

        const createData = buildProductPayloadFromResearch(
          currentRecord,
          localSku
        );
        const createdProd = await tx.product.create({ data: createData });
        await tx.vocReview.updateMany({
          where: { researchId: currentRecord.id, productId: null },
          data: { productId: createdProd.id },
        });
      }

      const finalRecord = await tx.productResearch.findUniqueOrThrow({
        where: { id: currentRecord.id },
        include: {
          competitors: { orderBy: { monthlySales: "desc" } },
          product: true,
        },
      });

      return { finalRecord, alreadyExists };
    });

    const sku = result.finalRecord.product?.localSku ?? null;
    const productId = result.finalRecord.product?.id ?? null;

    return NextResponse.json({
      item: serializeResearch(result.finalRecord),
      sku,
      localSku: sku,
      productId,
      alreadyExists: result.alreadyExists,
      message: result.alreadyExists
        ? `该选品已立项并关联本地 SKU「${sku}」，已防止重复创建，可直接前往商品与包材中心管理。`
        : `立项成功！已生成本地 SKU「${sku}」，并同步写入商品与包材中心（尺寸重量、包材 BOM、合规核查、改款建议）及运营工作台海运排期看板。`,
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("PENDING:")) {
      return NextResponse.json(
        { error: error.message.slice(8) },
        { status: 400 }
      );
    }
    if (error instanceof Error && error.message.startsWith("VETO:")) {
      return NextResponse.json(
        {
          error: `当前项目触发一票否决红线，暂不允许立项：${error.message.slice(
            5
          )}`,
        },
        { status: 400 }
      );
    }
    if (error instanceof Error && error.message.startsWith("SKU:")) {
      return NextResponse.json(
        { error: error.message.slice(4) },
        { status: 400 }
      );
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "该本地 SKU 编码已存在，请更换其他唯一编码后再确认立项。" },
        { status: 409 }
      );
    }
    console.error("POST /api/research/[id]/approve error:", error);
    return NextResponse.json({ error: "确认立项操作失败" }, { status: 500 });
  }
}
