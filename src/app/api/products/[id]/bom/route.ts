import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  PRODUCT_FULL_INCLUDE,
  serializeProduct,
} from "@/lib/product-server";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function fetchFullProduct(productId: string) {
  return prisma.product.findUnique({
    where: { id: productId },
    include: PRODUCT_FULL_INCLUDE,
  });
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { id: productId } = await context.params;
    const prod = await prisma.product.findUnique({
      where: { id: productId },
      select: { id: true },
    });
    if (!prod) {
      return NextResponse.json({ error: "未找到该本地 SKU" }, { status: 404 });
    }

    const body = (await request.json()) as {
      materialName?: string;
      specNote?: string;
      quantityPerUnit?: number;
      unitPriceRmb?: number;
      supplierNote?: string;
    };

    const materialName = String(body.materialName || "").trim();
    if (!materialName) {
      return NextResponse.json(
        { error: "请填写包材耗材名称（如飞机盒、气泡袋、FNSKU 标签）" },
        { status: 400 }
      );
    }

    const quantityPerUnit = Math.max(0.01, Number(body.quantityPerUnit) || 1);
    const unitPriceRmb = Math.max(0, Number(body.unitPriceRmb) || 0);

    await prisma.packagingBomItem.create({
      data: {
        productId,
        materialName,
        specNote: String(body.specNote || "").trim() || null,
        quantityPerUnit,
        unitPriceRmb,
        supplierNote: String(body.supplierNote || "").trim() || null,
      },
    });

    const refreshed = await fetchFullProduct(productId);
    return NextResponse.json(
      { product: refreshed ? serializeProduct(refreshed) : null },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/products/[id]/bom error:", error);
    return NextResponse.json({ error: "添加包材 BOM 失败" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const { id: productId } = await context.params;
    const body = (await request.json()) as {
      bomId?: string;
      materialName?: string;
      specNote?: string;
      quantityPerUnit?: number;
      unitPriceRmb?: number;
      supplierNote?: string;
    };

    const bomId = String(body.bomId || "").trim();
    if (!bomId) {
      return NextResponse.json({ error: "缺少包材项 ID" }, { status: 400 });
    }

    const existing = await prisma.packagingBomItem.findFirst({
      where: { id: bomId, productId },
    });
    if (!existing) {
      return NextResponse.json({ error: "未找到该包材记录" }, { status: 404 });
    }

    await prisma.packagingBomItem.update({
      where: { id: bomId },
      data: {
        materialName:
          typeof body.materialName === "string" && body.materialName.trim()
            ? body.materialName.trim()
            : existing.materialName,
        specNote:
          body.specNote !== undefined
            ? String(body.specNote || "").trim() || null
            : existing.specNote,
        quantityPerUnit:
          body.quantityPerUnit !== undefined
            ? Math.max(0.01, Number(body.quantityPerUnit) || 1)
            : existing.quantityPerUnit,
        unitPriceRmb:
          body.unitPriceRmb !== undefined
            ? Math.max(0, Number(body.unitPriceRmb) || 0)
            : existing.unitPriceRmb,
        supplierNote:
          body.supplierNote !== undefined
            ? String(body.supplierNote || "").trim() || null
            : existing.supplierNote,
      },
    });

    const refreshed = await fetchFullProduct(productId);
    return NextResponse.json({
      product: refreshed ? serializeProduct(refreshed) : null,
    });
  } catch (error) {
    console.error("PUT /api/products/[id]/bom error:", error);
    return NextResponse.json({ error: "更新包材 BOM 失败" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { id: productId } = await context.params;
    const bomId =
      request.nextUrl.searchParams.get("bomId")?.trim() ||
      (await request
        .json()
        .then((b: { bomId?: string }) => String(b?.bomId || "").trim())
        .catch(() => ""));

    if (!bomId) {
      return NextResponse.json({ error: "缺少要删除的包材项 ID" }, { status: 400 });
    }

    await prisma.packagingBomItem.deleteMany({
      where: { id: bomId, productId },
    });

    const refreshed = await fetchFullProduct(productId);
    return NextResponse.json({
      success: true,
      product: refreshed ? serializeProduct(refreshed) : null,
    });
  } catch (error) {
    console.error("DELETE /api/products/[id]/bom error:", error);
    return NextResponse.json({ error: "删除包材 BOM 失败" }, { status: 500 });
  }
}
