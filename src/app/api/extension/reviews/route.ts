import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildCorsHeaders, corsPreflightResponse } from "@/lib/cors";

export const dynamic = "force-dynamic";

interface IncomingReviewItem {
  rating?: number;
  title?: string;
  content?: string;
  asin?: string;
  marketplace?: string;
}

export async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

/**
 * GET /api/extension/reviews?researchId=...&productId=...
 * Fetches stored 1-3 star negative reviews pushed by Chrome Extension or pasted manually.
 */
export async function GET(request: NextRequest) {
  const corsHeaders = buildCorsHeaders(request);
  try {
    const researchId = request.nextUrl.searchParams.get("researchId")?.trim();
    const productId = request.nextUrl.searchParams.get("productId")?.trim();

    if (!researchId && !productId) {
      return NextResponse.json({ items: [] }, { headers: corsHeaders });
    }

    const where = researchId
      ? { researchId }
      : { productId: productId || undefined };

    const items = await prisma.vocReview.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 60,
    });

    return NextResponse.json({ items }, { headers: corsHeaders });
  } catch (error) {
    console.error("GET /api/extension/reviews error:", error);
    return NextResponse.json(
      { error: "读取差评样本失败" },
      { status: 500, headers: corsHeaders }
    );
  }
}

/**
 * POST /api/extension/reviews
 * Receives 1–3 star competitor or own-listing negative reviews pushed from Chrome Extension
 * (amazon.co.uk / amazon.de) OR pasted manually in Selection Research / Operations Workbench.
 */
export async function POST(request: NextRequest) {
  const corsHeaders = buildCorsHeaders(request);
  try {
    const body = (await request.json()) as {
      productId?: string;
      researchId?: string;
      marketplace?: string;
      asin?: string;
      source?: string;
      rawText?: string; // Convenience: multi-line manual paste
      reviews?: IncomingReviewItem[];
    };

    const productId = String(body.productId || "").trim() || null;
    let researchId = String(body.researchId || "").trim() || null;
    const defaultMp =
      String(body.marketplace || "UK").toUpperCase() === "DE" ? "DE" : "UK";
    const defaultAsin = String(body.asin || "").trim().toUpperCase();
    const source =
      String(body.source || "EXTENSION").toUpperCase() === "MANUAL"
        ? "MANUAL"
        : "EXTENSION";

    // When pushed from Chrome Extension without explicit ID, bind to latest RESEARCHING selection topic
    if (!productId && !researchId && source === "EXTENSION") {
      const latestResearch = await prisma.productResearch.findFirst({
        where: { status: "RESEARCHING" },
        orderBy: { updatedAt: "desc" },
        select: { id: true },
      });
      if (latestResearch) {
        researchId = latestResearch.id;
      }
    }

    const itemsToCreate: Array<{
      productId: string | null;
      researchId: string | null;
      marketplace: string;
      asin: string;
      rating: number;
      title: string;
      content: string;
      source: string;
    }> = [];

    if (Array.isArray(body.reviews) && body.reviews.length > 0) {
      for (const r of body.reviews) {
        const content = String(r.content || "").trim();
        if (!content) continue;
        const rating = Math.min(3, Math.max(1, Math.round(Number(r.rating) || 2)));
        itemsToCreate.push({
          productId,
          researchId,
          marketplace:
            String(r.marketplace || defaultMp).toUpperCase() === "DE"
              ? "DE"
              : "UK",
          asin: String(r.asin || defaultAsin).trim().toUpperCase(),
          rating,
          title: String(r.title || "").trim().slice(0, 140),
          content: content.slice(0, 2000),
          source,
        });
      }
    } else if (typeof body.rawText === "string" && body.rawText.trim()) {
      const blocks = body.rawText
        .split(/\n{2,}|^-{3,}$/m)
        .map((s) => s.trim())
        .filter((s) => s.length >= 6);
      const lines =
        blocks.length > 1
          ? blocks
          : body.rawText
              .split(/\n+/)
              .map((s) => s.trim())
              .filter((s) => s.length >= 6);

      for (const text of lines.slice(0, 40)) {
        itemsToCreate.push({
          productId,
          researchId,
          marketplace: defaultMp,
          asin: defaultAsin,
          rating: 2,
          title: "",
          content: text.slice(0, 2000),
          source: "MANUAL",
        });
      }
    }

    if (itemsToCreate.length === 0) {
      return NextResponse.json(
        { error: "未检测到有效差评内容，请粘贴至少一条 1–3 星差评文本" },
        { status: 400, headers: corsHeaders }
      );
    }

    const created = await prisma.$transaction(
      itemsToCreate.map((item) => prisma.vocReview.create({ data: item }))
    );

    return NextResponse.json(
      {
        ok: true,
        researchId,
        productId,
        insertedCount: created.length,
        items: created,
        message: `已收录 ${created.length} 条差评样本，可在选品工作台或运营工作台一键生成自包装改款建议。`,
      },
      { status: 201, headers: corsHeaders }
    );
  } catch (error) {
    console.error("POST /api/extension/reviews error:", error);
    return NextResponse.json(
      { error: "接收差评样本失败，请稍后重试" },
      { status: 500, headers: corsHeaders }
    );
  }
}
