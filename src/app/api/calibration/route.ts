import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function toNonNegative(val: unknown, fallback = 0): number {
  if (val === undefined || val === null || val === "") return fallback;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const siteParam = (sp.get("site") || "").trim().toUpperCase();
    const researchId = (sp.get("researchId") || "").trim();
    const activeOnly = sp.get("activeOnly") === "1" || sp.get("activeOnly") === "true";

    const where: Record<string, unknown> = {};
    if (siteParam === "UK" || siteParam === "DE") {
      where.site = siteParam;
    }
    if (researchId) {
      where.researchId = researchId;
    }
    if (activeOnly) {
      where.isActive = true;
    }

    const items = await prisma.modelCalibrationRecord.findMany({
      where,
      orderBy: [{ isActive: "desc" }, { createdAt: "desc" }],
    });

    return NextResponse.json({
      ok: true,
      items: items.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
        dataSource: "CALIBRATED",
      })),
    });
  } catch (error) {
    console.error("GET /api/calibration error:", error);
    return NextResponse.json(
      { error: "读取实盘校准记录失败" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      id?: string;
      researchId?: string | null;
      categoryTag?: string;
      site?: string;
      actualAvgPrice?: number;
      actualReturnRatePct?: number;
      actualAvgCpc?: number;
      actualFreightPerKg?: number;
      notes?: string | null;
      isActive?: boolean;
    };

    const site = String(body?.site || "").trim().toUpperCase();
    if (site !== "UK" && site !== "DE") {
      return NextResponse.json(
        { error: "site 必须为 UK 或 DE" },
        { status: 400 }
      );
    }

    const categoryTag = String(body?.categoryTag || "").trim();
    if (!categoryTag) {
      return NextResponse.json(
        { error: "请填写类目标签（categoryTag）" },
        { status: 400 }
      );
    }

    const researchId =
      typeof body.researchId === "string" && body.researchId.trim()
        ? body.researchId.trim()
        : null;

    const payload = {
      researchId,
      categoryTag,
      site,
      actualAvgPrice: toNonNegative(body.actualAvgPrice, 0),
      actualReturnRatePct: Math.min(60, toNonNegative(body.actualReturnRatePct, 0)),
      actualAvgCpc: toNonNegative(body.actualAvgCpc, 0),
      actualFreightPerKg: toNonNegative(body.actualFreightPerKg, 0),
      notes: typeof body.notes === "string" ? body.notes.trim() || null : null,
      isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
    };

    const record = body.id
      ? await prisma.modelCalibrationRecord.update({
          where: { id: body.id },
          data: payload,
        })
      : await prisma.modelCalibrationRecord.create({
          data: payload,
        });

    return NextResponse.json({
      ok: true,
      item: {
        ...record,
        createdAt: record.createdAt.toISOString(),
        dataSource: "CALIBRATED",
      },
    });
  } catch (error) {
    console.error("POST /api/calibration error:", error);
    return NextResponse.json(
      { error: "保存实盘校准记录失败" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    let id = (request.nextUrl.searchParams.get("id") || "").trim();
    if (!id) {
      try {
        const body = (await request.json()) as { id?: string };
        id = String(body?.id || "").trim();
      } catch {
        // ignore empty body
      }
    }

    if (!id) {
      return NextResponse.json(
        { error: "请提供要删除的校准记录 id" },
        { status: 400 }
      );
    }

    const exists = await prisma.modelCalibrationRecord.findUnique({
      where: { id },
    });
    if (!exists) {
      return NextResponse.json(
        { error: "未找到对应的实盘校准记录" },
        { status: 404 }
      );
    }

    await prisma.modelCalibrationRecord.delete({ where: { id } });
    return NextResponse.json({ ok: true, deletedId: id });
  } catch (error) {
    console.error("DELETE /api/calibration error:", error);
    return NextResponse.json(
      { error: "删除实盘校准记录失败" },
      { status: 500 }
    );
  }
}
