import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PRODUCT_FULL_INCLUDE, serializeProduct } from "@/lib/product-server";
import {
  normalizeProductStatus,
  parseComplianceFlags,
} from "@/lib/product-types";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

function toNullableFloat(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function toNullableInt(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : null;
}

function toNullableString(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s : null;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const row = await prisma.product.findUnique({
      where: { id },
      include: PRODUCT_FULL_INCLUDE,
    });

    if (!row) {
      return NextResponse.json({ error: "未找到该本地 SKU" }, { status: 404 });
    }

    return NextResponse.json({ item: serializeProduct(row) });
  } catch (error) {
    console.error("GET /api/products/[id] error:", error);
    return NextResponse.json(
      { error: "读取商品主档详情失败" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "未找到该本地 SKU" }, { status: 404 });
    }

    const body = (await request.json()) as Record<string, unknown>;

    // Enforce immutability of localSku after creation
    if (
      typeof body.localSku === "string" &&
      body.localSku.trim() &&
      body.localSku.trim().toUpperCase() !== existing.localSku
    ) {
      return NextResponse.json(
        { error: "本地 SKU 编码创建后不可修改，以保障采购与销量映射一致性。" },
        { status: 400 }
      );
    }

    const data: Record<string, unknown> = {};

    if ("nameCn" in body) {
      const nameCn = String(body.nameCn || "").trim();
      if (!nameCn) {
        return NextResponse.json(
          { error: "中文品名不能为空" },
          { status: 400 }
        );
      }
      data.nameCn = nameCn;
    }
    if ("nameEn" in body) data.nameEn = toNullableString(body.nameEn);
    if ("imageUrl" in body) data.imageUrl = toNullableString(body.imageUrl);
    if ("status" in body) data.status = normalizeProductStatus(body.status);

    // Packaging & logistics
    if ("netWeightG" in body) data.netWeightG = toNullableFloat(body.netWeightG);
    if ("packageLengthCm" in body)
      data.packageLengthCm = toNullableFloat(body.packageLengthCm);
    if ("packageWidthCm" in body)
      data.packageWidthCm = toNullableFloat(body.packageWidthCm);
    if ("packageHeightCm" in body)
      data.packageHeightCm = toNullableFloat(body.packageHeightCm);
    if ("grossWeightG" in body)
      data.grossWeightG = toNullableFloat(body.grossWeightG);
    if ("packagingNote" in body)
      data.packagingNote = toNullableString(body.packagingNote);
    if ("fnskuFileUrl" in body)
      data.fnskuFileUrl = toNullableString(body.fnskuFileUrl);

    // Supply chain
    if ("sourcingUrl" in body)
      data.sourcingUrl = toNullableString(body.sourcingUrl);
    if ("defaultPurchasePrice" in body)
      data.defaultPurchasePrice = toNullableFloat(body.defaultPurchasePrice);
    if ("moq" in body) data.moq = toNullableInt(body.moq);
    if ("estimatedHeadFreight" in body)
      data.estimatedHeadFreight = toNullableFloat(body.estimatedHeadFreight);
    if ("qcLaborCostRmb" in body)
      data.qcLaborCostRmb = toNullableFloat(body.qcLaborCostRmb) ?? 1.2;
    if ("supplierLeadTimeDays" in body)
      data.supplierLeadTimeDays = toNullableInt(body.supplierLeadTimeDays) ?? 7;
    if ("peakSeasonStartDate" in body)
      data.peakSeasonStartDate = toNullableString(body.peakSeasonStartDate);
    if ("ukSellingPriceGbp" in body)
      data.ukSellingPriceGbp = toNullableFloat(body.ukSellingPriceGbp);
    if ("deSellingPriceEur" in body)
      data.deSellingPriceEur = toNullableFloat(body.deSellingPriceEur);
    if ("ukFbaStock" in body)
      data.ukFbaStock = toNullableInt(body.ukFbaStock) ?? 0;
    if ("deFbaStock" in body)
      data.deFbaStock = toNullableInt(body.deFbaStock) ?? 0;
    if ("ukDailySales" in body)
      data.ukDailySales = toNullableFloat(body.ukDailySales) ?? 0;
    if ("deDailySales" in body)
      data.deDailySales = toNullableFloat(body.deDailySales) ?? 0;

    // Customs & compliance
    if ("customsNameCn" in body)
      data.customsNameCn = toNullableString(body.customsNameCn);
    if ("customsNameEn" in body)
      data.customsNameEn = toNullableString(body.customsNameEn);
    if ("hsCode" in body) data.hsCode = toNullableString(body.hsCode);
    if ("declaredValueUsd" in body)
      data.declaredValueUsd = toNullableFloat(body.declaredValueUsd);
    if ("complianceFlags" in body) {
      data.complianceFlags = JSON.stringify(
        parseComplianceFlags(body.complianceFlags)
      );
    }

    // Operations assets
    if ("keywordsUk" in body)
      data.keywordsUk = toNullableString(body.keywordsUk);
    if ("keywordsDe" in body)
      data.keywordsDe = toNullableString(body.keywordsDe);
    if ("painPointsNote" in body)
      data.painPointsNote = toNullableString(body.painPointsNote);

    const updated = await prisma.product.update({
      where: { id },
      data,
      include: PRODUCT_FULL_INCLUDE,
    });

    return NextResponse.json({
      success: true,
      item: serializeProduct(updated),
    });
  } catch (error) {
    console.error("PUT /api/products/[id] error:", error);
    return NextResponse.json(
      { error: "保存商品主档修改失败，请稍后重试" },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "未找到该本地 SKU" }, { status: 404 });
    }

    await prisma.product.delete({ where: { id } });
    return NextResponse.json({ success: true, deletedId: id });
  } catch (error) {
    console.error("DELETE /api/products/[id] error:", error);
    return NextResponse.json(
      { error: "删除本地 SKU 失败" },
      { status: 500 }
    );
  }
}
