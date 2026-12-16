import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { detectOffsiteSignals } from "@/lib/offsite-signals";
import { serializeResearch } from "@/lib/research-serializer";
import { buildEvaluationSummaryDbFields } from "@/lib/seed-data";
import type { CompetitorInput, TrendStatus } from "@/lib/evaluation";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      researchId?: string;
      ukKeyword?: string;
      deKeyword?: string;
      productName?: string;
      trendStatus?: TrendStatus;
      peakMonths?: string;
      existingSources?: string[];
      existingMaxPriceGbp?: number | null;
      existingMaxPriceEur?: number | null;
      existingNotes?: string;
      ukTargetPriceGbp?: number;
      deTargetPriceEur?: number;
      competitors?: CompetitorInput[];
      preserveRadarContext?: boolean;
      forceRefresh?: boolean;
    };

    const researchId = String(body?.researchId || "").trim();
    let dbRecord = researchId
      ? await prisma.productResearch.findUnique({
          where: { id: researchId },
          include: {
            competitors: { orderBy: { monthlySales: "desc" } },
            product: true,
          },
        })
      : null;

    const serializedExisting = dbRecord ? serializeResearch(dbRecord) : null;

    const ukKeyword = String(
      body?.ukKeyword ?? serializedExisting?.ukKeyword ?? ""
    ).trim();
    const deKeyword = String(
      body?.deKeyword ?? serializedExisting?.deKeyword ?? ""
    ).trim();

    if (!ukKeyword && !deKeyword) {
      return NextResponse.json(
        { error: "请先填写英国站核心词或德国站核心词后再检测站外信号。" },
        { status: 400 }
      );
    }

    const result = await detectOffsiteSignals({
      ukKeyword,
      deKeyword,
      productName: body?.productName ?? serializedExisting?.name ?? "",
      trendStatus: body?.trendStatus ?? serializedExisting?.trendStatus ?? "STEADY",
      peakMonths: body?.peakMonths ?? serializedExisting?.peakMonths ?? "",
      existingSources:
        body?.existingSources ?? serializedExisting?.offsiteSources ?? [],
      existingMaxPriceGbp:
        body?.existingMaxPriceGbp ?? serializedExisting?.offsiteMaxPriceGbp ?? null,
      existingMaxPriceEur:
        body?.existingMaxPriceEur ?? serializedExisting?.offsiteMaxPriceEur ?? null,
      existingNotes: body?.existingNotes ?? serializedExisting?.offsiteNotes ?? "",
      ukTargetPriceGbp:
        body?.ukTargetPriceGbp ?? serializedExisting?.ukTargetPriceGbp ?? 0,
      deTargetPriceEur:
        body?.deTargetPriceEur ?? serializedExisting?.deTargetPriceEur ?? 0,
      competitors: body?.competitors ?? serializedExisting?.competitors ?? [],
      preserveRadarContext: Boolean(body?.preserveRadarContext),
      forceRefresh: Boolean(body?.forceRefresh),
    });

    // If researchId exists in SQLite, persist automatically and recalculate evaluation score
    let updatedEvaluation = null;
    if (dbRecord) {
      await prisma.productResearch.update({
        where: { id: dbRecord.id },
        data: {
          ukKeyword,
          deKeyword,
          offsiteSources: JSON.stringify(result.offsiteSources),
          offsiteMaxPriceGbp: result.offsiteMaxPriceGbp,
          offsiteMaxPriceEur: result.offsiteMaxPriceEur,
          offsiteNotes: result.offsiteNotes,
        },
      });

      const refreshed = await prisma.productResearch.findUniqueOrThrow({
        where: { id: dbRecord.id },
        include: {
          competitors: { orderBy: { monthlySales: "desc" } },
          product: true,
        },
      });

      const serializedRefreshed = serializeResearch(refreshed);
      const ev = serializedRefreshed.evaluation;
      updatedEvaluation = ev;

      await prisma.productResearch.update({
        where: { id: dbRecord.id },
        data: buildEvaluationSummaryDbFields(ev),
      });
    }

    return NextResponse.json({
      success: true,
      ...result,
      evaluation: updatedEvaluation,
    });
  } catch (error) {
    console.error("POST /api/offsite-signals error:", error);
    return NextResponse.json(
      { error: "自动检测站外信号失败，请稍后重试。" },
      { status: 500 }
    );
  }
}
