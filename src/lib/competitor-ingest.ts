import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { buildCorsHeaders } from "@/lib/cors";
import { serializeResearch } from "@/lib/research-serializer";
import { getAmazonSizeTier, resolveAmazonSizeTierLabel } from "@/lib/fba-size-tier";
import { normalizeCompetitorSite } from "@/lib/competitor-utils";
import { resolveLaunchDateAndDays } from "@/lib/listing-date-utils";
import { classifyMarketItemCycle } from "@/lib/market-analyzer";
import { buildEvaluationSummaryDbFields } from "@/lib/seed-data";
import {
  translateBatchServer,
  type IncomingTranslateItem,
} from "@/lib/translate-server";

export interface PushedCompetitorRaw {
  asin?: string;
  title?: string;
  brand?: string;
  price?: number | string;
  currency?: string;
  monthly_sales?: number | string;
  monthlySales?: number | string;
  sales_growth_rate_pct?: number | string | null;
  salesGrowthRatePct?: number | string | null;
  reviews_count?: number | string;
  reviewsCount?: number | string;
  monthly_new_reviews?: number | string;
  monthlyNewReviews?: number | string;
  rating?: number | string;
  sellers_count?: number | string;
  sellersCount?: number | string;
  seller_origin?: string;
  sellerOrigin?: string;
  variation_count?: number | string;
  variationCount?: number | string;
  image_url?: string;
  imageUrl?: string;
  fba_fee?: number | string;
  fbaFee?: number | string;
  weight_g?: number | string;
  weightG?: number | string;
  length_cm?: number | string;
  lengthCm?: number | string;
  width_cm?: number | string;
  widthCm?: number | string;
  height_cm?: number | string;
  heightCm?: number | string;
  size_tier?: string;
  sizeTier?: string;
  listing_date?: string;
  listingDate?: string;
  launchDate?: string;
  days_since_launch?: number | string | null;
  daysSinceLaunch?: number | string | null;
  daysListed?: number | string | null;
  sub_category?: string;
  subCategory?: string;
  bsr_rank?: number | string | null;
  bsrRank?: number | string | null;
  listing_badges?: string[] | string;
  listingBadges?: string[] | string;
  bullet_points?: string;
  bulletPoints?: string;
  tech_specs?: string;
  techSpecs?: string;
  critical_reviews?: string[];
  criticalReviews?: string[];
  cycle_type?: string;
  cycleType?: string;
  cycle_badge?: string;
  cycleBadge?: string;
  site?: string;
}

function toSafeNumber(val: unknown, fallback = 0): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val !== "string") return fallback;
  let cleaned = val.replace(/[£€¥$%\s]/g, "").trim();
  if (!cleaned) return fallback;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (/^\d+,\d{1,2}$/.test(cleaned)) {
    cleaned = cleaned.replace(",", ".");
  } else {
    cleaned = cleaned.replace(/,/g, "");
  }
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : fallback;
}

function toOptionalNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = toSafeNumber(val, Number.NaN);
  return Number.isFinite(n) ? n : null;
}

function inferBrandFromTitle(brand: string, title: string): string {
  const b = (brand || "").trim();
  if (b && b.toLowerCase() !== "unknown") return b;
  const t = (title || "").trim();
  if (!t) return "未知品牌";
  const firstToken = t.split(/[\s\-|,–—]+/)[0]?.trim() || "";
  if (
    firstToken.length >= 2 &&
    firstToken.length <= 24 &&
    !/^\d+$/.test(firstToken)
  ) {
    return firstToken;
  }
  return "未知品牌";
}

