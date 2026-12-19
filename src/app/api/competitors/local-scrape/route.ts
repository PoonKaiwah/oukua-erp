import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeResearch } from "@/lib/research-serializer";
import { buildEvaluationSummaryDbFields } from "@/lib/seed-data";
import { normalizeCompetitorSite } from "@/lib/competitor-utils";
import { fetchLocalAmazonSearch } from "@/lib/local-scrapers";
import { sanitizeCompetitorBrand } from "@/lib/brand-utils";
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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shortenKeywordForRetry(keyword: string): string {
  const tokens = keyword
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length <= 3) return keyword.trim();
  return tokens.slice(0, 3).join(" ");
}

function normalizeOrganicToCompetitor(
  item: AmazonOrganicItem,
  site: "UK" | "DE",
  coreKeywords: string[]
): CompetitorInput | null {
  if (item.is_sponsored === true || item.sponsored === true) return null;
  const asin = String(item.asin || "").trim().toUpperCase();
  if (!asin || asin.length < 6) return null;

  const title = String(item.title || "").trim() || `${site} ${asin}`;
  // Never blindly take title's first word as brand; keep "" when unrecognized
  const brand = sanitizeCompetitorBrand(item.brand, { coreKeywords });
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
 * Zero-cost Amazon UK/DE serial paginated organic competitor capture (targetCount: 20–100, default 60)
 * via local open-source scraper (default http://localhost:8001) with partial-save protection.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      researchId?: string;
      site?: "UK" | "DE" | "UK_DE";
      ukKeyword?: string;
      deKeyword?: string;
      targetCount?: number;
    };

    const rawTarget = Number(body?.targetCount);
    const targetCount = Number.isFinite(rawTarget)
      ? Math.max(20, Math.min(100, Math.round(rawTarget)))
      : 60;
    const maxPages = Math.min(6, Math.max(2, Math.ceil(targetCount / 16)));

    const researchId = String(body?.researchId || "").trim();
    const dbResearch = researchId
      ? await prisma.productResearch.findUnique({
          where: { id: researchId },
          include: { competitors: true, product: true },
        })
      : null;

    const ukKeyword = String(body?.ukKeyword ?? dbResearch?.ukKeyword ?? "").trim();
    const deKeyword = String(body?.deKeyword ?? dbResearch?.deKeyword ?? "").trim();
    const coreKeywords = [ukKeyword, deKeyword, dbResearch?.name || ""].filter(Boolean);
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

    const perSiteTarget =
      targets.length === 2 ? Math.max(20, Math.ceil(targetCount / 2)) : targetCount;

    interface SitePaginationResult {
      site: "UK" | "DE";
      domain: string;
      keyword: string;
      ok: boolean;
      pagesFetched: number;
      stoppedByAntiBotPage: number | null;
      blocked: boolean;
      message?: string;
      error?: string;
      fallbackSearchUrl: string;
      items: CompetitorInput[];
    }

    const localSearchResults: SitePaginationResult[] = [];

    // Strictly serial per-site and per-page crawling with 1200-2000ms random jitter
    for (const t of targets) {
      const items: CompetitorInput[] = [];
      const seenAsins = new Set<string>();
      let pagesFetched = 0;
      let stoppedByAntiBotPage: number | null = null;
      let lastBlocked = false;
      let lastMessage: string | undefined;
      let lastError: string | undefined;
      let activeKeyword = t.keyword;
      const fallbackSearchUrl = `https://www.${t.domain}/s?k=${encodeURIComponent(
        t.keyword
      )}`;

      for (let page = 1; page <= maxPages; page++) {
        if (page > 1) {
          const jitterMs = 1200 + Math.floor(Math.random() * 800);
          await sleep(jitterMs);
        }

        let res = await fetchLocalAmazonSearch({
          site: t.site,
          keyword: activeKeyword,
          page,
        });

        // UK HTTP 202 / empty first-page retry: wait 2s and retry once with shortened core keyword
        if (
          page === 1 &&
          t.site === "UK" &&
          (!res.ok || res.blocked || res.items.length === 0)
        ) {
          await sleep(2000);
          const retryKw = shortenKeywordForRetry(activeKeyword);
          activeKeyword = retryKw;
          res = await fetchLocalAmazonSearch({
            site: t.site,
            keyword: retryKw,
            page: 1,
          });
        }

        if (res.blocked || (!res.ok && res.items.length === 0)) {
          lastBlocked = Boolean(res.blocked || res.httpStatus === 202);
          lastMessage = res.message;
          lastError = res.error;
          if (items.length > 0) {
            stoppedByAntiBotPage = page;
          }
          break;
        }

        pagesFetched += 1;
        let addedThisPage = 0;
        for (const raw of res.items) {
          const normalized = normalizeOrganicToCompetitor(
            raw as AmazonOrganicItem,
            t.site,
            coreKeywords
          );
          if (!normalized || seenAsins.has(normalized.asin)) continue;
          seenAsins.add(normalized.asin);
          items.push(normalized);
          addedThisPage += 1;
          if (items.length >= perSiteTarget) break;
        }

        if (items.length >= perSiteTarget || addedThisPage === 0) {
          break;
        }
      }

      localSearchResults.push({
        site: t.site,
        domain: t.domain,
        keyword: t.keyword,
        ok: items.length > 0,
        pagesFetched,
        stoppedByAntiBotPage,
        blocked: lastBlocked,
        message: lastMessage,
        error: lastError,
        fallbackSearchUrl,
        items,
      });
    }

    const allParsed = localSearchResults.flatMap((r) => r.items);
    if (allParsed.length === 0) {
      const primaryFail = localSearchResults[0];
      const blockedMessages = localSearchResults
        .filter((r) => r.blocked && r.message)
        .map((r) => r.message);
      return NextResponse.json(
        {
          ok: false,
          blocked: localSearchResults.some((r) => r.blocked),
          fallbackSite: primaryFail?.site || "UK",
          fallbackSearchUrl: primaryFail?.fallbackSearchUrl || "",
          error:
            blockedMessages.length > 0
              ? blockedMessages.join("；")
              : "未检测到本地开源 Amazon 采集服务（localhost:8001）在线或暂无结果。请点击右上角「API 设置」查看 8001 端口状态，或直接打开亚马逊搜索页用 Chrome 插件一键推送。",
        },
        { status: 422 }
      );
    }

    const sitesFetched = localSearchResults
      .filter((r) => r.items.length > 0)
      .map((r) => r.site);

    const partialNotes = localSearchResults
      .filter((r) => r.stoppedByAntiBotPage !== null)
      .map(
        (r) =>
          `${r.site} 站第 ${r.stoppedByAntiBotPage} 页触发反爬已自动止损`
      );
    const blockedOtherSite = localSearchResults.find(
      (r) => r.items.length === 0 && r.blocked
    );
    if (blockedOtherSite) {
      partialNotes.push(
        `${blockedOtherSite.site} 站触发 HTTP 202 反爬（可点击右侧链接用 Chrome 插件补采）`
      );
    }
    const partialSuffix =
      partialNotes.length > 0 ? `（${partialNotes.join("；")}）` : "";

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
                brand: item.brand || existing.brand,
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
        fallbackSite: blockedOtherSite?.site,
        fallbackSearchUrl: blockedOtherSite?.fallbackSearchUrl,
        competitors: serialized.competitors,
        notice: `已成功抓取并入库 ${allParsed.length} 条（${siteText} · 新增 ${insertedCount} 条、去重更新 ${updatedCount} 条）${partialSuffix}`,
      });
    }

    return NextResponse.json({
      ok: true,
      persisted: false,
      sitesFetched,
      fetchedCount: allParsed.length,
      insertedCount: allParsed.length,
      updatedCount: 0,
      fallbackSite: blockedOtherSite?.site,
      fallbackSearchUrl: blockedOtherSite?.fallbackSearchUrl,
      competitors: allParsed,
      notice: `已成功抓取 ${allParsed.length} 条自然搜索竞品（保存课题后持久化入库）${partialSuffix}`,
    });
  } catch (error) {
    console.error("POST /api/competitors/local-scrape error:", error);
    return NextResponse.json(
      { ok: false, error: "本地开源 Amazon 采集异常，请检查 8001 服务状态。" },
      { status: 500 }
    );
  }
}
