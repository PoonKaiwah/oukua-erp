import { resolveLaunchDateAndDays } from "./listing-date-utils";
import { sanitizeCompetitorBrand } from "./brand-utils";

export type MetricDataSourceTag =
  | "VERIFIED"
  | "CALCULATED"
  | "AI_INFERENCE"
  | "CALIBRATED";

export type MarketplaceSite = "UK" | "DE";

export interface CleanableCompetitor {
  id?: string;
  site: string;
  asin: string;
  brand: string;
  title: string;
  imageUrl?: string;
  price: number;
  currency: string;
  monthlySales: number;
  reviewsCount: number;
  rating: number;
  sellersCount?: number;
  fbaFee: number;
  weightG: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  listingDate: string;
  daysSinceLaunch?: number | null;
  subCategory?: string;
  bsrRank?: number | null;
  salesGrowthRatePct?: number | null;
  sizeTier?: string;
  cycleType?: string;
  cycleBadge?: string;
  monthlyNewReviews?: number;
  variationCount?: number;
  sellerOrigin?: string;
  listingBadges?: string[];
  bulletPoints?: string;
  techSpecs?: string;
  criticalReviews?: string[];
  isSponsored?: boolean;
}

export interface CleanedCompetitorSample extends CleanableCompetitor {
  normalizedSite: MarketplaceSite;
  resolvedListingDate: string;
  resolvedDaysSinceLaunch: number | null;
  isCnSeller: boolean;
  isAmazonSelf: boolean;
  hasAPlus: boolean;
  hasVideo: boolean;
}

export interface CompetitorSnapshotLike {
  id?: string;
  site: string;
  cleanCount: number;
  medianPrice: number;
  p25Price: number;
  medianReviews: number;
  recent90dCount: number;
  cnSellerRatioPct: number;
  avgMonthlyNewReviews: number;
  createdAt: Date | string;
}

export interface CleanCompetitorOptions {
  coreKeywords?: string[];
  snapshots?: CompetitorSnapshotLike[];
  hasTrends?: boolean;
  hasOffsitePrice?: boolean;
  hasVoc?: boolean;
  referenceDate?: Date;
}

export interface RemovedSamplesSummary {
  wrongSite: number;
  sponsored: number;
  duplicates: number;
  zombie: number;
  irrelevant: number;
  priceOutliers: number;
  totalRemoved: number;
  iqrBounds: {
    q1: number;
    q3: number;
    iqr: number;
    lowerFence: number;
    upperFence: number;
  } | null;
}

export interface SnapshotDriftMetrics {
  baselineSnapshotId?: string;
  baselineSnapshotAt: string;
  daysElapsed: number;
  previousCleanCount: number;
  currentCleanCount: number;
  previousMedianPrice: number;
  currentMedianPrice: number;
  priceDriftPct: number;
  newListingsDelta: number;
  previousRecent90dCount: number;
  currentRecent90dCount: number;
  previousAvgMonthlyNewReviews: number;
  currentAvgMonthlyNewReviews: number;
  monthlyNewReviewsAccelPct: number;
  cnSellerRatioDeltaPct: number;
  driftWarning: boolean;
  driftSummary: string;
  dataSource: MetricDataSourceTag;
}

