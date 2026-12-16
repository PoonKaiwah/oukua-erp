import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  PRODUCT_FULL_INCLUDE,
  serializeMapping,
  serializeProduct,
} from "@/lib/product-server";
import {
  normalizeListingStatus,
  normalizeMarketplace,
} from "@/lib/product-types";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string; mappingId: string }>;
}

function toNullablePrice(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

export async function PUT(request: NextRequest, context: RouteContext) {
  let conflictCtx = { storeName: "默认主店铺", marketplace: "UK", msku: "" };
  try {
    const { id: productId, mappingId } = await context.params;
    const existing = await prisma.marketplaceMapping.findFirst({
      where: { id: mappingId, productId },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "未找到对应的平台映射记录" },
        { status: 404 }
      );
    }

    const body = (await request.json()) as Record<string, unknown>;
    const marketplace =
      "marketplace" in body
        ? normalizeMarketplace(body.marketplace)
        : (existing.marketplace as "UK" | "DE");
    if (!marketplace) {
      return NextResponse.json(
        { error: "站点仅支持 UK 或 DE" },
        { status: 400 }
      );
    }

    const msku =
      "msku" in body ? String(body.msku || "").trim() : existing.msku;
    if (!msku) {
      return NextResponse.json({ error: "平台 MSKU 不能为空" }, { status: 400 });
    }

    const storeName =
      "storeName" in body
        ? String(body.storeName || "").trim() || "默认主店铺"
        : existing.storeName;

    conflictCtx = { storeName, marketplace, msku };

    const updated = await prisma.marketplaceMapping.update({
      where: { id: mappingId },
      data: {
        marketplace,
        storeName,
        msku,
        fnsku:
          "fnsku" in body
            ? String(body.fnsku || "").trim().toUpperCase() || null
            : existing.fnsku,
        asin:
          "asin" in body
            ? String(body.asin || "").trim().toUpperCase() || null
            : existing.asin,
        sellingPrice:
          "sellingPrice" in body
            ? toNullablePrice(body.sellingPrice)
            : existing.sellingPrice,
        listingStatus:
          "listingStatus" in body
            ? normalizeListingStatus(body.listingStatus)
            : existing.listingStatus,
      },
    });

    const refreshed = await prisma.product.findUnique({
      where: { id: productId },
      include: PRODUCT_FULL_INCLUDE,
    });

    return NextResponse.json({
      mapping: serializeMapping(updated),
      product: refreshed ? serializeProduct(refreshed) : null,
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        {
          error: `MSKU 重复冲突：店铺「${conflictCtx.storeName}」在 ${conflictCtx.marketplace} 站点下已存在 MSKU「${conflictCtx.msku}」，请修改后重试。`,
        },
        { status: 409 }
      );
    }
    console.error("PUT /api/products/[id]/mappings/[mappingId] error:", error);
    return NextResponse.json({ error: "更新平台映射失败" }, { status: 500 });
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const { id: productId, mappingId } = await context.params;
    const existing = await prisma.marketplaceMapping.findFirst({
      where: { id: mappingId, productId },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "未找到对应的平台映射记录" },
        { status: 404 }
      );
    }

    await prisma.marketplaceMapping.delete({ where: { id: mappingId } });
    const refreshed = await prisma.product.findUnique({
      where: { id: productId },
      include: PRODUCT_FULL_INCLUDE,
    });

    return NextResponse.json({
      success: true,
      deletedId: mappingId,
      product: refreshed ? serializeProduct(refreshed) : null,
    });
  } catch (error) {
    console.error("DELETE /api/products/[id]/mappings/[mappingId] error:", error);
    return NextResponse.json({ error: "删除平台映射失败" }, { status: 500 });
  }
}
