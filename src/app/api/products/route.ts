import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  ensureDefaultComplianceChecklists,
  generateNextLocalSku,
  normalizeLocalSkuCode,
  PRODUCT_FULL_INCLUDE,
  serializeProduct,
} from "@/lib/product-server";
import {
  normalizeProductStatus,
  parseComplianceFlags,
  type ProductStatus,
} from "@/lib/product-types";

export const dynamic = "force-dynamic";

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

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const q = (sp.get("q") || "").trim().toLowerCase();
    const statusFilter = (sp.get("status") || "ALL").trim().toUpperCase();
    const coverageFilter = (sp.get("mappingCoverage") || "ALL")
      .trim()
      .toUpperCase();

    const rows = await prisma.product.findMany({
      orderBy: [{ updatedAt: "desc" }],
      include: PRODUCT_FULL_INCLUDE,
    });

    const allSerialized = rows.map(serializeProduct);

    const stats = {
      total: allSerialized.length,
      preparing: allSerialized.filter((p) => p.status === "PREPARING").length,
      active: allSerialized.filter((p) => p.status === "ACTIVE").length,
      clearance: allSerialized.filter((p) => p.status === "CLEARANCE").length,
      discontinued: allSerialized.filter((p) => p.status === "DISCONTINUED")
        .length,
      hasUkCount: allSerialized.filter((p) =>
        p.mappings.some((m) => m.marketplace === "UK")
      ).length,
      hasDeCount: allSerialized.filter((p) =>
        p.mappings.some((m) => m.marketplace === "DE")
      ).length,
      missingMappings: allSerialized.filter((p) => p.mappings.length === 0)
        .length,
    };

    const filtered = allSerialized.filter((item) => {
      if (statusFilter !== "ALL" && item.status !== statusFilter) {
        return false;
      }

      const hasUk = item.mappings.some((m) => m.marketplace === "UK");
      const hasDe = item.mappings.some((m) => m.marketplace === "DE");

      if (coverageFilter === "HAS_UK" && !hasUk) return false;
      if (coverageFilter === "HAS_DE" && !hasDe) return false;
      if (coverageFilter === "HAS_BOTH" && !(hasUk && hasDe)) return false;
      if (coverageFilter === "MISSING_ANY" && hasUk && hasDe) return false;
      if (coverageFilter === "MISSING_ALL" && item.mappings.length > 0)
        return false;

      if (q) {
        const hay = [
          item.localSku,
          item.nameCn,
          item.nameEn,
          item.keywordsUk,
          item.keywordsDe,
          ...item.mappings.flatMap((m) => [m.msku, m.asin, m.fnsku, m.storeName]),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });

    return NextResponse.json({
      items: filtered,
      stats,
      suggestedNextSku: await generateNextLocalSku("UK_DE"),
    });
  } catch (error) {
    console.error("GET /api/products error:", error);
    return NextResponse.json(
      { error: "获取商品中心列表失败" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const nameCn = String(body.nameCn || "").trim();
    if (!nameCn) {
      return NextResponse.json(
        { error: "请填写中文品名" },
        { status: 400 }
      );
    }

    const rawSku = String(body.localSku || "").trim();
    const localSku = rawSku
      ? normalizeLocalSkuCode(rawSku)
      : await generateNextLocalSku("UK_DE");

    if (!localSku || localSku.length < 2) {
      return NextResponse.json(
        { error: "本地 SKU 编码需包含至少 2 位英文字母或数字（如 HOME-001）" },
        { status: 400 }
      );
    }

    const status: ProductStatus = normalizeProductStatus(body.status);
    const complianceFlags = parseComplianceFlags(body.complianceFlags);

    const created = await prisma.product.create({
      data: {
        localSku,
        nameCn,
        nameEn: String(body.nameEn || "").trim() || null,
        imageUrl: String(body.imageUrl || "").trim() || null,
        status,
        netWeightG: toNullableFloat(body.netWeightG),
        packageLengthCm: toNullableFloat(body.packageLengthCm),
        packageWidthCm: toNullableFloat(body.packageWidthCm),
        packageHeightCm: toNullableFloat(body.packageHeightCm),
        grossWeightG: toNullableFloat(body.grossWeightG),
        packagingNote: String(body.packagingNote || "").trim() || null,
        fnskuFileUrl: String(body.fnskuFileUrl || "").trim() || null,
        sourcingUrl: String(body.sourcingUrl || "").trim() || null,
        defaultPurchasePrice: toNullableFloat(body.defaultPurchasePrice),
        moq: toNullableInt(body.moq),
        estimatedHeadFreight: toNullableFloat(body.estimatedHeadFreight),
        qcLaborCostRmb: toNullableFloat(body.qcLaborCostRmb) ?? 1.2,
        supplierLeadTimeDays: toNullableInt(body.supplierLeadTimeDays) ?? 7,
        peakSeasonStartDate: String(body.peakSeasonStartDate || "").trim() || null,
        ukSellingPriceGbp: toNullableFloat(body.ukSellingPriceGbp),
        deSellingPriceEur: toNullableFloat(body.deSellingPriceEur),
        customsNameCn: String(body.customsNameCn || "").trim() || null,
        customsNameEn: String(body.customsNameEn || "").trim() || null,
        hsCode: String(body.hsCode || "").trim() || null,
        declaredValueUsd: toNullableFloat(body.declaredValueUsd),
        complianceFlags: JSON.stringify(complianceFlags),
        keywordsUk: String(body.keywordsUk || "").trim() || null,
        keywordsDe: String(body.keywordsDe || "").trim() || null,
        painPointsNote: String(body.painPointsNote || "").trim() || null,
      },
      include: PRODUCT_FULL_INCLUDE,
    });

    await ensureDefaultComplianceChecklists(created.id, complianceFlags);
    const refreshed = await prisma.product.findUniqueOrThrow({
      where: { id: created.id },
      include: PRODUCT_FULL_INCLUDE,
    });

    return NextResponse.json(
      { item: serializeProduct(refreshed) },
      { status: 201 }
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        { error: "该本地 SKU 编码已存在，请更换唯一编码（如 HOME-002）。" },
        { status: 409 }
      );
    }
    console.error("POST /api/products error:", error);
    return NextResponse.json(
      { error: "创建本地 SKU 失败，请稍后重试" },
      { status: 500 }
    );
  }
}