export interface CompetitorCleanResult {
  site: MarketplaceSite;
  rawSiteCount: number;
  cleanSamples: CleanedCompetitorSample[];
  removedSummary: RemovedSamplesSummary;
  trueWeakCompetitors: CleanedCompetitorSample[];
  trueWeakCompetitorCount: number;
  recent90dListings: CleanedCompetitorSample[];
  stampedeListings: CleanedCompetitorSample[];
  stampedeRisk: boolean;
  stampedeSummary: string;
  driftMetrics: SnapshotDriftMetrics | null;
  dataConfidencePct: number;
  confidenceLabel: string;
  confidenceBreakdown: {
    sampleCoveragePts: number;
    fieldCompletenessPts: number;
    trendsPts: number;
    offsitePricePts: number;
    vocPts: number;
  };
  dataSource: MetricDataSourceTag;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeQuantile(sortedAsc: number[], q: number): number | null {
  if (sortedAsc.length === 0) return null;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const pos = (sortedAsc.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sortedAsc[lo];
  const frac = pos - lo;
  return sortedAsc[lo] + (sortedAsc[hi] - sortedAsc[lo]) * frac;
}

export function normalizeCompetitorSite(c: {
  site?: string;
  currency?: string;
}): MarketplaceSite {
  const s = String(c.site || "").trim().toUpperCase();
  const cur = String(c.currency || "").trim().toUpperCase();
  if (s === "DE") return "DE";
  if (s === "UK" || s === "GB") return "UK";
  return cur === "EUR" ? "DE" : "UK";
}

const KEYWORD_STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "your",
  "home",
  "set",
  "pack",
  "pcs",
  "piece",
  "pieces",
  "kit",
  "pro",
  "max",
  "mini",
  "large",
  "small",
  "black",
  "white",
  "und",
  "für",
  "fur",
  "mit",
  "der",
  "die",
  "das",
  "ein",
  "eine",
  "aus",
  "von",
  "zum",
  "zur",
  "ohne",
  "neu",
]);

function extractKeywordStems(keywords: string[]): string[] {
  const stems = new Set<string>();
  for (const kw of keywords) {
    const tokens = String(kw || "")
      .toLowerCase()
      .replace(/[^a-z0-9äöüß]+/g, " ")
      .split(" ")
      .map((t) => t.trim())
      .filter((t) => t.length >= 3 && !KEYWORD_STOPWORDS.has(t));

    for (const tok of tokens) {
      stems.add(tok);
      // Lightweight German/English stem (prefix 4-5 chars) so plural/compound variants match
      if (tok.length >= 5) {
        stems.add(tok.slice(0, 4));
      }
      if (tok.endsWith("s") && tok.length >= 4) {
        stems.add(tok.slice(0, -1));
      }
      if (tok.endsWith("en") && tok.length >= 6) {
        stems.add(tok.slice(0, -2));
      }
    }
  }
  return Array.from(stems);
}

function isSponsoredSample(c: CleanableCompetitor): boolean {
  if (c.isSponsored === true) return true;
  const badges = Array.isArray(c.listingBadges) ? c.listingBadges : [];
  return badges.some((b) =>
    /^(sp广告|sponsored|gesponsert|anzeige|ad)$/i.test(String(b || "").trim())
  );
}

function isCnSellerOrigin(origin: string | undefined): boolean {
  const raw = String(origin || "").trim();
  if (!raw) return false;
  return /^(cn|china|hk|hong\s*kong|中国|中国大陆|香港|深圳|广州|义乌|宁波|杭州)$/i.test(
    raw
  );
}

function isAmazonSelfBrand(brand: string | undefined, title: string | undefined): boolean {
  const b = String(brand || "").trim().toLowerCase();
  const t = String(title || "").trim().toLowerCase();
  if (/^amazon(\s+basics|\s+essentials|\s+commercial|\s+aware|\s+brand)?$/i.test(b)) {
    return true;
  }
  if (/\bamazon\s+basics\b/i.test(t) || /\bby\s+amazon\b/i.test(b)) {
    return true;
  }
  return false;
}

