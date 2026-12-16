import type { CompetitorInput } from "./evaluation";
import { resolveLaunchDateAndDays } from "./listing-date-utils";

export function normalizeCompetitorSite(
  site?: string,
  currency?: string
): "UK" | "DE" {
  const s = String(site || "").trim().toUpperCase();
  if (s === "DE") return "DE";
  if (s === "UK" || s === "GB") return "UK";
  const c = String(currency || "").trim().toUpperCase();
  return c === "EUR" ? "DE" : "UK";
}

export function competitorCompositeKey(site: string, asin: string): string {
  const normSite = normalizeCompetitorSite(site);
  const normAsin = String(asin || "").trim().toUpperCase();
  return `${normSite}:${normAsin}`;
}

export interface NormalizedCompetitorRow {
  site: "UK" | "DE";
  asin: string;
  brand: string;
  title: string;
  imageUrl: string;
  price: number;
  currency: "GBP" | "EUR";
  monthlySales: number;
  reviewsCount: number;
  rating: number;
  sellersCount: number;
  fbaFee: number;
  weightG: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  listingDate: string;
  daysSinceLaunch: number | null;
  subCategory: string;
  bsrRank: number | null;
  salesGrowthRatePct: number | null;
  sizeTier: string;
  cycleType: string;
  cycleBadge: string;
  monthlyNewReviews: number;
  variationCount: number;
  sellerOrigin: string;
  listingBadges: string;
  bulletPoints: string;
  techSpecs: string;
}

/**
 * Normalize and deduplicate competitors by composite key (site + asin)
 * so the same ASIN on Amazon UK and Amazon DE are stored independently without overwriting each other.
 */
