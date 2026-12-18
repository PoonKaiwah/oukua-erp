import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { CalibrationPrior, ResearchFormInput } from "@/lib/evaluation";
import { prepareResearchPersistenceData } from "@/lib/seed-data";
import {
  serializeResearch,
  serializeResearchWithPriors,
} from "@/lib/research-serializer";
import { buildCorsHeaders, corsPreflightResponse } from "@/lib/cors";
import {
  normalizeAndDedupeCompetitors,
  normalizedRowsToCompetitorInputs,
} from "@/lib/competitor-utils";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

export async function GET(request: NextRequest) {
  const corsHeaders = buildCorsHeaders(request);
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const grade = searchParams.get("grade");
    const targetSite = searchParams.get("targetSite");
    const q = searchParams.get("q")?.trim().toLowerCase();

    const [records, activeCalibrations] = await Promise.all([
      prisma.productResearch.findMany({
        include: {
          competitors: {
            orderBy: { monthlySales: "desc" },
          },
          snapshots: {
            orderBy: { createdAt: "desc" },
            take: 15,
          },
          product: true,
        },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.modelCalibrationRecord.findMany({
        where: { isActive: true },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const pickPrior = (
      researchId: string,
      site: "UK" | "DE"
    ): CalibrationPrior | null => {
      const exact = activeCalibrations.find(
        (c) => c.site.toUpperCase() === site && c.researchId === researchId
      );
      const fallback = activeCalibrations.find(
        (c) => c.site.toUpperCase() === site && !c.researchId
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

    let items = records.map((rec) =>
      serializeResearchWithPriors(rec, {
        calibrationPriors: {
          uk: pickPrior(rec.id, "UK"),
          de: pickPrior(rec.id, "DE"),
        },
      })
    );

    // Default scientific sort: Verdict tier -> Annualized ROIC -> Monte Carlo profit probability
    items.sort(
      (a, b) =>
        (b.evaluation.sortPriorityKey ?? 0) -
        (a.evaluation.sortPriorityKey ?? 0)
    );

    if (status && status !== "ALL") {
      items = items.filter((item) => item.status === status);
    }
    if (grade && grade !== "ALL") {
      items = items.filter((item) => item.evaluation.grade === grade);
    }
    if (targetSite && targetSite !== "ALL") {
      items = items.filter((item) => item.targetSite === targetSite);
    }
    if (q) {
      items = items.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.ukKeyword.toLowerCase().includes(q) ||
          item.deKeyword.toLowerCase().includes(q)
      );
    }

    return NextResponse.json(
      { items },
      {
        headers: {
          ...corsHeaders,
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (error) {
    console.error("GET /api/research error:", error);
    return NextResponse.json(
      { error: "获取选品调研列表失败" },
      { status: 500, headers: corsHeaders }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = (await request.json()) as ResearchFormInput & {
      signalKind?: string;
      signalChannel?: string;
    };
    if (!rawBody?.name || !rawBody.name.trim()) {
      return NextResponse.json(
        { error: "请填写产品名称" },
        { status: 400 }
      );
    }

    // Server-side fallback preset for dual-track when signalKind/signalChannel is provided
    let resolvedTrack = rawBody.strategyTrack;
    let resolvedWindowDays = rawBody.eventWindowDays;
    if (!resolvedTrack) {
      if (rawBody.signalKind === "POLICY_RECALL") {
        resolvedTrack = "AIR_FAST_TRACK";
        resolvedWindowDays = resolvedWindowDays ?? 45;
      } else if (rawBody.signalChannel === "WEATHER_TRIGGER") {
        resolvedTrack = "AIR_FAST_TRACK";
        resolvedWindowDays = resolvedWindowDays ?? 30;
      } else if (rawBody.signalKind === "TREND_72H") {
        resolvedTrack = "AIR_FAST_TRACK";
        resolvedWindowDays = resolvedWindowDays ?? 45;
      } else {
        resolvedTrack = "SEA_LONG_TERM";
      }
    }
    const body: ResearchFormInput = {
      ...rawBody,
      strategyTrack: resolvedTrack,
      eventWindowDays: resolvedWindowDays,
    };

    const competitors = normalizeAndDedupeCompetitors(
      Array.isArray(body.competitors) ? body.competitors : []
    );
    const { dbFields } = prepareResearchPersistenceData({
      ...body,
      competitors: normalizedRowsToCompetitorInputs(competitors),
    });

    const created = await prisma.productResearch.create({
      data: {
        ...dbFields,
        competitors: {
          create: competitors,
        },
      },
      include: {
        competitors: { orderBy: { monthlySales: "desc" } },
        product: true,
      },
    });

    return NextResponse.json(
      { item: serializeResearch(created) },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/research error:", error);
    return NextResponse.json(
      { error: "创建选品调研失败" },
      { status: 500 }
    );
  }
}
