import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { CalibrationPrior, ResearchFormInput } from "@/lib/evaluation";
import { prepareResearchPersistenceData } from "@/lib/seed-data";
import { serializeResearchWithPriors } from "@/lib/research-serializer";
import {
  normalizeAndDedupeCompetitors,
  normalizedRowsToCompetitorInputs,
} from "@/lib/competitor-utils";

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface RouteContext {
  params: Promise<{ id: string }>;
}

async function resolveActiveCalibrationPriors(researchId: string): Promise<{
  uk: CalibrationPrior | null;
  de: CalibrationPrior | null;
}> {
  try {
    const records = await prisma.modelCalibrationRecord.findMany({
      where: {
        isActive: true,
        OR: [{ researchId }, { researchId: null }],
      },
      orderBy: { createdAt: "desc" },
    });
    const pick = (site: "UK" | "DE"): CalibrationPrior | null => {
      const exact = records.find(
        (r) => r.site.toUpperCase() === site && r.researchId === researchId
      );
      const fallback = records.find(
        (r) => r.site.toUpperCase() === site && !r.researchId
      );
      const hit = exact || fallback;
      if (!hit) return null;
      return {
        id: hit.id,
        categoryTag: hit.categoryTag,
        site,
        actualAvgPrice: hit.actualAvgPrice,
        actualReturnRatePct: hit.actualReturnRatePct,
        actualAvgCpc: hit.actualAvgCpc,
        actualFreightPerKg: hit.actualFreightPerKg,
        notes: hit.notes,
        isActive: hit.isActive,
      };
    };
    return { uk: pick("UK"), de: pick("DE") };
  } catch {
    return { uk: null, de: null };
  }
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const [record, calibrationPriors] = await Promise.all([
      prisma.productResearch.findUnique({
        where: { id },
        include: {
          competitors: {
            orderBy: { monthlySales: "desc" },
          },
          snapshots: {
            orderBy: { createdAt: "desc" },
            take: 20,
          },
          product: true,
        },
      }),
      resolveActiveCalibrationPriors(id),
    ]);

    if (!record) {
      return NextResponse.json({ error: "未找到该选品调研记录" }, { status: 404 });
    }

    return NextResponse.json(
      { item: serializeResearchWithPriors(record, { calibrationPriors }) },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (error) {
    console.error("GET /api/research/[id] error:", error);
    return NextResponse.json({ error: "读取选品详情失败" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as ResearchFormInput;

    if (!body?.name || !body.name.trim()) {
      return NextResponse.json({ error: "请填写产品名称" }, { status: 400 });
    }

    const exists = await prisma.productResearch.findUnique({ where: { id } });
    if (!exists) {
      return NextResponse.json({ error: "未找到该选品调研记录" }, { status: 404 });
    }

    const competitors = normalizeAndDedupeCompetitors(
      Array.isArray(body.competitors) ? body.competitors : []
    );
    const { dbFields } = prepareResearchPersistenceData({
      ...body,
      competitors: normalizedRowsToCompetitorInputs(competitors),
    });

    const updated = await prisma.$transaction(async (tx) => {
      await tx.competitor.deleteMany({ where: { researchId: id } });

      return tx.productResearch.update({
        where: { id },
        data: {
          ...dbFields,
          competitors: {
            create: competitors,
          },
        },
        include: {
          competitors: { orderBy: { monthlySales: "desc" } },
          snapshots: { orderBy: { createdAt: "desc" }, take: 20 },
          product: true,
        },
      });
    });

    const calibrationPriors = await resolveActiveCalibrationPriors(id);
    return NextResponse.json({
      item: serializeResearchWithPriors(updated, { calibrationPriors }),
    });
  } catch (error) {
    console.error("PUT /api/research/[id] error:", error);
    const detail = error instanceof Error ? error.message : "";
    return NextResponse.json(
      { error: detail ? `保存选品调研失败：${detail}` : "保存选品调研失败" },
      { status: 500 }
    );
  }
}

export async function DELETE(_request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const exists = await prisma.productResearch.findUnique({ where: { id } });
    if (!exists) {
      return NextResponse.json({ error: "未找到该选品调研记录" }, { status: 404 });
    }

    await prisma.productResearch.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("DELETE /api/research/[id] error:", error);
    return NextResponse.json({ error: "删除选品调研失败" }, { status: 500 });
  }
}