export function normalizeAndDedupeCompetitors(
  competitors: CompetitorInput[]
): NormalizedCompetitorRow[] {
  const map = new Map<string, NormalizedCompetitorRow>();

  for (const raw of competitors) {
    const asin = String(raw?.asin || "").trim().toUpperCase();
    if (!asin) continue;

    const site = normalizeCompetitorSite(raw.site, raw.currency);
    const currency: "GBP" | "EUR" = site === "DE" ? "EUR" : "GBP";
    const key = `${site}:${asin}`;

    const dateInfo = resolveLaunchDateAndDays({
      listingDate: String(raw.listingDate || "").trim(),
      daysSinceLaunch:
        raw.daysSinceLaunch !== null &&
        raw.daysSinceLaunch !== undefined &&
        Number.isFinite(Number(raw.daysSinceLaunch))
          ? Math.max(0, Math.round(Number(raw.daysSinceLaunch)))
          : null,
    });

    const next: NormalizedCompetitorRow = {
      site,
      asin,
      brand: String(raw.brand || "").trim() || "未知品牌",
      title: String(raw.title || "").trim(),
      imageUrl: String(raw.imageUrl || "").trim(),
      price: Math.max(0, Number(raw.price) || 0),
      currency,
      monthlySales: Math.max(0, Math.round(Number(raw.monthlySales) || 0)),
      reviewsCount: Math.max(0, Math.round(Number(raw.reviewsCount) || 0)),
      rating: Math.min(5, Math.max(0, Number(raw.rating) || 0)),
      sellersCount: Math.max(1, Math.round(Number(raw.sellersCount) || 1)),
      fbaFee: Math.max(0, Number(raw.fbaFee) || 0),
      weightG: Math.max(0, Number(raw.weightG) || 0),
      lengthCm: Math.max(0, Number(raw.lengthCm) || 0),
      widthCm: Math.max(0, Number(raw.widthCm) || 0),
      heightCm: Math.max(0, Number(raw.heightCm) || 0),
      listingDate: dateInfo.listingDate,
      daysSinceLaunch: dateInfo.daysSinceLaunch,
      subCategory: String(raw.subCategory || "").trim().slice(0, 160),
      bsrRank:
        raw.bsrRank !== null &&
        raw.bsrRank !== undefined &&
        Number.isFinite(Number(raw.bsrRank)) &&
        Number(raw.bsrRank) > 0
          ? Math.round(Number(raw.bsrRank))
          : null,
      salesGrowthRatePct:
        raw.salesGrowthRatePct !== null &&
        raw.salesGrowthRatePct !== undefined &&
        Number.isFinite(Number(raw.salesGrowthRatePct))
          ? Math.round(Number(raw.salesGrowthRatePct) * 10) / 10
          : null,
      sizeTier: String(raw.sizeTier || "").trim().slice(0, 80),
      cycleType: String(raw.cycleType || "").trim().slice(0, 40),
      cycleBadge: String(raw.cycleBadge || "").trim().slice(0, 80),
      monthlyNewReviews: Math.max(
        0,
        Math.round(Number(raw.monthlyNewReviews) || 0)
      ),
      variationCount: Math.max(
        1,
        Math.round(Number(raw.variationCount) || 1)
      ),
      sellerOrigin: String(raw.sellerOrigin || "").trim().slice(0, 40),
      listingBadges: JSON.stringify(
        Array.isArray(raw.listingBadges)
          ? raw.listingBadges.map((b) => String(b).trim()).filter(Boolean)
          : []
      ),
      bulletPoints: String(raw.bulletPoints || "").trim().slice(0, 3000),
      techSpecs: String(raw.techSpecs || "").trim().slice(0, 3000),
    };

    const existing = map.get(key);
    if (existing) {
      map.set(key, {
        ...existing,
        brand: next.brand !== "未知品牌" ? next.brand : existing.brand,
        title: next.title || existing.title,
        imageUrl: next.imageUrl || existing.imageUrl,
        price: next.price > 0 ? next.price : existing.price,
        monthlySales:
          next.monthlySales > 0 ? next.monthlySales : existing.monthlySales,
        reviewsCount:
          next.reviewsCount > 0 ? next.reviewsCount : existing.reviewsCount,
        rating: next.rating > 0 ? next.rating : existing.rating,
        sellersCount:
          next.sellersCount > 1 ? next.sellersCount : existing.sellersCount,
        fbaFee: next.fbaFee > 0 ? next.fbaFee : existing.fbaFee,
        weightG: next.weightG > 0 ? next.weightG : existing.weightG,
        lengthCm: next.lengthCm > 0 ? next.lengthCm : existing.lengthCm,
        widthCm: next.widthCm > 0 ? next.widthCm : existing.widthCm,
        heightCm: next.heightCm > 0 ? next.heightCm : existing.heightCm,
        listingDate: next.listingDate || existing.listingDate,
        daysSinceLaunch:
          next.daysSinceLaunch !== null
            ? next.daysSinceLaunch
            : existing.daysSinceLaunch,
        subCategory: next.subCategory || existing.subCategory,
        bsrRank: next.bsrRank ?? existing.bsrRank,
        salesGrowthRatePct:
          next.salesGrowthRatePct ?? existing.salesGrowthRatePct,
        sizeTier: next.sizeTier || existing.sizeTier,
        cycleType: next.cycleType || existing.cycleType,
        cycleBadge: next.cycleBadge || existing.cycleBadge,
        monthlyNewReviews:
          next.monthlyNewReviews > 0
            ? next.monthlyNewReviews
            : existing.monthlyNewReviews,
        variationCount:
          next.variationCount > 1
            ? next.variationCount
            : existing.variationCount,
        sellerOrigin: next.sellerOrigin || existing.sellerOrigin,
        listingBadges:
          next.listingBadges !== "[]"
            ? next.listingBadges
            : existing.listingBadges,
        bulletPoints: next.bulletPoints || existing.bulletPoints,
        techSpecs: next.techSpecs || existing.techSpecs,
      });
    } else {
      map.set(key, next);
    }
  }

  return Array.from(map.values());
}

export function normalizedRowsToCompetitorInputs(
  rows: NormalizedCompetitorRow[]
): CompetitorInput[] {
  return rows.map((r) => {
    let parsedBadges: string[] = [];
    try {
      const p = JSON.parse(r.listingBadges || "[]");
      if (Array.isArray(p)) {
        parsedBadges = p.map((x) => String(x)).filter(Boolean);
      }
    } catch {
      parsedBadges = [];
    }
    return {
      ...r,
      listingBadges: parsedBadges,
    };
  });
}
