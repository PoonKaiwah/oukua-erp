import {
  computeQuantile,
  type CleanedCompetitorSample,
  type MarketplaceSite,
  type MetricDataSourceTag,
} from "./competitor-cleaner";

export type PricePocketKey =
  | "LOW_PRICE_WAR"
  | "MID_MAINSTREAM"
  | "PREMIUM_UPGRADE";

export interface PricePocketAnalysis {
  bandKey: PricePocketKey;
  label: string;
  priceRangeLabel: string;
  minPrice: number;
  maxPrice: number;
  medianPrice: number;
  listingCount: number;
  avgMonthlySales: number;
  medianReviews: number;
  medianRating: number;
  aplusVideoCoveragePct: number;
  defenseHardness: number; // 0-100 (higher = harder to break into)
  pocketOpportunityIndex: number; // 0-100 (higher = better entry pocket)
  isRecommended: boolean;
  summary: string;
  dataSource: MetricDataSourceTag;
}

export interface NichePocketAnalysisResult {
  site: MarketplaceSite;
  currency: "GBP" | "EUR";
  currencySymbol: "£" | "€";
  sampleCount: number;

  // 3-band ecological pockets
  pockets: PricePocketAnalysis[];
  recommendedPocket: PricePocketAnalysis | null;

  // Quantiles (VERIFIED from cleaned samples)
  p25Price: number | null;
  medianPrice: number | null;
  p75Price: number | null;
  p25Reviews: number;
  medianReviews: number;
  avgMonthlyNewReviews: number;

  // Structural metrics (CALCULATED from cleaned samples)
  salesToReviewRatio: number; // median of monthlySales / max(reviews, 10)
  tailSurvivalRatePct: number; // #6-#15 listings with monthlySales >= 150
  tailSampleSize: number;
  amazonSelfCount: number;
  cnSellerRatioPct: number;
  avgVariationCount: number;
  variationSpreadWarning: boolean; // avgVariationCount > 6
  pageQualityGapRatePct: number; // missing A+/Video or 3.5-4.1★ still selling >= 80/mo
  top3MonopolyPct: number;
  identifiedBrandCount: number;
  identifiedBrandCoveragePct: number;

  // Review catch-up moat model
  reviewCatchupMonths: number;
  entrantMonthlyReviewsEst: number;
  moatIrreversible: boolean;
  reviewCatchupSummary: string;

