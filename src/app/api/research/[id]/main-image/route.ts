import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as { imageUrl?: string };
    const imageUrl = String(body?.imageUrl || "").trim();

    if (!imageUrl) {
      return NextResponse.json(
        { error: "请提供有效的商品主图地址" },
        { status: 400 }
      );
    }

    const existing = await prisma.productResearch.findUnique({
      where: { id },
      include: { product: { select: { id: true, localSku: true } } },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "未找到对应的选品课题" },
        { status: 404 }
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.productResearch.update({
        where: { id },
        data: { imageUrl },
      });
      if (existing.product) {
        await tx.product.update({
          where: { id: existing.product.id },
          data: { imageUrl },
        });
      }
    });

    return NextResponse.json({
      ok: true,
      imageUrl,
      syncedProductSku: existing.product?.localSku || null,
      message: existing.product?.localSku
        ? `已设为当前课题主图，并同步更新商品主档（${existing.product.localSku}）主图。`
        : "已设为当前选品课题主图，工作台与列表页将立即同步显示。",
    });
  } catch (error) {
    console.error("PATCH /api/research/[id]/main-image error:", error);
    return NextResponse.json(
      { error: "更新商品主图失败，请稍后重试。" },
      { status: 500 }
    );
  }
}
