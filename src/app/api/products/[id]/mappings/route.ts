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
  params: Promise<{ id: string }>;
}

function toNullablePrice(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

async function fetchProductWithMappings(productId: string) {
  return prisma.product.findUnique({
    where: { id: productId },
    include: PRODUCT_FULL_INCLUDE,
  });
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const product = await fetchProductWithMappings(id);
    if (!product) {
      return NextResponse.json({ error: "未找到该本地 SKU" }, { status: 404 });
    }
    return NextResponse.json({
      items: product.mappings.map(serializeMapping),
    });
  } catch (error) {
    console.error("GET /api/products/[id]/mappings error:", error);
    return NextResponse.json(
      { error: "读取平台映射列表失败" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  let conflictCtx = { storeName: "默认主店铺", marketplace: "UK", msku: "" };
  try {
    const { id: productId } = await context.params;
    const product = await prisma.product.findUnique({
      where: { id: productId },
      select: { id: true },
    });
    if (!product) {
      return NextResponse.json({ error: "未找到该本地 SKU" }, { status: 404 });
    }

    const body = (await request.json()) as Record<string, unknown>;
    const marketplace = normalizeMarketplace(body.marketplace);
    if (!marketplace) {
      return NextResponse.json(
        { error: "站点仅支持英国站（UK）或德国站（DE）" },
        { status: 400 }
      );
    }

    const msku = String(body.msku || "").trim();
    if (!msku) {
      return NextResponse.json(
        { error: "请填写平台 MSKU" },
        { status: 400 }
      );
    }

    const storeName = String(body.storeName || "").trim() || "默认主店铺";
    const fnsku = String(body.fnsku || "").trim().toUpperCase() || null;
    const asin = String(body.asin || "").trim().toUpperCase() || null;
    const sellingPrice = toNullablePrice(body.sellingPrice);
    const listingStatus = normalizeListingStatus(body.listingStatus);

    conflictCtx = { storeName, marketplace, msku };

    const created = await prisma.marketplaceMapping.create({
      data: {
        productId,
        marketplace,
        storeName,
        msku,
        fnsku,
        asin,
        sellingPrice,
        listingStatus,
      },
    });

    const refreshed = await fetchProductWithMappings(productId);
    return NextResponse.json(
      {
        mapping: serializeMapping(created),
        product: refreshed ? serializeProduct(refreshed) : null,
      },
      { status: 201 }
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        {
          error: `MSKU 重复冲突：店铺「${conflictCtx.storeName}」在 ${conflictCtx.marketplace} 站点下已绑定 MSKU「${conflictCtx.msku}」，请核对避免重复映射。`,
        },
        { status: 409 }
      );
    }
    console.error("POST /api/products/[id]/mappings error:", error);
    return NextResponse.json(
      { error: "添加平台映射失败，请稍后重试" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  let conflictCtx = { storeName: "默认主店铺", marketplace: "UK", msku: "" };
  try {
    const { id: productId } = await context.params;
    const body = (await request.json()) as Record<string, unknown>;
    const mappingId = String(body.mappingId || body.id || "").trim();
    if (!mappingId) {
      return NextResponse.json(
        { error: "缺少要更新的映射记录 ID（mappingId）" },
        { status: 400 }
      );
    }

    const existing = await prisma.marketplaceMapping.findFirst({
      where: { id: mappingId, productId },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "未找到对应的平台映射记录" },
        { status: 404 }
      );
    }

    const marketplace =
      "marketplace" in body
        ? normalizeMarketplace(body.marketplace)
        : (existing.marketplace as "UK" | "DE");
    if (!marketplace) {
      return NextResponse.json(
        { error: "站点仅支持英国站（UK）或德国站（DE）" },
        { status: 400 }
      );
    }

    const msku =
      "msku" in body ? String(body.msku || "").trim() : existing.msku;
    if (!msku) {
      return NextResponse.json(
        { error: "平台 MSKU 不能为空" },
        { status: 400 }
      );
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

    const refreshed = await fetchProductWithMappings(productId);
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
    console.error("PUT /api/products/[id]/mappings error:", error);
    return NextResponse.json(
      { error: "更新平台映射失败" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { id: productId } = await context.params;
    const mappingId =
      request.nextUrl.searchParams.get("mappingId")?.trim() ||
      (await request
        .json()
        .then((b: { mappingId?: string; id?: string }) =>
          String(b?.mappingId || b?.id || "").trim()
        )
        .catch(() => ""));

    if (!mappingId) {
      return NextResponse.json(
        { error: "缺少要删除的映射 ID" },
        { status: 400 }
      );
    }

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
    const refreshed = await fetchProductWithMappings(productId);

    return NextResponse.json({
      success: true,
      deletedId: mappingId,
      product: refreshed ? serializeProduct(refreshed) : null,
    });
  } catch (error) {
    console.error("DELETE /api/products/[id]/mappings error:", error);
    return NextResponse.json(
      { error: "删除平台映射失败" },
      { status: 500 }
    );
  }
}