function enrichSample(
  c: CleanableCompetitor,
  site: MarketplaceSite,
  referenceDate: Date,
  coreKeywords?: string[]
): CleanedCompetitorSample {
  const dateInfo = resolveLaunchDateAndDays({
    listingDate: c.listingDate,
    daysSinceLaunch: c.daysSinceLaunch,
    now: referenceDate,
  });
  const badges = Array.isArray(c.listingBadges) ? c.listingBadges : [];
  const hasAPlus = badges.some((b) => /a\+/i.test(String(b || "")));
  const hasVideo = badges.some((b) => /video|视频/i.test(String(b || "")));
  const sanitizedBrand = sanitizeCompetitorBrand(c.brand, { coreKeywords });

  return {
    ...c,
    brand: sanitizedBrand,
    normalizedSite: site,
    resolvedListingDate: dateInfo.listingDate,
    resolvedDaysSinceLaunch: dateInfo.daysSinceLaunch,
    isCnSeller: isCnSellerOrigin(c.sellerOrigin),
    isAmazonSelf: isAmazonSelfBrand(sanitizedBrand || c.brand, c.title),
    hasAPlus,
    hasVideo,
  };
}

function computeDriftMetrics(
  site: MarketplaceSite,
  cleanSamples: CleanedCompetitorSample[],
  recent90dCount: number,
  snapshots: CompetitorSnapshotLike[] | undefined,
  referenceDate: Date
): SnapshotDriftMetrics | null {
  if (!snapshots || snapshots.length === 0 || cleanSamples.length === 0) {
    return null;
  }

  const sameSiteSnaps = snapshots
    .filter((s) => String(s.site || "").trim().toUpperCase() === site)
    .map((s) => ({
      ...s,
      ts: new Date(s.createdAt).getTime(),
    }))
    .filter((s) => Number.isFinite(s.ts))
    .sort((a, b) => a.ts - b.ts);

  if (sameSiteSnaps.length === 0) return null;

  // Prefer the oldest baseline snapshot at least 24h ago (T0 vs T+14), else earliest available
  const refMs = referenceDate.getTime();
  const olderThanDay = sameSiteSnaps.filter((s) => refMs - s.ts >= 24 * 3600 * 1000);
  const baseline = olderThanDay.length > 0 ? olderThanDay[0] : sameSiteSnaps[0];

  const prices = cleanSamples
    .map((c) => Number(c.price) || 0)
    .filter((p) => p > 0)
    .sort((a, b) => a - b);
  const currentMedianPrice = round2(computeQuantile(prices, 0.5) ?? 0);

  const avgNewReviews =
    cleanSamples.length > 0
      ? round1(
          cleanSamples.reduce(
            (sum, c) => sum + Math.max(0, Number(c.monthlyNewReviews) || 0),
            0
          ) / cleanSamples.length
        )
      : 0;

  const cnCount = cleanSamples.filter((c) => c.isCnSeller).length;
  const currentCnRatioPct =
    cleanSamples.length > 0 ? round1((cnCount / cleanSamples.length) * 100) : 0;

  const priceDriftPct =
    baseline.medianPrice > 0
      ? round1(((currentMedianPrice - baseline.medianPrice) / baseline.medianPrice) * 100)
      : 0;
  const newListingsDelta = recent90dCount - (baseline.recent90dCount || 0);
  const monthlyNewReviewsAccelPct =
    baseline.avgMonthlyNewReviews > 0
      ? round1(
          ((avgNewReviews - baseline.avgMonthlyNewReviews) /
            baseline.avgMonthlyNewReviews) *
            100
        )
      : 0;
  const cnSellerRatioDeltaPct = round1(
    currentCnRatioPct - (baseline.cnSellerRatioPct || 0)
  );
  const daysElapsed = Math.max(
    0,
    Math.round((refMs - baseline.ts) / (24 * 3600 * 1000))
  );

  const driftWarning =
    priceDriftPct <= -8 || newListingsDelta >= 3 || cnSellerRatioDeltaPct >= 15;

  const parts: string[] = [];
  parts.push(`较 ${daysElapsed} 天前快照`);
  parts.push(
    `中位价 ${priceDriftPct >= 0 ? "+" : ""}${priceDriftPct.toFixed(1)}%`
  );
  parts.push(
    `近90天新链接 ${newListingsDelta >= 0 ? "+" : ""}${newListingsDelta} 条`
  );
  if (monthlyNewReviewsAccelPct !== 0) {
    parts.push(
      `月增评增速 ${
        monthlyNewReviewsAccelPct >= 0 ? "+" : ""
      }${monthlyNewReviewsAccelPct.toFixed(1)}%`
    );
  }

  return {
    baselineSnapshotId: baseline.id,
    baselineSnapshotAt: new Date(baseline.ts).toISOString(),
    daysElapsed,
    previousCleanCount: baseline.cleanCount,
    currentCleanCount: cleanSamples.length,
    previousMedianPrice: round2(baseline.medianPrice),
    currentMedianPrice,
    priceDriftPct,
    newListingsDelta,
    previousRecent90dCount: baseline.recent90dCount,
    currentRecent90dCount: recent90dCount,
    previousAvgMonthlyNewReviews: round1(baseline.avgMonthlyNewReviews),
    currentAvgMonthlyNewReviews: avgNewReviews,
    monthlyNewReviewsAccelPct,
    cnSellerRatioDeltaPct,
    driftWarning,
    driftSummary: parts.join(" · "),
    dataSource: "VERIFIED",
  };
}

