import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeResearch } from "@/lib/research-serializer";
import {
  cleanCompetitorSamples,
  type MarketplaceSite,
} from "@/lib/competitor-cleaner";
import { analyzeNichePockets } from "@/lib/niche-pocket-analyzer";

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    const record = await prisma.productResearch.findUnique({
      where: { id },
      include: {
        competitors: { orderBy: { monthlySales: "desc" } },
        snapshots: { orderBy: { createdAt: "desc" }, take: 50 },
        product: true,
      },
    });

    if (!record) {
      return NextResponse.json({ error: "未找到该选品调研记录" }, { status: 404 });
    }

    const serialized = serializeResearch(record);
    const quant = serialized.evaluation.quantDecision;

    return NextResponse.json({
      ok: true,
      researchId: id,
      snapshots: record.snapshots.map((s) => ({
        id: s.id,
        site: s.site,
        cleanCount: s.cleanCount,
        medianPrice: s.medianPrice,
        p25Price: s.p25Price,
        medianReviews: s.medianReviews,
        recent90dCount: s.recent90dCount,
        cnSellerRatioPct: s.cnSellerRatioPct,
        avgMonthlyNewReviews: s.avgMonthlyNewReviews,
        createdAt: s.createdAt.toISOString(),
      })),
      drift: {
        uk: quant.uk.cleanResult.driftMetrics,
        de: quant.de.cleanResult.driftMetrics,
      },
      dataSource: "VERIFIED",
    });
  } catch (error) {
    console.error("GET /api/research/[id]/snapshot error:", error);
    return NextResponse.json(
      { error: "读取历史复采快照失败" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest, context: RouteContext) {
  try {
    const { id } = await context.params;
    let requestedSite: MarketplaceSite | "BOTH" = "BOTH";
    try {
      const body = (await request.json()) as { site?: string };
      const s = String(body?.site || "").toUpperCase();
      if (s === "UK" || s === "DE") requestedSite = s;
    } catch {
      // Allow empty POST body -> snapshot both UK & DE
    }

    const record = await prisma.productResearch.findUnique({
      where: { id },
      include: {
        competitors: { orderBy: { monthlySales: "desc" } },
        snapshots: { orderBy: { createdAt: "desc" }, take: 50 },
        product: true,
      },
    });

    if (!record) {
      return NextResponse.json({ error: "未找到该选品调研记录" }, { status: 404 });
    }

    const serialized = serializeResearch(record);
    const targetSites: MarketplaceSite[] =
      requestedSite === "BOTH" ? ["UK", "DE"] : [requestedSite];

    const createdSnapshots = [];
    for (const site of targetSites) {
      const clean = cleanCompetitorSamples(serialized.competitors, site, {
        coreKeywords: [
          site === "DE" ? serialized.deKeyword : serialized.ukKeyword,
          serialized.name,
        ].filter(Boolean),
        snapshots: serialized.snapshots,
      });
      if (clean.cleanSamples.length === 0) continue;

      const pocket = analyzeNichePockets(clean.cleanSamples, site);
      const snap = await prisma.competitorSnapshot.create({
        data: {
          researchId: id,
          site,
          cleanCount: clean.cleanSamples.length,
          medianPrice: pocket.medianPrice ?? 0,
          p25Price: pocket.p25Price ?? 0,
          medianReviews: pocket.medianReviews,
          recent90dCount: clean.recent90dListings.length,
          cnSellerRatioPct: pocket.cnSellerRatioPct,
          avgMonthlyNewReviews: pocket.avgMonthlyNewReviews,
        },
      });
      createdSnapshots.push(snap);
    }

    if (createdSnapshots.length === 0) {
      return NextResponse.json(
        { error: "当前站点暂无有效清洗竞品样本，无法保存复采快照。" },
        { status: 400 }
      );
    }

    const refreshed = await prisma.productResearch.findUniqueOrThrow({
      where: { id },
      include: {
        competitors: { orderBy: { monthlySales: "desc" } },
        snapshots: { orderBy: { createdAt: "desc" }, take: 50 },
        product: true,
      },
    });
    const refreshedSerialized = serializeResearch(refreshed);
    const quant = refreshedSerialized.evaluation.quantDecision;

    return NextResponse.json({
      ok: true,
      researchId: id,
      createdCount: createdSnapshots.length,
      createdSnapshots: createdSnapshots.map((s) => ({
        ...s,
        createdAt: s.createdAt.toISOString(),
      })),
      snapshots: refreshed.snapshots.map((s) => ({
        ...s,
        createdAt: s.createdAt.toISOString(),
      })),
      drift: {
        uk: quant.uk.cleanResult.driftMetrics,
        de: quant.de.cleanResult.driftMetrics,
      },
      dataSource: "VERIFIED",
    });
  } catch (error) {
    console.error("POST /api/research/[id]/snapshot error:", error);
    return NextResponse.json(
      { error: "保存竞品复采快照失败" },
      { status: 500 }
    );
  }
}