  dataSource: MetricDataSourceTag;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function buildEmptyResult(site: MarketplaceSite): NichePocketAnalysisResult {
  const isDe = site === "DE";
  return {
    site,
    currency: isDe ? "EUR" : "GBP",
    currencySymbol: isDe ? "€" : "£",
    sampleCount: 0,
    pockets: [],
    recommendedPocket: null,
    p25Price: null,
    medianPrice: null,
    p75Price: null,
    p25Reviews: 0,
    medianReviews: 0,
    avgMonthlyNewReviews: 0,
    salesToReviewRatio: 0,
    tailSurvivalRatePct: 0,
    tailSampleSize: 0,
    amazonSelfCount: 0,
    cnSellerRatioPct: 0,
    avgVariationCount: 1,
    variationSpreadWarning: false,
    pageQualityGapRatePct: 0,
    top3MonopolyPct: 0,
    identifiedBrandCount: 0,
    identifiedBrandCoveragePct: 0,
    reviewCatchupMonths: 0,
    entrantMonthlyReviewsEst: 0,
    moatIrreversible: false,
    reviewCatchupSummary: "尚无有效清洗竞品样本，无法测算评论追赶周期。",
    dataSource: "CALCULATED",
  };
}

function analyzeSinglePocket(params: {
  bandKey: PricePocketKey;
  label: string;
  samples: CleanedCompetitorSample[];
  symbol: "£" | "€";
  marketAvgSales: number;
}): PricePocketAnalysis {
  const { bandKey, label, samples, symbol, marketAvgSales } = params;
  const n = samples.length;
  if (n === 0) {
    return {
      bandKey,
      label,
      priceRangeLabel: "-",
      minPrice: 0,
      maxPrice: 0,
      medianPrice: 0,
      listingCount: 0,
      avgMonthlySales: 0,
      medianReviews: 0,
      medianRating: 0,
      aplusVideoCoveragePct: 0,
      defenseHardness: 0,
      pocketOpportunityIndex: 0,
      isRecommended: false,
      summary: "该价格带暂无有效竞品样本",
      dataSource: "CALCULATED",
    };
  }

  const prices = samples.map((s) => s.price).sort((a, b) => a - b);
  const reviews = samples.map((s) => Math.max(0, s.reviewsCount)).sort((a, b) => a - b);
  const ratings = samples
    .map((s) => s.rating)
    .filter((r) => r > 0)
    .sort((a, b) => a - b);

  const minPrice = round2(prices[0]);
  const maxPrice = round2(prices[prices.length - 1]);
  const medianPrice = round2(computeQuantile(prices, 0.5) ?? minPrice);
  const avgMonthlySales = Math.round(
    samples.reduce((sum, s) => sum + Math.max(0, s.monthlySales), 0) / n
  );
  const medianReviews = Math.round(computeQuantile(reviews, 0.5) ?? 0);
  const medianRating = round2(computeQuantile(ratings, 0.5) ?? 0);

  const aplusVideoCount = samples.filter((s) => s.hasAPlus || s.hasVideo).length;
  const aplusVideoCoveragePct = round1((aplusVideoCount / n) * 100);

  // Defense Hardness (0-100): reviews wall (0-50) + rating strength (0-25) + A+/Video maturity (0-25)
  const reviewWall =
    medianReviews >= 1000
      ? 50
      : medianReviews >= 500
      ? 42
      : medianReviews >= 200
      ? 32
      : medianReviews >= 80
      ? 20
      : 10;
  const ratingWall =
    medianRating >= 4.6
      ? 25
      : medianRating >= 4.4
      ? 19
      : medianRating >= 4.2
      ? 13
      : medianRating > 0
      ? 6
      : 12;
  const contentWall = Math.round((aplusVideoCoveragePct / 100) * 25);
  const defenseHardness = Math.min(100, reviewWall + ratingWall + contentWall);

  // Pocket Opportunity Index (0-100):
  // Demand pull (avg sales vs market avg, 0-40) + Low defense gap (0-40) + Price margin tier bonus (0-20)
  const salesRatio =
    marketAvgSales > 0 ? Math.min(1.6, avgMonthlySales / marketAvgSales) : 0.8;
  const demandPts = Math.round(Math.min(40, (salesRatio / 1.4) * 40));
  const gapPts = Math.round(((100 - defenseHardness) / 100) * 40);
  const tierMarginBonus =
    bandKey === "PREMIUM_UPGRADE" ? 18 : bandKey === "MID_MAINSTREAM" ? 14 : 4;
  // Slight bonus if pocket is not overcrowded
  const crowdingPenalty = n >= 8 && bandKey === "LOW_PRICE_WAR" ? 8 : 0;

  const pocketOpportunityIndex = Math.max(
    5,
    Math.min(100, demandPts + gapPts + tierMarginBonus - crowdingPenalty)
  );

  const summary = `${symbol}${minPrice.toFixed(2)}–${symbol}${maxPrice.toFixed(
    2
  )} · ${n}条链接 · 均月销 ${avgMonthlySales} · 中位评 ${medianReviews} · 防御硬度 ${defenseHardness}`;

  return {
    bandKey,
    label,
    priceRangeLabel: `${symbol}${minPrice.toFixed(2)} - ${symbol}${maxPrice.toFixed(2)}`,
    minPrice,
    maxPrice,
    medianPrice,
    listingCount: n,
    avgMonthlySales,
    medianReviews,
    medianRating,
    aplusVideoCoveragePct,
    defenseHardness,
    pocketOpportunityIndex,
    isRecommended: false,
    summary,
    dataSource: "CALCULATED",
  };
}

/**
 * 3 段价格生态位空洞分析 + 竞争结构深挖 + 评论追赶周期模型
 */
export function analyzeNichePockets(
  cleanSamples: CleanedCompetitorSample[],
  site: MarketplaceSite
): NichePocketAnalysisResult {
  const n = cleanSamples.length;
  if (n === 0) return buildEmptyResult(site);

  const isDe = site === "DE";
  const currency: "GBP" | "EUR" = isDe ? "EUR" : "GBP";
  const symbol: "£" | "€" = isDe ? "€" : "£";

  // Sort by price ascending to form 3 balanced ecological bands (Bottom 33% / Mid 33% / Top 33%)
  const byPriceAsc = [...cleanSamples].sort((a, b) => a.price - b.price);
  const pricesAsc = byPriceAsc.map((c) => c.price);
  const reviewsAsc = cleanSamples
    .map((c) => Math.max(0, c.reviewsCount))
    .sort((a, b) => a - b);

  const p25Price = round2(computeQuantile(pricesAsc, 0.25) ?? pricesAsc[0]);
  const medianPrice = round2(computeQuantile(pricesAsc, 0.5) ?? pricesAsc[0]);
  const p75Price = round2(computeQuantile(pricesAsc, 0.75) ?? pricesAsc[n - 1]);
  const p25Reviews = Math.round(computeQuantile(reviewsAsc, 0.25) ?? 0);
  const medianReviews = Math.round(computeQuantile(reviewsAsc, 0.5) ?? 0);

  const avgMonthlyNewReviews = round1(
    cleanSamples.reduce(
      (sum, c) => sum + Math.max(0, Number(c.monthlyNewReviews) || 0),
      0
    ) / n
  );

  const totalSales = cleanSamples.reduce(
    (sum, c) => sum + Math.max(0, Number(c.monthlySales) || 0),
    0
  );
  const marketAvgSales = totalSales / n;

  // Split into 3 tertiles by index (guarantees clean Bottom/Mid/Top 33% split even when prices cluster)
  const lowEnd = Math.max(1, Math.floor(n / 3));
  const midEnd = Math.max(lowEnd, Math.floor((n * 2) / 3));
  const lowSamples = n < 3 ? byPriceAsc.slice(0, 1) : byPriceAsc.slice(0, lowEnd);
  const midSamples =
    n < 3 ? (n === 2 ? byPriceAsc.slice(1, 2) : []) : byPriceAsc.slice(lowEnd, midEnd);
  const topSamples = n < 3 ? [] : byPriceAsc.slice(midEnd);

  const pockets: PricePocketAnalysis[] = [
    analyzeSinglePocket({
      bandKey: "LOW_PRICE_WAR",
      label: "低价卷王带（Bottom 33%）",
      samples: lowSamples,
      symbol,
      marketAvgSales,
    }),
    analyzeSinglePocket({
      bandKey: "MID_MAINSTREAM",
      label: "主流腰部带（Mid 33%）",
      samples: midSamples,
      symbol,
      marketAvgSales,
    }),
    analyzeSinglePocket({
      bandKey: "PREMIUM_UPGRADE",
      label: "品质溢价带（Top 33%）",
      samples: topSamples,
      symbol,
      marketAvgSales,
    }),
  ];

  // Pick optimal pocket with listingCount > 0 and highest pocketOpportunityIndex
  const nonEmptyPockets = pockets.filter((p) => p.listingCount > 0);
  let recommendedPocket: PricePocketAnalysis | null = null;
  if (nonEmptyPockets.length > 0) {
    recommendedPocket = nonEmptyPockets.reduce((best, cur) =>
      cur.pocketOpportunityIndex > best.pocketOpportunityIndex ? cur : best
    );
    recommendedPocket.isRecommended = true;
  }

  // Sales-to-review ratio (median of monthlySales / max(reviewsCount, 10))
  const s2rValues = cleanSamples
    .map((c) => Math.max(0, c.monthlySales) / Math.max(c.reviewsCount, 10))
    .sort((a, b) => a - b);
  const salesToReviewRatio = round2(computeQuantile(s2rValues, 0.5) ?? 0);

  // Tail survival rate (#6-#15 ranked by monthlySales descending, share with >= 150 monthly sales)
  const bySalesDesc = [...cleanSamples].sort(
    (a, b) => (b.monthlySales || 0) - (a.monthlySales || 0)
  );
  const tailSlice =
    bySalesDesc.length >= 6
      ? bySalesDesc.slice(5, 15)
      : bySalesDesc.length >= 3
      ? bySalesDesc.slice(2)
      : bySalesDesc;
  const tailSurvivors = tailSlice.filter((c) => c.monthlySales >= 150).length;
  const tailSurvivalRatePct =
    tailSlice.length > 0 ? round1((tailSurvivors / tailSlice.length) * 100) : 0;

  // Top 3 brand monopoly: strictly exclude unrecognized/empty brands to prevent false 90%+ monopoly
  const brandSalesMap = new Map<string, number>();
  let identifiedBrandCount = 0;
  let identifiedBrandSales = 0;
  for (const c of cleanSamples) {
    const cleanBrand = String(c.brand || "").trim();
    if (!cleanBrand) continue;
    identifiedBrandCount += 1;
    const sales = Math.max(0, c.monthlySales);
    identifiedBrandSales += sales;
    const key = cleanBrand.toLowerCase();
    brandSalesMap.set(key, (brandSalesMap.get(key) || 0) + sales);
  }
  const identifiedBrandCoveragePct =
    n > 0 ? round1((identifiedBrandCount / n) * 100) : 0;
  const top3Sales = Array.from(brandSalesMap.values())
    .sort((a, b) => b - a)
    .slice(0, 3)
    .reduce((sum, v) => sum + v, 0);
  const top3MonopolyPct =
    identifiedBrandCount >= 3 && identifiedBrandSales > 0
      ? round1((top3Sales / identifiedBrandSales) * 100)
      : 0;

  // Amazon self / CN seller / Variations / Page quality gap
  const amazonSelfCount = cleanSamples.filter((c) => c.isAmazonSelf).length;
  const cnCount = cleanSamples.filter((c) => c.isCnSeller).length;
  const cnSellerRatioPct = round1((cnCount / n) * 100);

  const avgVariationCount = round1(
    cleanSamples.reduce(
      (sum, c) => sum + Math.max(1, Number(c.variationCount) || 1),
      0
    ) / n
  );
  const variationSpreadWarning = avgVariationCount > 6;

  const pageGapCount = cleanSamples.filter((c) => {
    const selling = c.monthlySales >= 80;
    if (!selling) return false;
    const missingRichMedia = !c.hasAPlus && !c.hasVideo;
    const midLowRating = c.rating >= 3.5 && c.rating <= 4.1;
    return missingRichMedia || midLowRating;
  }).length;
  const pageQualityGapRatePct = round1((pageGapCount / n) * 100);

  // Review Catch-up Period Model:
  // New listing organic review velocity = 2.5% of target monthly sales + Vine initial 30 reviews
  const salesAsc = cleanSamples.map((c) => c.monthlySales).sort((a, b) => a - b);
  const medianSales = computeQuantile(salesAsc, 0.5) ?? marketAvgSales;
  const entrantSteadyMonthlySales = Math.max(120, Math.min(600, medianSales * 0.75));
  const entrantMonthlyReviewsEst = round1(entrantSteadyMonthlySales * 0.025);

  // Target barrier to reach competitive parity (P25 reviews, minimum 40)
  const targetBarrier = Math.max(40, p25Reviews);
  const gapAfterVine = Math.max(0, targetBarrier - 30);

  // Incumbent monthly review velocity (use verified avgMonthlyNewReviews if present, else conservative estimate)
  const incumbentVelocity =
    avgMonthlyNewReviews > 0
      ? avgMonthlyNewReviews
      : round1(Math.max(1, medianReviews / 24));

  // Net catch-up speed against incumbent growth
  const netCatchupSpeed = entrantMonthlyReviewsEst - incumbentVelocity * 0.35;
  let reviewCatchupMonths = 0;
  let moatIrreversible = false;

  if (gapAfterVine === 0) {
    reviewCatchupMonths = 2; // Vine alone reaches P25 parity within ~2 months
    moatIrreversible = false;
  } else if (netCatchupSpeed <= 0.8) {
    reviewCatchupMonths = 36;
    moatIrreversible = true;
  } else {
    reviewCatchupMonths = round1(Math.min(36, 2 + gapAfterVine / netCatchupSpeed));
    moatIrreversible =
      reviewCatchupMonths > 18 ||
      (medianReviews > 600 && incumbentVelocity >= entrantMonthlyReviewsEst * 1.3);
  }

  const reviewCatchupSummary = moatIrreversible
    ? `评论鸿沟不可逆：老品月增评 ${incumbentVelocity} 条且 P25 门槛 ${p25Reviews} 评，新品按 2.5% 留评率（约 ${entrantMonthlyReviewsEst} 评/月）+ Vine 30 评预计需 ${reviewCatchupMonths}+ 个月难以追平`
    : `预计 ${reviewCatchupMonths} 个月可追平 P25 门槛（${p25Reviews} 评）：Vine 30 评启动 + 稳态月增 ${entrantMonthlyReviewsEst} 评 vs 老品月均 ${incumbentVelocity} 评`;

  return {
    site,
    currency,
    currencySymbol: symbol,
    sampleCount: n,
    pockets,
    recommendedPocket,
    p25Price,
    medianPrice,
    p75Price,
    p25Reviews,
    medianReviews,
    avgMonthlyNewReviews,
    salesToReviewRatio,
    tailSurvivalRatePct,
    tailSampleSize: tailSlice.length,
    amazonSelfCount,
    cnSellerRatioPct,
    avgVariationCount,
    variationSpreadWarning,
    pageQualityGapRatePct,
    top3MonopolyPct,
    identifiedBrandCount,
    identifiedBrandCoveragePct,
    reviewCatchupMonths,
    entrantMonthlyReviewsEst,
    moatIrreversible,
    reviewCatchupSummary,
    dataSource: "CALCULATED",
  };
}
