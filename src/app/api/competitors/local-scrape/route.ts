import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeResearch } from "@/lib/research-serializer";
import { buildEvaluationSummaryDbFields } from "@/lib/seed-data";
import { normalizeCompetitorSite } from "@/lib/competitor-utils";
import { fetchLocalAmazonSearch } from "@/lib/local-scrapers";
import type { CompetitorInput } from "@/lib/evaluation";

export const dynamic = "force-dynamic";

interface AmazonOrganicItem {
  position?: number;
  asin?: string;
  title?: string;
  brand?: string;
  thumbnail?: string;
  image?: string;
  image_url?: string;
  price?: string | number | { value?: number; raw?: string };
  extracted_price?: number;
  rating?: number | string;
  reviews?: number | string;
  reviews_count?: number | string;
  ratings_total?: number | string;
  bought_last_month?: string | number;
  bought_past_month?: string | number;
  recent_sales?: string | number;
  sales_volume?: string | number;
  is_sponsored?: boolean;
  sponsored?: boolean;
  offers_count?: number | string;
  sellers_count?: number | string;
}

function parseNumericPrice(extracted: unknown, rawPrice: unknown): number {
  if (typeof extracted === "number" && Number.isFinite(extracted) && extracted > 0) {
    return Math.round(extracted * 100) / 100;
  }
  if (typeof rawPrice === "number" && Number.isFinite(rawPrice) && rawPrice > 0) {
    return Math.round(rawPrice * 100) / 100;
  }
  if (rawPrice && typeof rawPrice === "object") {
    const obj = rawPrice as { value?: unknown; raw?: unknown };
    if (typeof obj.value === "number" && Number.isFinite(obj.value) && obj.value > 0) {
      return Math.round(obj.value * 100) / 100;
    }
    if (typeof obj.raw === "string") {
      return parseNumericPrice(undefined, obj.raw);
    }
  }
  if (typeof rawPrice === "string") {
    let cleaned = rawPrice.replace(/[£€$¥\s]/g, "").trim();
    if (!cleaned) return 0;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
      cleaned = cleaned.replace(/\./g, "").replace(",", ".");
    } else if (/^\d+,\d{1,2}$/.test(cleaned)) {
      cleaned = cleaned.replace(",", ".");
    } else {
      cleaned = cleaned.replace(/,/g, "");
    }
    const n = Number.parseFloat(cleaned);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
  }
  return 0;
}

