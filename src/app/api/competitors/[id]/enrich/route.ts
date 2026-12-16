import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeCompetitorSite } from "@/lib/competitor-utils";
import { fetchAndEnrichSingleAsin } from "@/lib/competitor-enrich";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as {
      forceRefresh?: boolean;
    };

    const existing = await prisma.competitor.findUnique({
      where: { id },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "未找到对应的竞品记录" },
        { status: 404 }
      );
    }

    const site = normalizeCompetitorSite(existing.site, existing.currency);
    const result = await fetchAndEnrichSingleAsin({
      asin: existing.asin,
      site,
      researchId: existing.researchId,
      competitorId: existing.id,
      forceRefresh: Boolean(body?.forceRefresh),
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("POST /api/competitors/[id]/enrich error:", error);
    return NextResponse.json(
      { error: "单品详情补采失败，请稍后重试或通过 Chrome 插件补采。" },
      { status: 500 }
    );
  }
}