function parseBadgesList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(raw.map((x) => String(x || "").trim()).filter(Boolean))
    );
  }
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return Array.from(
          new Set(parsed.map((x) => String(x || "").trim()).filter(Boolean))
        );
      }
    } catch {
      return raw
        .split(/[,;|/]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return [];
}

/**
 * Shared handler for BOTH `POST /api/competitors/batch` and `POST /api/competitors/push`:
 * - Reconciles bidirectional `listingDate` <-> `daysSinceLaunch` using real live system Date
 * - Auto-classifies seasonal/evergreen cycle attributes
 * - Auto-estimates FBA fee & size tier when package dims/weight are provided
 * - Batch translates titles & subcategories into `TranslationCache` so Block B displays Chinese immediately
 */
export async function handleCompetitorsBatchIngest(request: NextRequest) {
  const corsHeaders = buildCorsHeaders(request);

  try {
    const body = (await request.json()) as {
      researchId?: string;
      site?: string;
      items?: PushedCompetitorRaw[];
    };

    const rawItems = Array.isArray(body?.items) ? body.items : [];
    if (rawItems.length === 0) {
      return NextResponse.json(
        { error: "未收到可导入的竞品数据（items 为空）" },
        { status: 400, headers: corsHeaders }
      );
    }

    const defaultSite =
      String(body?.site || "UK").toUpperCase() === "DE" ? "DE" : "UK";

    // Locate target researchId, or auto-select latest RESEARCHING (fallback: latest overall)
    let targetResearch = body?.researchId
      ? await prisma.productResearch.findUnique({
          where: { id: body.researchId },
          include: { competitors: true, product: true },
        })
      : null;

    if (!targetResearch) {
      targetResearch = await prisma.productResearch.findFirst({
        where: { status: "RESEARCHING" },
        orderBy: { updatedAt: "desc" },
        include: { competitors: true, product: true },
      });
    }

    if (!targetResearch) {
      targetResearch = await prisma.productResearch.findFirst({
        orderBy: { updatedAt: "desc" },
        include: { competitors: true, product: true },
      });
    }

    if (!targetResearch) {
      return NextResponse.json(
        { error: "ERP 中暂无选品课题，请先在首页新建一条选品调研后再推送。" },
        { status: 404, headers: corsHeaders }
      );
    }

    const dedupedIncoming = new Map<
      string,
      { site: "UK" | "DE"; asin: string; raw: PushedCompetitorRaw }
    >();
    for (const item of rawItems) {
      const asin = String(item?.asin || "").trim().toUpperCase();
      if (!asin || asin.length < 6) continue;
      const site = normalizeCompetitorSite(item.site || defaultSite, item.currency);
      dedupedIncoming.set(`${site}:${asin}`, { site, asin, raw: item });
    }

    if (dedupedIncoming.size === 0) {
      return NextResponse.json(
        { error: "推送列表中未包含有效的 ASIN 编号" },
        { status: 400, headers: corsHeaders }
      );
    }

    let insertedCount = 0;
    let updatedCount = 0;
    const now = new Date();
    const translatableQueue: IncomingTranslateItem[] = [];

    const existingBySiteAsin = new Map(
      targetResearch.competitors.map((c) => [
        `${normalizeCompetitorSite(c.site, c.currency)}:${c.asin.toUpperCase()}`,
        c,
      ])
    );

    await prisma.$transaction(async (tx) => {
      for (const [compositeKey, { site, asin, raw }] of dedupedIncoming.entries()) {
        const currency = site === "DE" ? "EUR" : "GBP";
        const lang: "en" | "de" = site === "DE" ? "de" : "en";

        const title = String(raw.title || "").trim();
        const brand = inferBrandFromTitle(String(raw.brand || ""), title);
        const imageUrl = String(raw.image_url ?? raw.imageUrl ?? "").trim();
        const price = Math.max(0, toSafeNumber(raw.price, 0));
        const monthlySales = Math.max(
          0,
          Math.round(toSafeNumber(raw.monthly_sales ?? raw.monthlySales, 0))
        );
        const salesGrowthRatePct = toOptionalNumber(
          raw.sales_growth_rate_pct ?? raw.salesGrowthRatePct
        );
        const reviewsCount = Math.max(
          0,
          Math.round(toSafeNumber(raw.reviews_count ?? raw.reviewsCount, 0))
        );
        const monthlyNewReviews = Math.max(
          0,
          Math.round(
            toSafeNumber(raw.monthly_new_reviews ?? raw.monthlyNewReviews, 0)
          )
        );
        const rating = Math.min(5, Math.max(0, toSafeNumber(raw.rating, 0)));
        const hasExplicitSellers =
          raw.sellers_count !== undefined || raw.sellersCount !== undefined;
        const sellersCount = Math.max(
          1,
          Math.round(toSafeNumber(raw.sellers_count ?? raw.sellersCount, 1))
        );
        const sellerOrigin = String(raw.seller_origin ?? raw.sellerOrigin ?? "")
          .trim()
          .toUpperCase()
          .slice(0, 40);
        const variationCount = Math.max(
          1,
          Math.round(toSafeNumber(raw.variation_count ?? raw.variationCount, 1))
        );
        const weightG = Math.max(0, toSafeNumber(raw.weight_g ?? raw.weightG, 0));
        const lengthCm = Math.max(
          0,
          toSafeNumber(raw.length_cm ?? raw.lengthCm, 0)
        );
        const widthCm = Math.max(0, toSafeNumber(raw.width_cm ?? raw.widthCm, 0));
        const heightCm = Math.max(
          0,
          toSafeNumber(raw.height_cm ?? raw.heightCm, 0)
        );

        const subCategory = String(raw.sub_category ?? raw.subCategory ?? "")
          .trim()
          .slice(0, 160);
        const bsrRankRaw = toOptionalNumber(raw.bsr_rank ?? raw.bsrRank);
        const bsrRank =
          bsrRankRaw !== null && bsrRankRaw > 0 ? Math.round(bsrRankRaw) : null;

        const incomingBadges = parseBadgesList(
          raw.listing_badges ?? raw.listingBadges
        );
        const bulletPoints = String(raw.bullet_points ?? raw.bulletPoints ?? "")
          .trim()
          .slice(0, 3000);
        const techSpecs = String(raw.tech_specs ?? raw.techSpecs ?? "")
          .trim()
          .slice(0, 3000);
        const rawCritical = raw.critical_reviews ?? raw.criticalReviews;
        const incomingCriticalReviews = Array.isArray(rawCritical)
          ? Array.from(
              new Set(
                rawCritical
                  .map((r) => String(r || "").trim().slice(0, 360))
                  .filter((r) => r.length >= 6)
              )
            ).slice(0, 20)
          : [];

        // Bidirectional launchDate <-> daysSinceLaunch auto-calculation on live system date
        const rawDateInput = String(
          raw.listing_date ?? raw.listingDate ?? raw.launchDate ?? ""
        ).trim();
        const rawDaysInput = toOptionalNumber(
          raw.days_since_launch ?? raw.daysSinceLaunch ?? raw.daysListed
        );
        const reconciledDate = resolveLaunchDateAndDays({
          listingDate: rawDateInput,
          daysSinceLaunch: rawDaysInput,
          now,
        });

        let fbaFee = Math.max(0, toSafeNumber(raw.fba_fee ?? raw.fbaFee, 0));
        let sizeTier = String(raw.size_tier ?? raw.sizeTier ?? "")
          .trim()
          .slice(0, 80);

        const existing = existingBySiteAsin.get(compositeKey);
        const mergedWeightG = weightG > 0 ? weightG : existing?.weightG ?? 0;
        const mergedLengthCm = lengthCm > 0 ? lengthCm : existing?.lengthCm ?? 0;
        const mergedWidthCm = widthCm > 0 ? widthCm : existing?.widthCm ?? 0;
        const mergedHeightCm = heightCm > 0 ? heightCm : existing?.heightCm ?? 0;

        if (
          mergedWeightG > 0 ||
          (mergedLengthCm > 0 && mergedWidthCm > 0 && mergedHeightCm > 0)
        ) {
          const tierInfo = getAmazonSizeTier(
            site,
            mergedLengthCm,
            mergedWidthCm,
            mergedHeightCm,
            mergedWeightG
          );
          if (fbaFee === 0 && (existing?.fbaFee ?? 0) === 0 && tierInfo) {
            fbaFee = tierInfo.estimatedFbaFee;
          }
          if (!sizeTier && tierInfo) {
            sizeTier = tierInfo.tierLabel;
          }
        }
        if (!sizeTier && existing?.sizeTier) {
          sizeTier = existing.sizeTier;
        }
        sizeTier = resolveAmazonSizeTierLabel({
          site,
          sizeTier,
          lengthCm: mergedLengthCm,
          widthCm: mergedWidthCm,
          heightCm: mergedHeightCm,
          weightG: mergedWeightG,
        });

        const effectiveTitle = title || existing?.title || `${brand} ${asin}`;
        const effectiveSubCategory = subCategory || existing?.subCategory || "";

        // Auto-detect cycle type & badge (if not explicitly supplied)
        let cycleType = String(raw.cycle_type ?? raw.cycleType ?? "").trim();
        let cycleBadge = String(raw.cycle_badge ?? raw.cycleBadge ?? "").trim();
        if (!cycleType) {
          const inferredCycle = classifyMarketItemCycle(
            effectiveTitle,
            "",
            effectiveSubCategory,
            now
          );
          cycleType = inferredCycle.cycleType;
          cycleBadge = inferredCycle.cycleBadge;
        }

        if (effectiveTitle) {
          translatableQueue.push({ text: effectiveTitle, lang });
        }
        if (effectiveSubCategory) {
          translatableQueue.push({ text: effectiveSubCategory, lang });
        }
        if (sizeTier) {
          translatableQueue.push({ text: sizeTier, lang });
        }

        if (existing) {
          // Merge date cleanly with existing values if incoming lacked date
          const mergedDate =
            reconciledDate.listingDate || reconciledDate.daysSinceLaunch !== null
              ? reconciledDate
              : resolveLaunchDateAndDays({
                  listingDate: existing.listingDate,
                  daysSinceLaunch: existing.daysSinceLaunch,
                  now,
                });

          // Merge badges without losing prior ones
          let mergedBadgesJson = existing.listingBadges || "[]";
          if (incomingBadges.length > 0) {
            const prevBadges = parseBadgesList(existing.listingBadges);
            mergedBadgesJson = JSON.stringify(
              Array.from(new Set([...prevBadges, ...incomingBadges]))
            );
          }

          // Merge 1–3 star critical reviews non-destructively (up to 20 per competitor)
          let mergedCriticalJson = existing.criticalReviewsJson || "[]";
          if (incomingCriticalReviews.length > 0) {
            let prevReviews: string[] = [];
            try {
              const p = JSON.parse(existing.criticalReviewsJson || "[]");
              if (Array.isArray(p)) prevReviews = p.map(String);
            } catch {}
            mergedCriticalJson = JSON.stringify(
              Array.from(new Set([...incomingCriticalReviews, ...prevReviews])).slice(0, 20)
            );
          }

          await tx.competitor.update({
            where: { id: existing.id },
            data: {
              site,
              currency,
              brand: brand !== "未知品牌" ? brand : existing.brand,
              title: title || existing.title,
              imageUrl: imageUrl || existing.imageUrl,
              price: price > 0 ? price : existing.price,
              monthlySales:
                monthlySales > 0 ? monthlySales : existing.monthlySales,
              salesGrowthRatePct:
                salesGrowthRatePct ?? existing.salesGrowthRatePct,
              reviewsCount:
                reviewsCount > 0 ? reviewsCount : existing.reviewsCount,
              monthlyNewReviews:
                monthlyNewReviews > 0
                  ? monthlyNewReviews
                  : existing.monthlyNewReviews,
              rating: rating > 0 ? rating : existing.rating,
              sellersCount: hasExplicitSellers
                ? sellersCount
                : existing.sellersCount,
              sellerOrigin: sellerOrigin || existing.sellerOrigin,
              variationCount:
                variationCount > 1 ? variationCount : existing.variationCount,
              fbaFee: fbaFee > 0 ? fbaFee : existing.fbaFee,
              weightG: weightG > 0 ? weightG : existing.weightG,
              lengthCm: lengthCm > 0 ? lengthCm : existing.lengthCm,
              widthCm: widthCm > 0 ? widthCm : existing.widthCm,
              heightCm: heightCm > 0 ? heightCm : existing.heightCm,
              sizeTier: sizeTier || existing.sizeTier,
              listingDate: mergedDate.listingDate,
              daysSinceLaunch: mergedDate.daysSinceLaunch,
              subCategory: effectiveSubCategory,
              bsrRank: bsrRank ?? existing.bsrRank,
              cycleType: cycleType || existing.cycleType,
              cycleBadge: cycleBadge || existing.cycleBadge,
              listingBadges: mergedBadgesJson,
              bulletPoints: bulletPoints || existing.bulletPoints,
              techSpecs: techSpecs || existing.techSpecs,
              criticalReviewsJson: mergedCriticalJson,
            },
          });
          updatedCount += 1;
        } else {
          await tx.competitor.create({
            data: {
              researchId: targetResearch!.id,
              site,
              asin,
              brand,
              title: effectiveTitle,
              imageUrl,
              price,
              currency,
              monthlySales,
              salesGrowthRatePct,
              reviewsCount,
              monthlyNewReviews,
              rating,
              sellersCount,
              sellerOrigin,
              variationCount,
              fbaFee,
              weightG,
              lengthCm,
              widthCm,
              heightCm,
              sizeTier,
              listingDate: reconciledDate.listingDate,
              daysSinceLaunch: reconciledDate.daysSinceLaunch,
              subCategory: effectiveSubCategory,
              bsrRank,
              cycleType,
              cycleBadge,
              listingBadges: JSON.stringify(incomingBadges),
              bulletPoints,
              techSpecs,
              criticalReviewsJson: JSON.stringify(incomingCriticalReviews),
            },
          });
          insertedCount += 1;
        }

        // Also append newly captured 1–3 star reviews into VocReview table for Operations & Bundle analysis
        if (incomingCriticalReviews.length > 0) {
          for (const revLine of incomingCriticalReviews.slice(0, 12)) {
            const starMatch = revLine.match(/^\[(\d(?:\.\d)?)★\]/);
            const parsedStars = starMatch ? Math.max(1, Math.min(3, Math.round(Number(starMatch[1])))) : 2;
            const bodyClean = revLine.replace(/^\[\d(?:\.\d)?★\]\s*/, "").trim();
            if (!bodyClean) continue;
            const existsVoc = await tx.vocReview.findFirst({
              where: {
                researchId: targetResearch!.id,
                marketplace: site,
                asin,
                content: bodyClean,
              },
              select: { id: true },
            });
            if (!existsVoc) {
              await tx.vocReview.create({
                data: {
                  researchId: targetResearch!.id,
                  marketplace: site,
                  asin,
                  rating: parsedStars,
                  content: bodyClean,
                  source: "EXTENSION",
                },
              });
            }
          }
        }
      }
    });

    // Warm SQLite TranslationCache immediately (await up to 10s so Block B sees Chinese right away; continues in background if slower)
    let translatedCount = 0;
    if (translatableQueue.length > 0) {
      const translatePromise = translateBatchServer(translatableQueue, {
        maxItems: 80,
      })
        .then((res) => {
          translatedCount = Object.keys(res.translations).length;
        })
        .catch(() => {});

      await Promise.race([
        translatePromise,
        new Promise((resolve) => setTimeout(resolve, 10000)),
      ]);
    }

    // Reload and persist recalculated evaluation summary
    const refreshed = await prisma.productResearch.findUniqueOrThrow({
      where: { id: targetResearch.id },
      include: {
        competitors: { orderBy: { monthlySales: "desc" } },
        product: true,
      },
    });

    const serialized = serializeResearch(refreshed);
    const ev = serialized.evaluation;

    await prisma.productResearch.update({
      where: { id: targetResearch.id },
      data: buildEvaluationSummaryDbFields(ev),
    });

    return NextResponse.json(
      {
        success: true,
        researchId: targetResearch.id,
        researchName: targetResearch.name,
        insertedCount,
        updatedCount,
        translatedCount,
        totalCompetitors: ev.onsite.sampleCount,
        top3MonopolyPct: ev.onsite.top3MonopolyPct,
        totalScore: ev.totalScore,
        grade: ev.grade,
        gradeLabel: ev.gradeLabel,
        ukMarginPct: ev.profit.uk.marginPct,
        deMarginPct: ev.profit.de.marginPct,
      },
      { status: 200, headers: corsHeaders }
    );
  } catch (error) {
    console.error("POST /api/competitors/batch|push error:", error);
    return NextResponse.json(
      { error: "推送竞品写入数据库失败，请稍后重试" },
      { status: 500, headers: corsHeaders }
    );
  }
}