function parseSafeFloat(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const cleaned = val.replace(",", ".").replace(/[^0-9.]/g, "");
    const n = Number.parseFloat(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function parseSafeInt(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) {
    return Math.max(0, Math.round(val));
  }
  if (typeof val === "string") {
    const cleaned = val.replace(/[.,\s]/g, "").replace(/[^0-9]/g, "");
    const n = Number.parseInt(cleaned, 10);
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  }
  return 0;
}

function parseBoughtPastMonth(rawBadge: unknown, reviewsCount: number): number {
  if (typeof rawBadge === "number" && Number.isFinite(rawBadge) && rawBadge > 0) {
    return Math.round(rawBadge);
  }
  const text = String(rawBadge || "").trim();
  if (text) {
    const lower = text.toLowerCase();
    const kMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*(?:k|tsd\.?)\s*\+?/i);
    if (kMatch) {
      const n = Number.parseFloat(kMatch[1].replace(",", "."));
      if (Number.isFinite(n) && n > 0) return Math.round(n * 1000);
    }
    const numMatch = lower.match(/(\d{1,3}(?:[.,]\d{3})+|\d+)\s*\+?/);
    if (numMatch) {
      const n = Number.parseInt(numMatch[1].replace(/[.,]/g, ""), 10);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  if (reviewsCount > 0) {
    return Math.max(30, Math.min(1200, Math.round(reviewsCount * 0.45)));
  }
  return 50;
}

function inferBrand(rawBrand: unknown, title: string): string {
  const b = String(rawBrand || "").trim();
  if (b && b.toLowerCase() !== "unknown" && b.toLowerCase() !== "generic") {
    return b.slice(0, 40);
  }
  const tokens = title
    .replace(/[【】\[\]()（）]/g, " ")
    .split(/[\s\-|,–—/:]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  for (const tok of tokens.slice(0, 3)) {
    if (
      tok.length >= 2 &&
      tok.length <= 24 &&
      !/^\d+$/.test(tok) &&
      !/^(new|202\d|set|pack|pcs|stück|er|for|für|the|der|die|das|with|mit)$/i.test(tok)
    ) {
      return tok;
    }
  }
  return "未知品牌";
}

function normalizeOrganicToCompetitor(
  item: AmazonOrganicItem,
  site: "UK" | "DE"
): CompetitorInput | null {
  if (item.is_sponsored === true || item.sponsored === true) return null;
  const asin = String(item.asin || "").trim().toUpperCase();
  if (!asin || asin.length < 6) return null;

  const title = String(item.title || "").trim() || `${site} ${asin}`;
  const brand = inferBrand(item.brand, title);
  const imageUrl = String(item.thumbnail || item.image || item.image_url || "").trim();
  const price = parseNumericPrice(item.extracted_price, item.price);
  const rating = Math.min(5, Math.max(0, parseSafeFloat(item.rating)));
  const reviewsCount = parseSafeInt(
    item.reviews ?? item.reviews_count ?? item.ratings_total
  );
  const monthlySales = parseBoughtPastMonth(
    item.bought_last_month ??
      item.bought_past_month ??
      item.recent_sales ??
      item.sales_volume,
    reviewsCount
  );
  const sellersCount = Math.max(
    1,
    parseSafeInt(item.sellers_count ?? item.offers_count ?? 1) || 1
  );

  return {
    site,
    asin,
    brand,
    title,
    imageUrl,
    price,
    currency: site === "DE" ? "EUR" : "GBP",
    monthlySales,
    reviewsCount,
    rating,
    sellersCount,
    fbaFee: 0,
    weightG: 0,
    lengthCm: 0,
    widthCm: 0,
    heightCm: 0,
    listingDate: "",
  };
}

/**
 * POST /api/competitors/local-scrape
 * Zero-cost Amazon UK/DE Top-20 organic competitor capture via local open-source
 * `omkarcloud/amazon-scraper` (default http://localhost:8001).
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      researchId?: string;
      site?: "UK" | "DE" | "UK_DE";
      ukKeyword?: string;
      deKeyword?: string;
    };

    const researchId = String(body?.researchId || "").trim();
    const dbResearch = researchId
      ? await prisma.productResearch.findUnique({
          where: { id: researchId },
          include: { competitors: true, product: true },
        })
      : null;

    const ukKeyword = String(body?.ukKeyword ?? dbResearch?.ukKeyword ?? "").trim();
    const deKeyword = String(body?.deKeyword ?? dbResearch?.deKeyword ?? "").trim();
    const requestedSite = String(body?.site || dbResearch?.targetSite || "UK").toUpperCase();

    const targets: Array<{ site: "UK" | "DE"; keyword: string; domain: string }> = [];
    if (requestedSite === "UK") {
      if (!ukKeyword) {
        return NextResponse.json(
          { ok: false, error: "请先在区块 A 填写「英国站核心词（en-GB）」后再采集。" },
          { status: 400 }
        );
      }
      targets.push({ site: "UK", keyword: ukKeyword, domain: "amazon.co.uk" });
    } else if (requestedSite === "DE") {
      if (!deKeyword) {
        return NextResponse.json(
          { ok: false, error: "请先在区块 A 填写「德国站核心词（de-DE）」后再采集。" },
          { status: 400 }
        );
      }
      targets.push({ site: "DE", keyword: deKeyword, domain: "amazon.de" });
    } else {
      if (ukKeyword) targets.push({ site: "UK", keyword: ukKeyword, domain: "amazon.co.uk" });
      if (deKeyword) targets.push({ site: "DE", keyword: deKeyword, domain: "amazon.de" });
      if (targets.length === 0) {
        return NextResponse.json(
          { ok: false, error: "请先在区块 A 填写英国或德国核心词后再采集。" },
          { status: 400 }
        );
      }
    }

    const localSearchResults = await Promise.all(
      targets.map(async (t) => {
        const res = await fetchLocalAmazonSearch({ site: t.site, keyword: t.keyword });
        const items: CompetitorInput[] = [];
        const seenAsins = new Set<string>();
        for (const raw of res.items) {
          const normalized = normalizeOrganicToCompetitor(raw as AmazonOrganicItem, t.site);
          if (!normalized || seenAsins.has(normalized.asin)) continue;
          seenAsins.add(normalized.asin);
          items.push(normalized);
          if (items.length >= 20) break;
        }
        return {
          site: t.site,
          domain: t.domain,
          ok: items.length > 0,
          blocked: Boolean(res.blocked),
          message: res.message,
          error: res.error,
          items,
        };
      })
    );

    const allParsed = localSearchResults.flatMap((r) => r.items);
    if (allParsed.length === 0) {
      const blockedMessages = localSearchResults
        .filter((r) => r.blocked && r.message)
        .map((r) => r.message);
      return NextResponse.json(
        {
          ok: false,
          error:
            blockedMessages.length > 0
              ? blockedMessages.join("；")
              : "未检测到本地开源 Amazon 采集服务（localhost:8001）在线或暂无结果。请点击右上角「API 设置」查看 8001 端口状态，或直接使用免费 Chrome 插件一键推送。",
        },
        { status: 422 }
      );
    }

    const sitesFetched = localSearchResults
      .filter((r) => r.items.length > 0)
      .map((r) => r.site);

    if (dbResearch) {
      let insertedCount = 0;
      let updatedCount = 0;
      const existingMap = new Map(
        dbResearch.competitors.map((c) => [
          `${normalizeCompetitorSite(c.site, c.currency)}:${c.asin.toUpperCase()}`,
          c,
        ])
      );

      await prisma.$transaction(async (tx) => {
        for (const item of allParsed) {
          const site = item.site === "DE" ? "DE" : "UK";
          const asin = item.asin.toUpperCase();
          const existing = existingMap.get(`${site}:${asin}`);
          if (existing) {
            await tx.competitor.update({
              where: { id: existing.id },
              data: {
                site,
                currency: site === "DE" ? "EUR" : "GBP",
                brand: item.brand !== "未知品牌" ? item.brand : existing.brand,
                title: item.title || existing.title,
                imageUrl: item.imageUrl || existing.imageUrl,
                price: item.price > 0 ? item.price : existing.price,
                monthlySales: item.monthlySales > 0 ? item.monthlySales : existing.monthlySales,
                reviewsCount: item.reviewsCount > 0 ? item.reviewsCount : existing.reviewsCount,
                rating: item.rating > 0 ? item.rating : existing.rating,
                sellersCount: Math.max(existing.sellersCount, item.sellersCount ?? 1),
              },
            });
            updatedCount += 1;
          } else {
            await tx.competitor.create({
              data: {
                researchId: dbResearch.id,
                site,
                asin,
                brand: item.brand,
                title: item.title,
                imageUrl: item.imageUrl || "",
                price: item.price,
                currency: site === "DE" ? "EUR" : "GBP",
                monthlySales: item.monthlySales,
                reviewsCount: item.reviewsCount,
                rating: item.rating,
                sellersCount: item.sellersCount ?? 1,
                fbaFee: 0,
                weightG: 0,
                lengthCm: 0,
                widthCm: 0,
                heightCm: 0,
                listingDate: "",
              },
            });
            insertedCount += 1;
          }
        }
      });

      const refreshed = await prisma.productResearch.findUniqueOrThrow({
        where: { id: dbResearch.id },
        include: {
          competitors: { orderBy: { monthlySales: "desc" } },
          product: true,
        },
      });
      const serialized = serializeResearch(refreshed);
      await prisma.productResearch.update({
        where: { id: dbResearch.id },
        data: buildEvaluationSummaryDbFields(serialized.evaluation),
      });

      const siteText = sitesFetched
        .map((s) => (s === "DE" ? "德国站 DE" : "英国站 UK"))
        .join(" + ");

      return NextResponse.json({
        ok: true,
        persisted: true,
        sitesFetched,
        fetchedCount: allParsed.length,
        insertedCount,
        updatedCount,
        competitors: serialized.competitors,
        notice: `本地开源 Amazon 服务（8001）免费补采完成（${siteText}）：抓取前 ${allParsed.length} 条，新增 ${insertedCount} 条、去重更新 ${updatedCount} 条（0 成本）。`,
      });
    }

    return NextResponse.json({
      ok: true,
      persisted: false,
      sitesFetched,
      fetchedCount: allParsed.length,
      insertedCount: allParsed.length,
      updatedCount: 0,
      competitors: allParsed,
      notice: `本地开源 Amazon 服务（8001）已免费获取 ${allParsed.length} 条自然搜索竞品，保存课题后持久化入库。`,
    });
  } catch (error) {
    console.error("POST /api/competitors/local-scrape error:", error);
    return NextResponse.json(
      { ok: false, error: "本地开源 Amazon 采集异常，请检查 8001 服务状态。" },
      { status: 500 }
    );
  }
}
