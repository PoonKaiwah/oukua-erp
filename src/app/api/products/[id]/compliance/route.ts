import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  ensureDefaultComplianceChecklists,
  PRODUCT_FULL_INCLUDE,
  serializeProduct,
} from "@/lib/product-server";
import { parseComplianceFlags } from "@/lib/product-types";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const VALID_STATUSES = new Set([
  "PENDING",
  "IN_PROGRESS",
  "COMPLETED",
  "NOT_APPLICABLE",
]);

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id: productId } = await context.params;
    const prod = await prisma.product.findUnique({
      where: { id: productId },
      select: { id: true, complianceFlags: true },
    });
    if (!prod) {
      return NextResponse.json({ error: "未找到该本地 SKU" }, { status: 404 });
    }

    await ensureDefaultComplianceChecklists(
      productId,
      parseComplianceFlags(prod.complianceFlags)
    );

    const refreshed = await prisma.product.findUniqueOrThrow({
      where: { id: productId },
      include: PRODUCT_FULL_INCLUDE,
    });
    return NextResponse.json({ product: serializeProduct(refreshed) });
  } catch (error) {
    console.error("GET /api/products/[id]/compliance error:", error);
    return NextResponse.json({ error: "读取合规核查表失败" }, { status: 500 });
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { id: productId } = await context.params;
    const body = (await request.json()) as {
      marketplace?: string;
      title?: string;
      requirementType?: string;
      status?: string;
      evidenceNote?: string;
    };

    const title = String(body.title || "").trim();
    if (!title) {
      return NextResponse.json({ error: "请填写合规核查项标题" }, { status: 400 });
    }

    const marketplace =
      body.marketplace === "UK" || body.marketplace === "DE"
        ? body.marketplace
        : "BOTH";
    const requirementType =
      body.requirementType === "AI_SUGGESTED" ? "AI_SUGGESTED" : "STATUTORY";
    const status = VALID_STATUSES.has(String(body.status || "").toUpperCase())
      ? String(body.status).toUpperCase()
      : "PENDING";

    await prisma.complianceChecklist.create({
      data: {
        productId,
        marketplace,
        itemCode: `CUSTOM_${Date.now().toString(36).toUpperCase()}`,
        title,
        requirementType,
        status,
        evidenceNote: String(body.evidenceNote || "").trim() || null,
      },
    });

    const refreshed = await prisma.product.findUniqueOrThrow({
      where: { id: productId },
      include: PRODUCT_FULL_INCLUDE,
    });
    return NextResponse.json(
      { product: serializeProduct(refreshed) },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/products/[id]/compliance error:", error);
    return NextResponse.json({ error: "新增合规核查项失败" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const { id: productId } = await context.params;
    const body = (await request.json()) as {
      checklistId?: string;
      status?: string;
      evidenceNote?: string;
      evidenceFileUrl?: string;
      requirementType?: string;
    };

    const checklistId = String(body.checklistId || "").trim();
    if (!checklistId) {
      return NextResponse.json({ error: "缺少核查项 ID" }, { status: 400 });
    }

    const existing = await prisma.complianceChecklist.findFirst({
      where: { id: checklistId, productId },
    });
    if (!existing) {
      return NextResponse.json({ error: "未找到对应合规核查项" }, { status: 404 });
    }

    const nextStatus =
      body.status && VALID_STATUSES.has(body.status.toUpperCase())
        ? body.status.toUpperCase()
        : existing.status;

    await prisma.complianceChecklist.update({
      where: { id: checklistId },
      data: {
        status: nextStatus,
        evidenceNote:
          body.evidenceNote !== undefined
            ? String(body.evidenceNote || "").trim() || null
            : existing.evidenceNote,
        evidenceFileUrl:
          body.evidenceFileUrl !== undefined
            ? String(body.evidenceFileUrl || "").trim() || null
            : existing.evidenceFileUrl,
        requirementType:
          body.requirementType === "AI_SUGGESTED" ||
          body.requirementType === "STATUTORY"
            ? body.requirementType
            : existing.requirementType,
      },
    });

    const refreshed = await prisma.product.findUniqueOrThrow({
      where: { id: productId },
      include: PRODUCT_FULL_INCLUDE,
    });
    return NextResponse.json({ product: serializeProduct(refreshed) });
  } catch (error) {
    console.error("PUT /api/products/[id]/compliance error:", error);
    return NextResponse.json({ error: "更新合规核查状态失败" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { id: productId } = await context.params;
    const checklistId =
      request.nextUrl.searchParams.get("checklistId")?.trim() || "";
    if (!checklistId) {
      return NextResponse.json({ error: "缺少核查项 ID" }, { status: 400 });
    }

    await prisma.complianceChecklist.deleteMany({
      where: { id: checklistId, productId },
    });

    const refreshed = await prisma.product.findUniqueOrThrow({
      where: { id: productId },
      include: PRODUCT_FULL_INCLUDE,
    });
    return NextResponse.json({ product: serializeProduct(refreshed) });
  } catch (error) {
    console.error("DELETE /api/products/[id]/compliance error:", error);
    return NextResponse.json({ error: "删除合规核查项失败" }, { status: 500 });
  }
}
