import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildCorsHeaders, corsPreflightResponse } from "@/lib/cors";
import { serializeResearch } from "@/lib/research-serializer";
import { buildEvaluationSummaryDbFields } from "@/lib/seed-data";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function computeMedian(sorted: number[]): number {
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return round2((sorted[mid - 1] + sorted[mid]) / 2);
}

function parseJsonStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((x) => String(x || "").trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

export async function POST(request: NextRequest) {
  const corsHeaders = buildCorsHeaders(request);

  try {
    const body = (await request.json()) as {
      researchId?: string;
      keyword?: string;
      prices?: unknown[];
      offerCount?: number;
      sampleTitles?: unknown[];
      url?: string;
    };

    const rawPrices = Array.isArray(body?.prices) ? body.prices : [];
    const validPrices = rawPrices
      .map((p) => Number(p))
      .filter((n) => Number.isFinite(n) && n >= 3 && n <= 25000)
      .map((n) => round2(n))
      .sort((a, b) => a - b);

    if (validPrices.length === 0) {
      return NextResponse.json(
        { error: "未收到有效的 idealo.de 欧元报价（需 ≥ €3）" },
        { status: 400, headers: corsHeaders }
      );
    }

    const requestedId = String(body?.researchId || "").trim();
    let target = requestedId
      ? await prisma.productResearch.findUnique({
          where: { id: requestedId },
        })
      : null;

    if (!target) {
      target = await prisma.productResearch.findFirst({
        where: { status: "RESEARCHING" },
        orderBy: { updatedAt: "desc" },
      });
    }

    if (!target) {
      target = await prisma.productResearch.findFirst({
        orderBy: { updatedAt: "desc" },
      });
    }

    if (!target) {
      return NextResponse.json(
        { error: "本地 ERP 尚无选品课题，请先新建选品调研后再同步。" },
        { status: 404, headers: corsHeaders }
      );
    }

    const medianPriceEur = computeMedian(validPrices);
    const avgPriceEur = round2(
      validPrices.reduce((sum, n) => sum + n, 0) / validPrices.length
    );
    const minPriceEur = validPrices[0];
    const maxPriceEur = validPrices[validPrices.length - 1];
    const offerCount = Math.max(
      validPrices.length,
      Number.isFinite(Number(body?.offerCount)) ? Math.round(Number(body.offerCount)) : 0
    );

    const keyword = String(body?.keyword || target.deKeyword || "").trim();
    const sampleTitles = (Array.isArray(body?.sampleTitles) ? body.sampleTitles : [])
      .map((t) => String(t || "").replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .slice(0, 5);
    const sourceUrl = String(body?.url || "").trim();

    // Ensure "idealo.de" is lit in offsiteSources JSON
    const currentSources = parseJsonStringArray(target.offsiteSources);
    if (!currentSources.includes("idealo.de")) {
      currentSources.push("idealo.de");
    }

    const nowStr = new Date().toISOString().slice(0, 16).replace("T", " ");
    const idealoSummaryLine = [
      `[idealo.de 插件实采 · ${nowStr}]`,
      keyword ? `词条「${keyword}」` : null,
      `德国站零售中位价 €${medianPriceEur.toFixed(2)}（均价 €${avgPriceEur.toFixed(
        2
      )}，区间 €${minPriceEur.toFixed(2)}–€${maxPriceEur.toFixed(2)}，${
        validPrices.length
      } 条有效报价 / ${offerCount} 商家）`,
      sampleTitles.length > 0 ? `参考品：${sampleTitles.slice(0, 3).join(" / ")}` : null,
      sourceUrl ? `来源：${sourceUrl}` : null,
    ]
      .filter(Boolean)
      .join(" · ");

    const prevNotes = String(target.offsiteNotes || "")
      .replace(/\[idealo\.de 插件实采[^\n]*\n?/g, "")
      .trim();
    const nextNotes = prevNotes
      ? `${idealoSummaryLine}\n${prevNotes}`
      : idealoSummaryLine;

    await prisma.productResearch.update({
      where: { id: target.id },
      data: {
        offsiteMaxPriceEur: medianPriceEur,
        offsiteSources: JSON.stringify(currentSources),
        offsiteNotes: nextNotes.slice(0, 2000),
      },
    });

    const refreshed = await prisma.productResearch.findUniqueOrThrow({
      where: { id: target.id },
      include: {
        competitors: { orderBy: { monthlySales: "desc" } },
        product: true,
      },
    });

    const serialized = serializeResearch(refreshed);
    const ev = serialized.evaluation;

    await prisma.productResearch.update({
      where: { id: target.id },
      data: buildEvaluationSummaryDbFields(ev),
    });

    return NextResponse.json(
      {
        ok: true,
        researchId: target.id,
        researchName: target.name,
        keyword,
        medianPriceEur,
        avgPriceEur,
        minPriceEur,
        maxPriceEur,
        validPriceCount: validPrices.length,
        offerCount,
        offsiteSources: currentSources,
        offsiteNotes: nextNotes,
        totalScore: ev.totalScore,
        grade: ev.grade,
        strategyBadge: ev.strategyBadge,
        evaluation: ev,
      },
      { headers: corsHeaders }
    );
  } catch (error) {
    console.error("POST /api/offsite-signals/idealo-push error:", error);
    return NextResponse.json(
      { error: "同步 idealo.de 德国比价数据失败，请稍后重试。" },
      { status: 500, headers: corsHeaders }
    );
  }
}