/**
 * 竞品降噪清洗 + 标题相关性校验 + IQR 价格离群过滤 + 真弱竞品 vs 90天抄款潮拆分 + 双截面漂移计算
 */
export function cleanCompetitorSamples(
  competitors: CleanableCompetitor[],
  site: MarketplaceSite,
  options: CleanCompetitorOptions = {}
): CompetitorCleanResult {
  const referenceDate = options.referenceDate ?? new Date();
  const all = Array.isArray(competitors) ? competitors : [];

  let wrongSite = 0;
  let sponsored = 0;
  let duplicates = 0;
  let zombie = 0;
  let irrelevant = 0;
  let priceOutliers = 0;

  // Step 0: Strictly isolate by site
  const siteMatched: CleanableCompetitor[] = [];
  for (const c of all) {
    if (normalizeCompetitorSite(c) !== site) {
      wrongSite += 1;
      continue;
    }
    siteMatched.push(c);
  }

  // Step 1: Remove sponsored placements & deduplicate ASIN within site
  const byAsin = new Map<string, CleanableCompetitor>();
  for (const c of siteMatched) {
    if (isSponsoredSample(c)) {
      sponsored += 1;
      continue;
    }
    const asinKey = String(c.asin || "").trim().toUpperCase();
    if (!asinKey) {
      zombie += 1;
      continue;
    }
    const prev = byAsin.get(asinKey);
    if (prev) {
      duplicates += 1;
      // Keep the sample with higher sales or richer detail
      const prevScore =
        (prev.monthlySales || 0) + (prev.reviewsCount || 0) + (prev.price > 0 ? 50 : 0);
      const currScore =
        (c.monthlySales || 0) + (c.reviewsCount || 0) + (c.price > 0 ? 50 : 0);
      if (currScore > prevScore) {
        byAsin.set(asinKey, c);
      }
      continue;
    }
    byAsin.set(asinKey, c);
  }

  // Step 2: Remove invalid / zombie listings (price <= 0 OR monthlySales === 0 && reviewsCount === 0)
  const nonZombie: CleanedCompetitorSample[] = [];
  for (const c of byAsin.values()) {
    const price = Number(c.price) || 0;
    const sales = Number(c.monthlySales) || 0;
    const reviews = Number(c.reviewsCount) || 0;
    if (price <= 0 || (sales <= 0 && reviews <= 0)) {
      zombie += 1;
      continue;
    }
    nonZombie.push(enrichSample(c, site, referenceDate, options.coreKeywords));
  }

  // Step 3: Lightweight title stem relevance check (only activates if coreKeywords have valid Latin/DE stems
  // and at least 2 samples match, so we never wipe out valid listings due to Chinese/broad keywords)
  let relevancePassed = nonZombie;
  const stems = extractKeywordStems(options.coreKeywords || []);
  if (stems.length > 0 && nonZombie.length >= 4) {
    const matchedList: CleanedCompetitorSample[] = [];
    const unmatchedList: CleanedCompetitorSample[] = [];
    for (const c of nonZombie) {
      const hay = `${c.title || ""} ${c.subCategory || ""} ${c.brand || ""}`.toLowerCase();
      const hit = stems.some((stem) => hay.includes(stem));
      if (hit) matchedList.push(c);
      else unmatchedList.push(c);
    }
    // Only filter out cross-category noise when majority or >= 3 listings clearly match the keyword stems
    if (matchedList.length >= 3 && unmatchedList.length > 0) {
      relevancePassed = matchedList;
      irrelevant = unmatchedList.length;
    }
  }

  // Step 4: IQR price outlier filter when sample count >= 6
  let cleanSamples = relevancePassed;
  let iqrBounds: RemovedSamplesSummary["iqrBounds"] = null;
  if (relevancePassed.length >= 6) {
    const sortedPrices = relevancePassed
      .map((c) => Number(c.price) || 0)
      .sort((a, b) => a - b);
    const q1 = computeQuantile(sortedPrices, 0.25) ?? 0;
    const q3 = computeQuantile(sortedPrices, 0.75) ?? 0;
    const iqr = q3 - q1;

    if (iqr > 0) {
      const lowerFence = Math.max(0.5, round2(q1 - 1.5 * iqr));
      const upperFence = round2(q3 + 1.5 * iqr);
      iqrBounds = {
        q1: round2(q1),
        q3: round2(q3),
        iqr: round2(iqr),
        lowerFence,
        upperFence,
      };
      const inliers: CleanedCompetitorSample[] = [];
      for (const c of relevancePassed) {
        if (c.price < lowerFence || c.price > upperFence) {
          priceOutliers += 1;
        } else {
          inliers.push(c);
        }
      }
      // Guard: keep at least 3 samples
      if (inliers.length >= 3) {
        cleanSamples = inliers;
      } else {
        priceOutliers = 0;
      }
    }
  }

  // Step 5: Split True Weak Competitors vs 90-Day Stampede Listings
  const cleanPricesAsc = cleanSamples
    .map((c) => Number(c.price) || 0)
    .sort((a, b) => a - b);
  const medianPrice = computeQuantile(cleanPricesAsc, 0.5) ?? 0;
  const p25Price = computeQuantile(cleanPricesAsc, 0.25) ?? 0;

  const recent90dListings = cleanSamples.filter(
    (c) => c.resolvedDaysSinceLaunch !== null && c.resolvedDaysSinceLaunch <= 90
  );

  const hasExplicitSellerOrigin = cleanSamples.some(
    (c) => String(c.sellerOrigin || "").trim().length > 0
  );

  // Stampede candidates: launched within 90 days + low reviews (<80) or low price (<= median) + CN seller (or unlabelled origin when pool lacks sellerOrigin metadata)
  const stampedeListings = recent90dListings.filter((c) => {
    const isLowBarrierOrLowPrice =
      c.reviewsCount < 80 || (p25Price > 0 && c.price <= p25Price * 1.15);
    const matchesOrigin = hasExplicitSellerOrigin ? c.isCnSeller : true;
    return isLowBarrierOrLowPrice && matchesOrigin;
  });

  // Check price-band concentration for stampedeRisk
  let stampedeClustered = false;
  if (stampedeListings.length >= 4) {
    const stPrices = stampedeListings
      .map((c) => c.price)
      .filter((p) => p > 0)
      .sort((a, b) => a - b);
    const stMedian = computeQuantile(stPrices, 0.5) ?? medianPrice;
    const withinBand = stPrices.filter(
      (p) => stMedian > 0 && p >= stMedian * 0.78 && p <= stMedian * 1.22
    );
    stampedeClustered = withinBand.length >= Math.ceil(stampedeListings.length * 0.6);
  }

  const stampedeRisk = stampedeListings.length >= 4 && stampedeClustered;
  const stampedeAsinSet = new Set(stampedeListings.map((c) => c.asin.toUpperCase()));

  const stampedeSummary = stampedeRisk
    ? `检测到近 90 天内涌入 ${stampedeListings.length} 条同价段低评/低价抄款新链接，处于红海内卷前夜（已排除出蓝海漏洞）`
    : recent90dListings.length > 0
    ? `近 90 天新链接 ${recent90dListings.length} 条（其中抄款特征 ${stampedeListings.length} 条），暂未形成集中内卷潮`
    : "近 90 天未监测到异常抄款潮";

  // True Weak Competitors: old/established weak sellers (>180d, OR unknown date with <80 reviews),
  // strictly excluding 90-day stampede listings, with (reviews < 80 OR rating < 4.2) AND monthlySales >= 100
  const trueWeakCompetitors = cleanSamples.filter((c) => {
    if (stampedeAsinSet.has(c.asin.toUpperCase())) return false;
    const isEstablishedOrUnknown =
      (c.resolvedDaysSinceLaunch !== null && c.resolvedDaysSinceLaunch > 180) ||
      (c.resolvedDaysSinceLaunch === null && c.reviewsCount < 80);
    if (!isEstablishedOrUnknown) return false;
    const isWeak =
      c.reviewsCount < 80 || (c.rating > 0 && c.rating < 4.2);
    return isWeak && c.monthlySales >= 100;
  });

  // Step 6: Cross-time snapshot drift metrics
  const driftMetrics = computeDriftMetrics(
    site,
    cleanSamples,
    recent90dListings.length,
    options.snapshots,
    referenceDate
  );

  // Step 7: Data Confidence Score (0-100)
  const n = cleanSamples.length;
  const sampleCoveragePts =
    n >= 15 ? 50 : n >= 10 ? 42 : n >= 5 ? 30 : n >= 1 ? 15 : 0;

  let fieldCompletenessPts = 0;
  if (n > 0) {
    const withDate = cleanSamples.filter(
      (c) => c.resolvedDaysSinceLaunch !== null
    ).length;
    const withRating = cleanSamples.filter((c) => c.rating > 0).length;
    const ratio = (withDate / n + withRating / n) / 2;
    fieldCompletenessPts = Math.round(ratio * 15);
  }
  const trendsPts = options.hasTrends ? 15 : 0;
  const offsitePricePts = options.hasOffsitePrice ? 10 : 0;
  const vocPts = options.hasVoc ? 10 : 0;

  const dataConfidencePct = Math.min(
    100,
    sampleCoveragePts + fieldCompletenessPts + trendsPts + offsitePricePts + vocPts
  );
  const confidenceLabel =
    dataConfidencePct >= 80
      ? "高置信度"
      : dataConfidencePct >= 55
      ? "中置信度"
      : dataConfidencePct >= 30
      ? "低置信度（建议补采）"
      : "极低置信度（样本不足）";

  return {
    site,
    rawSiteCount: siteMatched.length,
    cleanSamples,
    removedSummary: {
      wrongSite,
      sponsored,
      duplicates,
      zombie,
      irrelevant,
      priceOutliers,
      totalRemoved: sponsored + duplicates + zombie + irrelevant + priceOutliers,
      iqrBounds,
    },
    trueWeakCompetitors,
    trueWeakCompetitorCount: trueWeakCompetitors.length,
    recent90dListings,
    stampedeListings,
    stampedeRisk,
    stampedeSummary,
    driftMetrics,
    dataConfidencePct,
    confidenceLabel,
    confidenceBreakdown: {
      sampleCoveragePts,
      fieldCompletenessPts,
      trendsPts,
      offsitePricePts,
      vocPts,
    },
    dataSource: n > 0 ? "VERIFIED" : "CALCULATED",
  };
}
