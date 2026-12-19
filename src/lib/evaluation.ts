import type { FiveYearCycleClass, TrendDataset } from "./trends";
import {
  analyzeFbaSizeAndThreshold,
  calculate3ScenarioProfitMatrix,
  calculateSeaFreightGate,
  type FbaSizeAnalysis,
  type ProductProfitStressSummary,
  type RequirementKind,
  type SeaFreightGateResult,
} from "./erp-rules-engine";
import {
  evaluateSingleMarketplace,
  mapMarketplaceToLegacy4D,
  type FiveDimensionBreakdown,
  type MarketplaceEvaluation,
  type SeaFreightScoring4DResult,
} from "./scoring-engine";
import {
  evaluateDualMarketplaceQuant,
  type CalibrationPrior,
  type DualMarketplaceQuantDecision,
  type MarketplaceQuantAnalysis,
  type QuantVerdict,
  type StrategyTrack,
} from "./quant-decision-engine";
import { sanitizeCompetitorBrand } from "./brand-utils";
import type { CompetitorSnapshotLike } from "./competitor-cleaner";

export type {
  FiveDimensionBreakdown,
  MarketplaceEvaluation,
  CalibrationPrior,
  DualMarketplaceQuantDecision,
  MarketplaceQuantAnalysis,
  QuantVerdict,
  StrategyTrack,
  CompetitorSnapshotLike,
};

export interface BundleSchemeItem {
  id: string;
  schemeTitle: string;
  targetPainPoint: string;
  accessories: Array<{
    name: string;
    specNote: string;
    unitCostRmb: number;
    quantityPerUnit: number;
  }>;
  addedCostRmb: number;
  estimatedUkPriceUpliftGbp: number;
  estimatedDePriceUpliftEur: number;
  positioningCopy: string;
}

export interface BundleAnalysisPayload {
  painCategories: Array<{
    category: string;
    shareHint: string;
    evidence: string;
    sourcing1688Fix: string;
  }>;
  bundleSchemes: BundleSchemeItem[];
  analyzedAt?: string;
  model?: string;
}

export interface AirTestLaunchPlan {
  units: number; // default 150
  airFreightRateRmbPerKg: number;
  unitAirFreightRmb: number;
  unitAirLandedCostRmb: number;
  totalPurchaseCapitalRmb: number;
  totalPackQcCapitalRmb: number;
  totalAirFreightCapitalRmb: number;
  totalCapitalRmb: number;
  ukBreakEvenPriceGbp: number;
  deBreakEvenPriceEur: number;
  ukAirNetProfitRmb: number;
  deAirNetProfitRmb: number;
  seaRestockUnitSavingsRmb: number;
}

export interface AiPackagingAdviceItem {
  title: string;
  action: string;
  bomSuggestion?: string;
  estimatedCostRmb?: number;
  requirementType: "AI_SUGGESTED";
}

export interface CompliancePrecheckItem {
  itemCode: string;
  marketplace: "UK" | "DE" | "BOTH";
  title: string;
  reason: string;
  requirementType: RequirementKind;
}

export type TargetSite = "UK" | "DE" | "UK_DE";
export type ResearchStatus = "RESEARCHING" | "SAMPLED" | "APPROVED" | "REJECTED";
export type TrendStatus = "RISING" | "STEADY" | "SEASONAL" | "DECLINING";
export type EvaluationGrade = "S" | "A" | "C" | "VETO" | "PENDING_COMPETITORS";

export const OFFSITE_SOURCE_OPTIONS = [
  "Google Shopping",
  "TikTok UK",
  "HotUKDeals",
  "mydealz.de",
  "idealo.de",
] as const;

export const TARGET_SITE_LABELS: Record<TargetSite, string> = {
  UK: "英国站 (UK)",
  DE: "德国站 (DE)",
  UK_DE: "英德双站 (UK & DE)",
};

export const STATUS_LABELS: Record<ResearchStatus, string> = {
  RESEARCHING: "调研中",
  SAMPLED: "已寄样测试",
  APPROVED: "已立项",
  REJECTED: "已淘汰",
};

export const TREND_LABELS: Record<TrendStatus, string> = {
  RISING: "持续上升",
  STEADY: "平稳刚需",
  SEASONAL: "季节性波动",
  DECLINING: "下滑",
};

export const GRADE_META: Record<
  EvaluationGrade,
  {
    shortLabel: string;
    fullLabel: string;
    action: string;
  }
> = {
  S: {
    shortLabel: "S级",
    fullLabel: "S级（强烈建议立项）",
    action: "强烈建议立即立项并启动打样开发",
  },
  A: {
    shortLabel: "A级",
    fullLabel: "A级（建议差异化微创新后立项）",
    action: "建议结合竞品差评痛点完成微创新后立项",
  },
  C: {
    shortLabel: "C级",
    fullLabel: "C级（建议淘汰）",
    action: "综合竞争力偏弱，建议淘汰或重新选款",
  },
  VETO: {
    shortLabel: "淘汰 - Veto",
    fullLabel: "淘汰 - Veto（触发一票否决红线）",
    action: "触发硬性红线，当前禁止立项，请整改后重评",
  },
  PENDING_COMPETITORS: {
    shortLabel: "待补充竞品",
    fullLabel: "待补充竞品（尚未完成站内竞品评估）",
    action: "请先在区块 B 录入或上传至少 1 条竞品 CSV，系统将自动计算最终 S/A/C 评级",
  },
};

export interface CompetitorInput {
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
}

export interface ResearchFormInput {
  id?: string;
  name: string;
  imageUrl: string;
  targetSite: TargetSite;
  status: ResearchStatus;
  dataOrigin?: string;
  fbaSizeTier?: string;

  // Block A
  ukKeyword: string;
  deKeyword: string;
  trendStatus: TrendStatus;
  peakMonths: string;
  daysToPeak: number | null;
  offsiteSources: string[];
  offsiteMaxPriceGbp: number | null;
  offsiteMaxPriceEur: number | null;
  offsiteNotes: string;
  trendData?: TrendDataset | null;
  trendFiveYearClass?: FiveYearCycleClass;
  ukReturnRatePct?: number;
  deReturnRatePct?: number;
  usValidated?: boolean;
  usTrendSummary?: string;
  complianceVacuumFlag?: boolean;

  // Block B
  painPoints: string;
  vocRawReviewsText?: string;
  aiMarketSummary?: string;
  aiPackagingAdvice?: AiPackagingAdviceItem[];
  aiCompliancePrecheck?: CompliancePrecheckItem[];
  aiBundleAnalysis?: BundleAnalysisPayload | null;
  competitors: CompetitorInput[];

  // Block C
  sourcingUrl?: string;
  purchasePriceRmb: number;
  packagingCostRmb: number;
  qcLaborCostRmb?: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightG: number;
  shippingRateRmbPerKg: number;
  airFreightRateRmbPerKg?: number;
  strategyTrack?: StrategyTrack;
  airFreightPricePerKg?: number;
  eventWindowDays?: number;
  packingSecondsPerUnit?: number;
  snapshots?: CompetitorSnapshotLike[];
  calibrationPriors?: {
    uk?: CalibrationPrior | null;
    de?: CalibrationPrior | null;
  };
  peakSeasonStartDate?: string;
  supplierLeadTimeDays?: number;
  ukTargetPriceGbp: number;
  ukExchangeRate: number;
  deTargetPriceEur: number;
  deExchangeRate: number;
  commissionRate: number;
  ukFbaFeeGbp: number;
  deFbaFeeEur: number;
  fbaFeeAutoSync: boolean;
  adRate: number;

  // Block D
  attrHasBattery?: boolean;
  attrFoodOrChild?: boolean;
  attrHasBrandOrDesign?: boolean;
  patentChecked: boolean;
  ukcaChecked: boolean;
  ceEprChecked: boolean;
}

export interface BrandShare {
  brand: string;
  monthlySales: number;
  sharePct: number;
}

export interface WeakCompetitorSummary {
  asin: string;
  brand: string;
  site: "UK" | "DE";
  price: number;
  currency: string;
  monthlySales: number;
  reviewsCount: number;
  rating: number;
}

export interface OnSiteMetrics {
  sampleCount: number;
  totalMonthlySales: number;
  avgPrice: number;
  ukAvgPriceGbp: number | null;
  deAvgPriceEur: number | null;
  ukMedianPriceGbp: number | null;
  deMedianPriceEur: number | null;
  p25Price: number | null;
  p75Price: number | null;
  top3Brands: BrandShare[];
  top3MonopolyPct: number;
  identifiedBrandCount: number;
  identifiedBrandCoveragePct: number;
  monopolyWarning: boolean;
  avgReviewsCount: number;
  p25Reviews: number;
  medianReviewsCount: number;
  avgMonthlyNewReviews: number;
  avgVariationCount: number;
  avgRating: number;
  ratingSweetSpot: boolean;
  lowRatingPainRatioPct: number;
  weakCompetitors: WeakCompetitorSummary[];
  weakCompetitorCount: number;
  hotNewListings: Array<{
    asin: string;
    brand: string;
    site: string;
    monthlySales: number;
    listingDate: string;
    daysSinceListing: number;
  }>;
  recent180dCount: number;
  hasHotNewListing: boolean;
  ukAvgFbaFeeGbp: number | null;
  deAvgFbaFeeEur: number | null;
  overallAvgFbaFee: number | null;
  cnSellerCount: number;
  cnSellerRatioPct: number;
  extractedHighlights: string[];
}

export interface SiteProfitResult {
  site: "UK" | "DE";
  currency: "GBP" | "EUR";
  vatRate: number;
  targetPrice: number;
  exchangeRate: number;
  effectiveFbaFee: number;
  grossRevenueRmb: number;
  vatLocal: number;
  vatRmb: number;
  commissionRmb: number;
  adCostRmb: number;
  fbaFeeRmb: number;
  returnRatePct: number;
  returnLossRmb: number;
  firstLegShippingRmb: number;
  purchasePriceRmb: number;
  packagingCostRmb: number;
  qcLaborCostRmb: number;
  certAmortizationRmb: number;
  totalUnitCostRmb: number;
  netProfitRmb: number;
  marginPct: number;
  stressedNetProfitRmb: number;
  stressedMarginPct: number;
  conservativeNetProfitRmb: number;
  medianPrice: number | null;
  marginAtMedianPct: number | null;
  netProfitAtMedianRmb: number | null;
  unitRoiPct: number;
  breakEvenPrice: number;
  maxBreakEvenAcosPct: number;
  marginWarning: boolean;
}

export interface ProfitMetrics {
  actualWeightKg: number;
  volumetricWeightKg: number;
  billableWeightKg: number;
  isVolumetricApplied: boolean;
  firstLegShippingRmb: number;
  certAmortizationRmb: number;
  fbaAnalysis: FbaSizeAnalysis;
  stressMatrix: ProductProfitStressSummary;
  airTestPlan: AirTestLaunchPlan;
  uk: SiteProfitResult;
  de: SiteProfitResult;
  ukMarginAtMedianPct: number | null;
  deMarginAtMedianPct: number | null;
  effectiveMarginPct: number;
  effectiveNetProfitRmb: number;
  marginWarning: boolean;
}

export interface SeaFreightSummary {
  uk: SeaFreightGateResult;
  de: SeaFreightGateResult;
  hasOverdue: boolean;
  hasUrgent: boolean;
}

export interface EvaluationResult {
  onsite: OnSiteMetrics;
  profit: ProfitMetrics;
  seaFreight: SeaFreightSummary;
  isVetoed: boolean;
  vetoReasons: string[];
  scores: {
    offsiteTotal: number;
    offsiteTrend: number;
    offsiteBuzz: number;
    onsiteTotal: number;
    onsiteMonopoly: number;
    onsiteNewListing: number;
    onsiteRating: number;
    financialTotal: number;
  };
  scoring4D: SeaFreightScoring4DResult;
  scoring5D: FiveDimensionBreakdown;
  ukEvaluation: MarketplaceEvaluation;
  deEvaluation: MarketplaceEvaluation;
  quantDecision: DualMarketplaceQuantDecision;
  sortPriorityKey: number;
  strategyBadge: string;
  rawScore: number;
  isGradeCapped: boolean;
  capReasons: string[];
  totalScore: number;
  grade: EvaluationGrade;
  gradeLabel: string;
  actionAdvice: string;
  diagnosisText: string;
}

const UK_VAT_RATE = 0.2;
const DE_VAT_RATE = 0.19;

export function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

export function round1(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10) / 10;
}

export function computeDaysSince(dateStr: string, referenceDate = new Date()): number | null {
  if (!dateStr || !dateStr.trim()) return null;
  const parsed = new Date(dateStr.trim());
  if (Number.isNaN(parsed.getTime())) return null;
  const diffMs = referenceDate.getTime() - parsed.getTime();
  return Math.floor(diffMs / (1000 * 60 * 60 * 24));
}

function computePercentile(sortedAsc: number[], p: number): number | null {
  if (sortedAsc.length === 0) return null;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const idx = (sortedAsc.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedAsc[lo];
  const frac = idx - lo;
  return sortedAsc[lo] * (1 - frac) + sortedAsc[hi] * frac;
}

export function calculateOnSiteMetrics(
  competitors: CompetitorInput[],
  referenceDate = new Date(),
  coreKeywords?: string[]
): OnSiteMetrics {
  const sampleCount = competitors.length;
  if (sampleCount === 0) {
    return {
      sampleCount: 0,
      totalMonthlySales: 0,
      avgPrice: 0,
      ukAvgPriceGbp: null,
      deAvgPriceEur: null,
      ukMedianPriceGbp: null,
      deMedianPriceEur: null,
      p25Price: null,
      p75Price: null,
      top3Brands: [],
      top3MonopolyPct: 0,
      identifiedBrandCount: 0,
      identifiedBrandCoveragePct: 0,
      monopolyWarning: false,
      avgReviewsCount: 0,
      p25Reviews: 0,
      medianReviewsCount: 0,
      avgMonthlyNewReviews: 0,
      avgVariationCount: 1,
      avgRating: 0,
      ratingSweetSpot: false,
      lowRatingPainRatioPct: 0,
      weakCompetitors: [],
      weakCompetitorCount: 0,
      hotNewListings: [],
      recent180dCount: 0,
      hasHotNewListing: false,
      ukAvgFbaFeeGbp: null,
      deAvgFbaFeeEur: null,
      overallAvgFbaFee: null,
      cnSellerCount: 0,
      cnSellerRatioPct: 0,
      extractedHighlights: [],
    };
  }

  let totalMonthlySales = 0;
  let totalPrice = 0;
  let totalReviews = 0;
  let totalRating = 0;
  let ratingCount = 0;
  let lowRatingPainCount = 0;
  let totalMonthlyNewReviews = 0;
  let totalVariationCount = 0;

  let ukPriceSum = 0;
  let ukPriceCount = 0;
  let dePriceSum = 0;
  let dePriceCount = 0;
  const ukPrices: number[] = [];
  const dePrices: number[] = [];
  const allPrices: number[] = [];
  const allReviews: number[] = [];

  let ukFbaSum = 0;
  let ukFbaCount = 0;
  let deFbaSum = 0;
  let deFbaCount = 0;
  let allFbaSum = 0;
  let allFbaCount = 0;

  const brandMap = new Map<string, { displayName: string; sales: number }>();
  let identifiedBrandCount = 0;
  let identifiedBrandSales = 0;
  const hotNewListings: OnSiteMetrics["hotNewListings"] = [];
  const weakCompetitors: WeakCompetitorSummary[] = [];
  let recent180dCount = 0;
  let cnSellerCount = 0;
  let knownOriginCount = 0;
  const featureCorpusParts: string[] = [];

  for (const c of competitors) {
    const sales = Number(c.monthlySales) || 0;
    const price = Number(c.price) || 0;
    const reviews = Math.max(0, Number(c.reviewsCount) || 0);
    const rating = Number(c.rating) || 0;
    const fba = Number(c.fbaFee) || 0;
    const monthlyNewRev = Math.max(0, Number(c.monthlyNewReviews) || 0);
    const variationCnt = Math.max(1, Number(c.variationCount) || 1);
    const siteUpper = (c.site || "").trim().toUpperCase();
    const currUpper = (c.currency || "").trim().toUpperCase();
    const normalizedSite: "UK" | "DE" =
      siteUpper === "DE"
        ? "DE"
        : siteUpper === "UK" || siteUpper === "GB"
        ? "UK"
        : currUpper === "EUR"
        ? "DE"
        : "UK";

    totalMonthlySales += sales;
    totalPrice += price;
    totalReviews += reviews;
    totalMonthlyNewReviews += monthlyNewRev;
    totalVariationCount += variationCnt;
    allReviews.push(reviews);
    if (price > 0) allPrices.push(price);

    if (rating > 0) {
      totalRating += rating;
      ratingCount += 1;
      if (rating >= 3.8 && rating <= 4.3) {
        lowRatingPainCount += 1;
      }
    }

    if (normalizedSite === "UK") {
      if (price > 0) {
        ukPriceSum += price;
        ukPriceCount += 1;
        ukPrices.push(price);
      }
      if (fba > 0) {
        ukFbaSum += fba;
        ukFbaCount += 1;
      }
    } else {
      if (price > 0) {
        dePriceSum += price;
        dePriceCount += 1;
        dePrices.push(price);
      }
      if (fba > 0) {
        deFbaSum += fba;
        deFbaCount += 1;
      }
    }

    if (fba > 0) {
      allFbaSum += fba;
      allFbaCount += 1;
    }

    const cleanBrand = sanitizeCompetitorBrand(c.brand, { coreKeywords });
    const rawBrand = cleanBrand || "未识别品牌";
    if (cleanBrand) {
      identifiedBrandCount += 1;
      identifiedBrandSales += sales;
      const brandKey = cleanBrand.toLowerCase();
      const existing = brandMap.get(brandKey);
      if (existing) {
        existing.sales += sales;
      } else {
        brandMap.set(brandKey, { displayName: cleanBrand, sales });
      }
    }

    // Weak competitor vulnerability: (reviews < 50 OR rating < 4.2) AND monthlySales >= 100
    if ((reviews < 50 || (rating > 0 && rating < 4.2)) && sales >= 100) {
      weakCompetitors.push({
        asin: c.asin,
        brand: rawBrand,
        site: normalizedSite,
        price: round2(price),
        currency: normalizedSite === "DE" ? "EUR" : "GBP",
        monthlySales: sales,
        reviewsCount: reviews,
        rating: round2(rating),
      });
    }

    const daysSince =
      typeof c.daysSinceLaunch === "number" && Number.isFinite(c.daysSinceLaunch)
        ? Math.max(0, Math.round(c.daysSinceLaunch))
        : computeDaysSince(c.listingDate, referenceDate);
    if (daysSince !== null && daysSince >= 0 && daysSince <= 180) {
      recent180dCount += 1;
      if (sales >= 300) {
        hotNewListings.push({
          asin: c.asin,
          brand: rawBrand,
          site: normalizedSite,
          monthlySales: sales,
          listingDate: c.listingDate,
          daysSinceListing: daysSince,
        });
      }
    }

    const originRaw = String(c.sellerOrigin || "").trim().toUpperCase();
    if (originRaw) {
      knownOriginCount += 1;
      if (
        originRaw === "CN" ||
        originRaw === "CHINA" ||
        originRaw.includes("中国") ||
        originRaw === "HK"
      ) {
        cnSellerCount += 1;
      }
    }
    const combinedSpecText = [c.bulletPoints, c.techSpecs]
      .map((t) => String(t || "").trim())
      .filter(Boolean)
      .join(" ");
    if (combinedSpecText) featureCorpusParts.push(combinedSpecText);
  }

  const cnSellerRatioPct =
    knownOriginCount > 0
      ? round1((cnSellerCount / knownOriginCount) * 100)
      : 0;

  // Extract high-frequency materials & core selling points from bulletPoints / techSpecs
  const FEATURE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
    { label: "不锈钢 / 304 食品级材质", regex: /\b(stainless\s*steel|304|edelstahl)\b|不锈钢/i },
    { label: "食品级硅胶 / BPA-Free", regex: /\b(silicone|bpa[\s-]*free|food[\s-]*grade|silikon)\b|硅胶/i },
    { label: "防水 / 防潮 / 防漏结构", regex: /\b(waterproof|leak[\s-]*proof|wasserdicht|auslaufsicher|ip6[5-8])\b|防水|防漏/i },
    { label: "可折叠 / 省空间便携设计", regex: /\b(foldable|collapsible|portable|space[\s-]*saving|faltbar|tragbar)\b|折叠|便携/i },
    { label: "磁吸 / 免打孔快捷安装", regex: /\b(magnetic|self[\s-]*adhesive|no[\s-]*drill|magnetisch|selbstklebend|ohne\s*bohren)\b|磁吸|免打孔|自粘/i },
    { label: "USB-C 充电 / 太阳能供电", regex: /\b(usb[\s-]*c|rechargeable|solar|aufladbar)\b|充电|太阳能/i },
    { label: "加厚耐用 / 抗摔防滑底座", regex: /\b(heavy[\s-]*duty|non[\s-]*slip|anti[\s-]*slip|thickened|rutschfest)\b|防滑|加厚/i },
    { label: "环保木质 / 竹制北欧风", regex: /\b(bamboo|wooden|natural\s*wood|bambus|holz)\b|木质|竹制/i },
    { label: "多件组合套装 (2-Pack / Set)", regex: /\b(\d+\s*[- ]?pack|set\s*of\s*\d+|\d+er\s*set)\b|件套|套装/i },
    { label: "易清洗 / 支持洗碗机", regex: /\b(dishwasher\s*safe|easy\s*to\s*clean|spülmaschinenfest)\b|洗碗机|易清洗/i },
  ];
  const extractedHighlights: string[] = [];
  if (featureCorpusParts.length > 0) {
    const counts = FEATURE_PATTERNS.map((fp) => ({
      label: fp.label,
      hits: featureCorpusParts.filter((txt) => fp.regex.test(txt)).length,
    }))
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits);
    for (const c of counts.slice(0, 5)) {
      extractedHighlights.push(`${c.label}（${c.hits}款竞品提及）`);
    }
  }

  const identifiedBrandCoveragePct =
    sampleCount > 0 ? round1((identifiedBrandCount / sampleCount) * 100) : 0;
  const sortedBrands = Array.from(brandMap.values()).sort((a, b) => b.sales - a.sales);
  const top3Brands: BrandShare[] = sortedBrands.slice(0, 3).map((b) => ({
    brand: b.displayName,
    monthlySales: b.sales,
    sharePct:
      identifiedBrandSales > 0
        ? round1((b.sales / identifiedBrandSales) * 100)
        : 0,
  }));

  const top3SalesSum = sortedBrands.slice(0, 3).reduce((acc, b) => acc + b.sales, 0);
  const top3MonopolyPct =
    identifiedBrandCount >= 3 && identifiedBrandSales > 0
      ? round1((top3SalesSum / identifiedBrandSales) * 100)
      : 0;

  const avgRating = ratingCount > 0 ? round2(totalRating / ratingCount) : 0;
  const ratingSweetSpot = avgRating >= 3.8 && avgRating <= 4.4;
  const lowRatingPainRatioPct =
    ratingCount > 0 ? round1((lowRatingPainCount / ratingCount) * 100) : 0;

  ukPrices.sort((a, b) => a - b);
  dePrices.sort((a, b) => a - b);
  allPrices.sort((a, b) => a - b);
  allReviews.sort((a, b) => a - b);
  weakCompetitors.sort((a, b) => b.monthlySales - a.monthlySales);

  const ukMed = computePercentile(ukPrices, 0.5);
  const deMed = computePercentile(dePrices, 0.5);
  const p25P = computePercentile(allPrices, 0.25);
  const p75P = computePercentile(allPrices, 0.75);
  const p25R = computePercentile(allReviews, 0.25);
  const medR = computePercentile(allReviews, 0.5);

  return {
    sampleCount,
    totalMonthlySales,
    avgPrice: round2(totalPrice / sampleCount),
    ukAvgPriceGbp: ukPriceCount > 0 ? round2(ukPriceSum / ukPriceCount) : null,
    deAvgPriceEur: dePriceCount > 0 ? round2(dePriceSum / dePriceCount) : null,
    ukMedianPriceGbp: ukMed !== null ? round2(ukMed) : null,
    deMedianPriceEur: deMed !== null ? round2(deMed) : null,
    p25Price: p25P !== null ? round2(p25P) : null,
    p75Price: p75P !== null ? round2(p75P) : null,
    top3Brands,
    top3MonopolyPct,
    identifiedBrandCount,
    identifiedBrandCoveragePct,
    monopolyWarning: identifiedBrandCount >= 3 && top3MonopolyPct > 60,
    avgReviewsCount: Math.round(totalReviews / sampleCount),
    p25Reviews: p25R !== null ? Math.round(p25R) : 0,
    medianReviewsCount: medR !== null ? Math.round(medR) : 0,
    avgMonthlyNewReviews: round1(totalMonthlyNewReviews / sampleCount),
    avgVariationCount: round1(totalVariationCount / sampleCount),
    avgRating,
    ratingSweetSpot,
    lowRatingPainRatioPct,
    weakCompetitors,
    weakCompetitorCount: weakCompetitors.length,
    hotNewListings,
    recent180dCount,
    hasHotNewListing: hotNewListings.length > 0,
    ukAvgFbaFeeGbp: ukFbaCount > 0 ? round2(ukFbaSum / ukFbaCount) : null,
    deAvgFbaFeeEur: deFbaCount > 0 ? round2(deFbaSum / deFbaCount) : null,
    overallAvgFbaFee: allFbaCount > 0 ? round2(allFbaSum / allFbaCount) : null,
    cnSellerCount,
    cnSellerRatioPct,
    extractedHighlights,
  };
}

export function calculateProfitMetrics(
  input: ResearchFormInput,
  onsite: OnSiteMetrics
): ProfitMetrics {
  // Exact SKILL.md §2.2 deterministic volumetric weight (/5000) & FBA size-tier margin-to-threshold analysis
  const fbaAnalysis = analyzeFbaSizeAndThreshold({
    lengthCm: input.lengthCm,
    widthCm: input.widthCm,
    heightCm: input.heightCm,
    grossWeightG: input.weightG,
  });

  const actualWeightKg = Math.max(0, Number(input.weightG) || 0) / 1000;
  const volumetricWeightKg =
    (Math.max(0, Number(input.lengthCm) || 0) *
      Math.max(0, Number(input.widthCm) || 0) *
      Math.max(0, Number(input.heightCm) || 0)) /
    5000;
  const billableWeightKg = Math.max(actualWeightKg, volumetricWeightKg);
  const shippingRate = Math.max(0, Number(input.shippingRateRmbPerKg) || 0);
  const firstLegShippingRmb = round2(billableWeightKg * shippingRate);

  const effectiveUkFba =
    input.fbaFeeAutoSync && onsite.ukAvgFbaFeeGbp !== null
      ? onsite.ukAvgFbaFeeGbp
      : Number(input.ukFbaFeeGbp) > 0
      ? Number(input.ukFbaFeeGbp)
      : fbaAnalysis.ukFeeGbp;

  const effectiveDeFba =
    input.fbaFeeAutoSync && onsite.deAvgFbaFeeEur !== null
      ? onsite.deAvgFbaFeeEur
      : Number(input.deFbaFeeEur) > 0
      ? Number(input.deFbaFeeEur)
      : fbaAnalysis.deFeeEur;

  const safePurchase = Math.max(0, Number(input.purchasePriceRmb) || 0);
  const safePackagingCostRmb =
    input.packagingCostRmb === undefined || input.packagingCostRmb === null
      ? 2.5
      : Math.max(0, Number(input.packagingCostRmb) || 0);
  const safeQcLaborRmb =
    input.qcLaborCostRmb === undefined || input.qcLaborCostRmb === null
      ? 1.2
      : Math.max(0, Number(input.qcLaborCostRmb) || 0);

  const ukFx = Number(input.ukExchangeRate) > 0 ? Number(input.ukExchangeRate) : 9.2;
  const deFx = Number(input.deExchangeRate) > 0 ? Number(input.deExchangeRate) : 7.8;

  // Exact SKILL.md §2.3 3-Scenario Stress Profit Matrix (Optimistic / Baseline / Conservative)
  // DE return rate 8-12% > UK 4-6%, 4-part Landed Cost, Break-even Price & Max Break-even ACOS
  const stressMatrix = calculate3ScenarioProfitMatrix({
    purchasePriceRmb: safePurchase,
    packagingBomRmb: safePackagingCostRmb,
    qcLaborRmb: safeQcLaborRmb,
    headFreightRmb: firstLegShippingRmb,
    ukSellingPriceGbp: input.ukTargetPriceGbp,
    deSellingPriceEur: input.deTargetPriceEur,
    ukFbaFeeGbp: effectiveUkFba,
    deFbaFeeEur: effectiveDeFba,
    ukExchangeRate: ukFx,
    deExchangeRate: deFx,
    commissionRatePct: input.commissionRate,
    adAcosPct: input.adRate,
    ukReturnRatePct: input.ukReturnRatePct ?? 5,
    deReturnRatePct: input.deReturnRatePct ?? 10,
  });

  // 150-Unit Air-Freight Test Launch + Sea-Freight Restock Capital Calculator
  const airUnits = 150;
  const airRate =
    Number(input.airFreightRateRmbPerKg) > 0
      ? Number(input.airFreightRateRmbPerKg)
      : 48;
  const unitAirFreightRmb = round2(billableWeightKg * airRate);
  const airStressMatrix = calculate3ScenarioProfitMatrix({
    purchasePriceRmb: safePurchase,
    packagingBomRmb: safePackagingCostRmb,
    qcLaborRmb: safeQcLaborRmb,
    headFreightRmb: unitAirFreightRmb,
    ukSellingPriceGbp: input.ukTargetPriceGbp,
    deSellingPriceEur: input.deTargetPriceEur,
    ukFbaFeeGbp: effectiveUkFba,
    deFbaFeeEur: effectiveDeFba,
    ukExchangeRate: ukFx,
    deExchangeRate: deFx,
    commissionRatePct: input.commissionRate,
    adAcosPct: input.adRate,
    ukReturnRatePct: input.ukReturnRatePct ?? 5,
    deReturnRatePct: input.deReturnRatePct ?? 10,
  });
  const ukAirBase = airStressMatrix.uk.scenarios.find(
    (s) => s.scenario === "BASELINE"
  );
  const deAirBase = airStressMatrix.de.scenarios.find(
    (s) => s.scenario === "BASELINE"
  );
  const unitAirLandedCostRmb = airStressMatrix.landedCostBreakdownRmb.totalLandedCostRmb;
  const airTestPlan: AirTestLaunchPlan = {
    units: airUnits,
    airFreightRateRmbPerKg: round2(airRate),
    unitAirFreightRmb,
    unitAirLandedCostRmb,
    totalPurchaseCapitalRmb: round2(safePurchase * airUnits),
    totalPackQcCapitalRmb: round2((safePackagingCostRmb + safeQcLaborRmb) * airUnits),
    totalAirFreightCapitalRmb: round2(unitAirFreightRmb * airUnits),
    totalCapitalRmb: round2(unitAirLandedCostRmb * airUnits),
    ukBreakEvenPriceGbp: airStressMatrix.uk.breakEvenPrice,
    deBreakEvenPriceEur: airStressMatrix.de.breakEvenPrice,
    ukAirNetProfitRmb: ukAirBase?.netProfitRmb ?? 0,
    deAirNetProfitRmb: deAirBase?.netProfitRmb ?? 0,
    seaRestockUnitSavingsRmb: round2(Math.max(0, unitAirFreightRmb - firstLegShippingRmb)),
  };

  // Fixed compliance registration/testing amortization across first 500-unit order:
  // Battery/electric: ¥10/unit; Food contact / Child safety: ¥8/unit
  const certAmortizationRmb = round2(
    (input.attrHasBattery ? 10 : 0) + (input.attrFoodOrChild ? 8 : 0)
  );

  // Market median-price stress test (if site has competitor P50 median price)
  const medianStressMatrix = calculate3ScenarioProfitMatrix({
    purchasePriceRmb: safePurchase,
    packagingBomRmb: safePackagingCostRmb,
    qcLaborRmb: safeQcLaborRmb + certAmortizationRmb,
    headFreightRmb: firstLegShippingRmb,
    ukSellingPriceGbp: onsite.ukMedianPriceGbp ?? 0,
    deSellingPriceEur: onsite.deMedianPriceEur ?? 0,
    ukFbaFeeGbp: effectiveUkFba,
    deFbaFeeEur: effectiveDeFba,
    ukExchangeRate: ukFx,
    deExchangeRate: deFx,
    commissionRatePct: input.commissionRate,
    adAcosPct: input.adRate,
    ukReturnRatePct: input.ukReturnRatePct ?? 5,
    deReturnRatePct: input.deReturnRatePct ?? 10,
  });

  const buildSiteResult = (
    site: "UK" | "DE",
    currency: "GBP" | "EUR",
    vatRate: number,
    targetPrice: number,
    exchangeRate: number,
    effectiveFbaFee: number,
    medianPrice: number | null
  ): SiteProfitResult => {
    const matrix = site === "DE" ? stressMatrix.de : stressMatrix.uk;
    const baseRow =
      matrix.scenarios.find((s) => s.scenario === "BASELINE") ??
      matrix.scenarios[0];
    const consRow =
      matrix.scenarios.find((s) => s.scenario === "CONSERVATIVE") ?? baseRow;
    const safePrice = Math.max(0, Number(targetPrice) || 0);
    const grossRevenueRmb = safePrice * exchangeRate;
    const vatLocal = safePrice > 0 ? safePrice - safePrice / (1 + vatRate) : 0;
    const vatRmb = vatLocal * exchangeRate;
    const commissionRmb = baseRow.commissionFee * exchangeRate;
    const adCostRmb = baseRow.adCost * exchangeRate;
    const fbaFeeRmb = effectiveFbaFee * exchangeRate;
    const returnLossRmb = baseRow.returnLossCost * exchangeRate;
    const totalUnitCostRmb = stressMatrix.landedCostBreakdownRmb.totalLandedCostRmb;
    const netProfitRmb = baseRow.netProfitRmb;
    const marginPct = baseRow.netMarginPct;

    // Stress profit & ROI after amortizing fixed compliance fees (first 500 units)
    const stressedNetProfitRmb = round2(netProfitRmb - certAmortizationRmb);
    const stressedMarginPct =
      grossRevenueRmb > 0
        ? round1((stressedNetProfitRmb / grossRevenueRmb) * 100)
        : 0;
    const conservativeNetProfitRmb = round2(
      consRow.netProfitRmb - certAmortizationRmb
    );
    const totalCapitalCostRmb = totalUnitCostRmb + certAmortizationRmb;
    const unitRoiPct =
      totalCapitalCostRmb > 0 && safePrice > 0
        ? round1((stressedNetProfitRmb / totalCapitalCostRmb) * 100)
        : 0;

    // Margin at competitor market P50 median price (including cert amortization)
    let marginAtMedianPct: number | null = null;
    let netProfitAtMedianRmb: number | null = null;
    if (medianPrice !== null && medianPrice > 0) {
      const medMat =
        site === "DE" ? medianStressMatrix.de : medianStressMatrix.uk;
      const medBase =
        medMat.scenarios.find((s) => s.scenario === "BASELINE") ??
        medMat.scenarios[0];
      marginAtMedianPct = round1(medBase.netMarginPct);
      netProfitAtMedianRmb = round2(medBase.netProfitRmb);
    }

    return {
      site,
      currency,
      vatRate,
      targetPrice: round2(safePrice),
      exchangeRate: round2(exchangeRate),
      effectiveFbaFee: round2(effectiveFbaFee),
      grossRevenueRmb: round2(grossRevenueRmb),
      vatLocal: round2(vatLocal),
      vatRmb: round2(vatRmb),
      commissionRmb: round2(commissionRmb),
      adCostRmb: round2(adCostRmb),
      fbaFeeRmb: round2(fbaFeeRmb),
      returnRatePct: baseRow.returnRatePct,
      returnLossRmb: round2(returnLossRmb),
      firstLegShippingRmb: round2(firstLegShippingRmb),
      purchasePriceRmb: round2(safePurchase),
      packagingCostRmb: round2(safePackagingCostRmb),
      qcLaborCostRmb: round2(safeQcLaborRmb),
      certAmortizationRmb,
      totalUnitCostRmb: round2(totalUnitCostRmb),
      netProfitRmb: round2(netProfitRmb),
      marginPct: round1(marginPct),
      stressedNetProfitRmb,
      stressedMarginPct,
      conservativeNetProfitRmb,
      medianPrice,
      marginAtMedianPct,
      netProfitAtMedianRmb,
      unitRoiPct,
      breakEvenPrice: matrix.breakEvenPrice,
      maxBreakEvenAcosPct: matrix.maxBreakEvenAcosPct,
      marginWarning: safePrice <= 0 || marginPct < 15,
    };
  };

  const uk = buildSiteResult(
    "UK",
    "GBP",
    UK_VAT_RATE,
    input.ukTargetPriceGbp,
    ukFx,
    effectiveUkFba,
    onsite.ukMedianPriceGbp
  );

  const de = buildSiteResult(
    "DE",
    "EUR",
    DE_VAT_RATE,
    input.deTargetPriceEur,
    deFx,
    effectiveDeFba,
    onsite.deMedianPriceEur
  );

  let effectiveMarginPct = 0;
  let effectiveNetProfitRmb = 0;

  if (input.targetSite === "UK") {
    effectiveMarginPct = uk.marginPct;
    effectiveNetProfitRmb = uk.netProfitRmb;
  } else if (input.targetSite === "DE") {
    effectiveMarginPct = de.marginPct;
    effectiveNetProfitRmb = de.netProfitRmb;
  } else {
    const hasUk = uk.targetPrice > 0;
    const hasDe = de.targetPrice > 0;
    if (hasUk && hasDe) {
      effectiveMarginPct = round1((uk.marginPct + de.marginPct) / 2);
      effectiveNetProfitRmb = round2((uk.netProfitRmb + de.netProfitRmb) / 2);
    } else if (hasUk) {
      effectiveMarginPct = uk.marginPct;
      effectiveNetProfitRmb = uk.netProfitRmb;
    } else if (hasDe) {
      effectiveMarginPct = de.marginPct;
      effectiveNetProfitRmb = de.netProfitRmb;
    }
  }

  return {
    actualWeightKg: Math.round(actualWeightKg * 1000) / 1000,
    volumetricWeightKg: Math.round(volumetricWeightKg * 1000) / 1000,
    billableWeightKg: Math.round(billableWeightKg * 1000) / 1000,
    isVolumetricApplied: volumetricWeightKg > actualWeightKg && volumetricWeightKg > 0,
    firstLegShippingRmb,
    certAmortizationRmb,
    fbaAnalysis,
    stressMatrix,
    airTestPlan,
    uk,
    de,
    ukMarginAtMedianPct: uk.marginAtMedianPct,
    deMarginAtMedianPct: de.marginAtMedianPct,
    effectiveMarginPct,
    effectiveNetProfitRmb,
    marginWarning: effectiveMarginPct < 15,
  };
}

export function evaluateResearch(
  input: ResearchFormInput,
  referenceDate = new Date()
): EvaluationResult {
  const coreKeywords = [input.ukKeyword || "", input.deKeyword || "", input.name || ""].filter(
    Boolean
  );
  const onsite = calculateOnSiteMetrics(
    input.competitors,
    referenceDate,
    coreKeywords
  );
  const profit = calculateProfitMetrics(input, onsite);

  // Exact SKILL.md §2.1 Sea Freight Reverse Gate (UK 38d / DE 42d + 14d FBA + 6d Pack/QC + Supplier Lead)
  const ukGate = calculateSeaFreightGate({
    marketplace: "UK",
    peakSeasonStartDate: input.peakSeasonStartDate,
    supplierLeadTimeDays: input.supplierLeadTimeDays ?? 7,
    now: referenceDate,
  });
  const deGate = calculateSeaFreightGate({
    marketplace: "DE",
    peakSeasonStartDate: input.peakSeasonStartDate,
    supplierLeadTimeDays: input.supplierLeadTimeDays ?? 7,
    now: referenceDate,
  });
  const ukActive = input.targetSite === "UK" || input.targetSite === "UK_DE";
  const deActive = input.targetSite === "DE" || input.targetSite === "UK_DE";
  const seaFreight: SeaFreightSummary = {
    uk: ukGate,
    de: deGate,
    hasOverdue:
      (ukActive && ukGate.status === "OVERDUE_SEA_FREIGHT") ||
      (deActive && deGate.status === "OVERDUE_SEA_FREIGHT"),
    hasUrgent:
      (ukActive && ukGate.status === "URGENT") ||
      (deActive && deGate.status === "URGENT"),
  };

  // 1. 一票否决红线检查
  const vetoReasons: string[] = [];

  const missingCompliance: string[] = [];
  if (!input.patentChecked) missingCompliance.push("专利与商标侵权排查");
  if (!input.ukcaChecked) missingCompliance.push("英国站 UKCA 认证");
  if (!input.ceEprChecked) missingCompliance.push("德国站 CE & EPR 包装法/WEEE");
  if (missingCompliance.length > 0) {
    vetoReasons.push(`合规初筛未全部通过（未确认：${missingCompliance.join("、")}）`);
  }

  if (profit.effectiveMarginPct < 15) {
    vetoReasons.push(
      `扣除 VAT 及头程运费后预估销售毛利率仅 ${profit.effectiveMarginPct.toFixed(1)}%，低于 15% 红线`
    );
  }

  if (
    input.trendStatus === "SEASONAL" &&
    input.daysToPeak !== null &&
    input.daysToPeak !== undefined &&
    input.daysToPeak < 45
  ) {
    vetoReasons.push(
      `Google Trends 为“季节性波动”，且距离旺季仅剩 ${input.daysToPeak} 天（< 45 天，备货与头程周期不足）`
    );
  }

  const isVetoed = vetoReasons.length > 0;

  // 2. 五维商业实战决策引擎 + 英德双站独立评级与商业风控熔断拦截
  const normalizedSiteOf = (c: CompetitorInput): "UK" | "DE" => {
    const s = String(c.site || "").trim().toUpperCase();
    const cur = String(c.currency || "").trim().toUpperCase();
    if (s === "DE") return "DE";
    if (s === "UK" || s === "GB") return "UK";
    return cur === "EUR" ? "DE" : "UK";
  };

  const ukCompetitors = (input.competitors || []).filter(
    (c) => normalizedSiteOf(c) === "UK"
  );
  const deCompetitors = (input.competitors || []).filter(
    (c) => normalizedSiteOf(c) === "DE"
  );

  const ukOnsite = calculateOnSiteMetrics(ukCompetitors, referenceDate, coreKeywords);
  const deOnsite = calculateOnSiteMetrics(deCompetitors, referenceDate, coreKeywords);

  const resolvedFiveYearClass =
    input.trendFiveYearClass || input.trendData?.analysis?.fiveYearClass || "";
  const hasPainPoints = String(input.painPoints || "").trim().length > 0;
  const hasBundlePlan = Boolean(
    input.aiBundleAnalysis &&
      Array.isArray(input.aiBundleAnalysis.bundleSchemes) &&
      input.aiBundleAnalysis.bundleSchemes.length > 0
  );

  const ukEvaluation = evaluateSingleMarketplace({
    site: "UK",
    name: input.name || "",
    ukKeyword: input.ukKeyword || "",
    deKeyword: input.deKeyword || "",
    trendStatus: input.trendStatus,
    fiveYearClass: resolvedFiveYearClass,
    daysToPeak: input.daysToPeak ?? null,
    offsiteSourcesCount: (input.offsiteSources ?? []).length,
    usValidated: Boolean(input.usValidated),
    complianceVacuumFlag: Boolean(input.complianceVacuumFlag),
    seaFreightStatus: ukGate.status,
    seaFreightDaysMargin: ukGate.daysUntilDeadline,
    sampleCount: ukOnsite.sampleCount,
    top3MonopolyPct: ukOnsite.top3MonopolyPct,
    weakCompetitorCount: ukOnsite.weakCompetitorCount,
    medianReviewsCount: ukOnsite.medianReviewsCount,
    p25Reviews: ukOnsite.p25Reviews,
    avgMonthlyNewReviews: ukOnsite.avgMonthlyNewReviews,
    avgVariationCount: ukOnsite.avgVariationCount,
    cnSellerRatioPct: ukOnsite.cnSellerRatioPct,
    recent180dCount: ukOnsite.recent180dCount,
    hasHotNewListing: ukOnsite.hasHotNewListing,
    avgRating: ukOnsite.avgRating,
    lowRatingPainRatioPct: ukOnsite.lowRatingPainRatioPct,
    hasPainPoints,
    hasBundlePlan,
    targetPrice: profit.uk.targetPrice,
    medianPrice: ukOnsite.ukMedianPriceGbp,
    marginPct: profit.uk.marginPct,
    stressedMarginPct: profit.uk.stressedMarginPct,
    marginAtMedianPct: profit.uk.marginAtMedianPct,
    conservativeNetProfitRmb: profit.uk.conservativeNetProfitRmb,
    maxBreakEvenAcosPct: profit.uk.maxBreakEvenAcosPct,
    unitRoiPct: profit.uk.unitRoiPct,
    firstLegShippingRmb: profit.firstLegShippingRmb,
    grossRevenueRmb: profit.uk.grossRevenueRmb,
    certAmortizationRmb: profit.certAmortizationRmb,
    fbaThresholdAlertCount: profit.fbaAnalysis.thresholdAlerts.length,
    attrHasBattery: Boolean(input.attrHasBattery),
    attrFoodOrChild: Boolean(input.attrFoodOrChild),
    attrHasBrandOrDesign: Boolean(input.attrHasBrandOrDesign),
  });

  const deEvaluation = evaluateSingleMarketplace({
    site: "DE",
    name: input.name || "",
    ukKeyword: input.ukKeyword || "",
    deKeyword: input.deKeyword || "",
    trendStatus: input.trendStatus,
    fiveYearClass: resolvedFiveYearClass,
    daysToPeak: input.daysToPeak ?? null,
    offsiteSourcesCount: (input.offsiteSources ?? []).length,
    usValidated: Boolean(input.usValidated),
    complianceVacuumFlag: Boolean(input.complianceVacuumFlag),
    seaFreightStatus: deGate.status,
    seaFreightDaysMargin: deGate.daysUntilDeadline,
    sampleCount: deOnsite.sampleCount,
    top3MonopolyPct: deOnsite.top3MonopolyPct,
    weakCompetitorCount: deOnsite.weakCompetitorCount,
    medianReviewsCount: deOnsite.medianReviewsCount,
    p25Reviews: deOnsite.p25Reviews,
    avgMonthlyNewReviews: deOnsite.avgMonthlyNewReviews,
    avgVariationCount: deOnsite.avgVariationCount,
    cnSellerRatioPct: deOnsite.cnSellerRatioPct,
    recent180dCount: deOnsite.recent180dCount,
    hasHotNewListing: deOnsite.hasHotNewListing,
    avgRating: deOnsite.avgRating,
    lowRatingPainRatioPct: deOnsite.lowRatingPainRatioPct,
    hasPainPoints,
    hasBundlePlan,
    targetPrice: profit.de.targetPrice,
    medianPrice: deOnsite.deMedianPriceEur,
    marginPct: profit.de.marginPct,
    stressedMarginPct: profit.de.stressedMarginPct,
    marginAtMedianPct: profit.de.marginAtMedianPct,
    conservativeNetProfitRmb: profit.de.conservativeNetProfitRmb,
    maxBreakEvenAcosPct: profit.de.maxBreakEvenAcosPct,
    unitRoiPct: profit.de.unitRoiPct,
    firstLegShippingRmb: profit.firstLegShippingRmb,
    grossRevenueRmb: profit.de.grossRevenueRmb,
    certAmortizationRmb: profit.certAmortizationRmb,
    fbaThresholdAlertCount: profit.fbaAnalysis.thresholdAlerts.length,
    attrHasBattery: Boolean(input.attrHasBattery),
    attrFoodOrChild: Boolean(input.attrFoodOrChild),
    attrHasBrandOrDesign: Boolean(input.attrHasBrandOrDesign),
  });

  // Select primary marketplace evaluation for active targetSite & overall recommendation
  const gradeRank = (g: EvaluationGrade): number =>
    g === "S" ? 4 : g === "A" ? 3 : g === "C" ? 2 : g === "PENDING_COMPETITORS" ? 1 : 0;

  let primaryEval: MarketplaceEvaluation;
  if (input.targetSite === "UK") {
    primaryEval = ukEvaluation;
  } else if (input.targetSite === "DE") {
    primaryEval = deEvaluation;
  } else {
    // UK_DE: prefer the site that has samples and higher qualified grade/score
    const ukHas = ukEvaluation.siteSampleCount > 0;
    const deHas = deEvaluation.siteSampleCount > 0;
    if (ukHas && !deHas) {
      primaryEval = ukEvaluation;
    } else if (deHas && !ukHas) {
      primaryEval = deEvaluation;
    } else if (gradeRank(deEvaluation.grade) !== gradeRank(ukEvaluation.grade)) {
      primaryEval =
        gradeRank(deEvaluation.grade) > gradeRank(ukEvaluation.grade)
          ? deEvaluation
          : ukEvaluation;
    } else {
      primaryEval =
        deEvaluation.rawScore > ukEvaluation.rawScore
          ? deEvaluation
          : ukEvaluation;
    }
  }

  const scoring5D = primaryEval.dimensions;
  const scoring4D = mapMarketplaceToLegacy4D(primaryEval);

  // Aggregate capReasons across active sites with site prefix when UK_DE
  const capReasons: string[] = [];
  if (input.targetSite === "UK") {
    capReasons.push(...ukEvaluation.capReasons);
  } else if (input.targetSite === "DE") {
    capReasons.push(...deEvaluation.capReasons);
  } else {
    ukEvaluation.capReasons.forEach((r) => capReasons.push(`[UK] ${r}`));
    deEvaluation.capReasons.forEach((r) => capReasons.push(`[DE] ${r}`));
  }

  // Backwards-compatible score fields
  const offsiteTotal = scoring5D.demandCycle.score;
  const offsiteTrend = Math.max(
    0,
    offsiteTotal - ((input.offsiteSources?.length ?? 0) > 0 ? 1 : 0)
  );
  const offsiteBuzz = offsiteTotal - offsiteTrend;
  const onsiteTotal = scoring5D.competitionEntry.score;
  const onsiteMonopoly =
    onsite.sampleCount === 0
      ? 0
      : onsite.top3MonopolyPct < 40
      ? 7
      : onsite.top3MonopolyPct <= 60
      ? 4
      : 1;
  const onsiteNewListing =
    onsite.sampleCount === 0
      ? 0
      : onsite.weakCompetitorCount >= 3
      ? 8
      : onsite.weakCompetitorCount > 0
      ? 4
      : 0;
  const onsiteRating = Math.max(0, onsiteTotal - onsiteMonopoly - onsiteNewListing);
  const financialTotal = scoring5D.profitRoi.score;

  const isPendingCompetitors = onsite.sampleCount === 0;
  const rawScore = primaryEval.rawScore;

  // 2b. 投研级量化决策引擎（竞品降噪、生态位空洞、耦合蒙特卡洛、12月现金流与双轨硬门禁）
  const quantDecision = evaluateDualMarketplaceQuant(input, {
    snapshots: input.snapshots,
    calibrationPriors: input.calibrationPriors,
    referenceDate,
  });

  // Backward-compatible mapping: GO -> S/A, CONDITIONAL -> C, REJECT -> VETO, PENDING -> PENDING_COMPETITORS
  const primaryQuant =
    quantDecision.primarySite === "DE" ? quantDecision.de : quantDecision.uk;
  const effectiveVetoed =
    isVetoed || quantDecision.overallVerdict === "REJECT";
  const effectiveVetoReasons = [...vetoReasons];
  if (quantDecision.overallVerdict === "REJECT") {
    for (const g of primaryQuant.failedHardGates) {
      const msg = `[${primaryQuant.site} 硬门禁] ${g.title}：${g.reason}`;
      if (!effectiveVetoReasons.includes(msg)) {
        effectiveVetoReasons.push(msg);
      }
    }
  }

  let grade: EvaluationGrade = "VETO";
  if (quantDecision.overallVerdict === "PENDING") {
    grade = "PENDING_COMPETITORS";
  } else if (effectiveVetoed) {
    grade = "VETO";
  } else if (quantDecision.overallVerdict === "CONDITIONAL") {
    grade = "C";
  } else {
    // GO -> S (high ROIC & Monte Carlo confidence) or A
    grade =
      primaryQuant.cashflow.annualizedRoicPct >= 120 &&
      primaryQuant.monteCarlo.profitProbabilityPct >= 85
        ? "S"
        : "A";
  }

  const isGradeCapped =
    grade === "C" &&
    (primaryEval.isGradeCapped || primaryQuant.conditionalGates.length > 0);
  if (primaryQuant.conditionalGates.length > 0) {
    for (const cg of primaryQuant.conditionalGates) {
      const msg = `[${primaryQuant.site} 条件门禁] ${cg.title}：${cg.reason}`;
      if (!capReasons.includes(msg)) capReasons.push(msg);
    }
  }

  const totalScore =
    grade === "PENDING_COMPETITORS"
      ? scoring5D.demandCycle.score + scoring5D.compliancePhysics.score
      : grade === "VETO"
      ? 0
      : rawScore;

  // Dual-site launch strategy badge
  let strategyBadge = "⏳ 待补充站内竞品";
  const ukGood = ukEvaluation.grade === "S" || ukEvaluation.grade === "A";
  const deGood = deEvaluation.grade === "S" || deEvaluation.grade === "A";

  if (isPendingCompetitors) {
    strategyBadge = "⏳ 待补充竞品样本";
  } else if (isVetoed) {
    strategyBadge = "🚫 触发一票否决红线";
  } else if (input.targetSite === "UK_DE") {
    if (ukGood && deGood) {
      strategyBadge = "🚀 双站齐发（UK + DE 均通过风控）";
    } else if (deGood && !ukGood) {
      strategyBadge = "🇩🇪 建议单攻德国站 DE（避开 UK 红海/风控短板）";
    } else if (ukGood && !deGood) {
      strategyBadge = "🇬🇧 建议单攻英国站 UK（避开 DE 风险/短板）";
    } else if (ukEvaluation.isGradeCapped || deEvaluation.isGradeCapped) {
      strategyBadge = "⚠️ 双站均触发商业风控熔断";
    } else {
      strategyBadge = "🔍 双站综合得分偏低，暂缓立项";
    }
  } else if (input.targetSite === "UK") {
    strategyBadge = ukGood
      ? `🇬🇧 英国站推荐立项（${ukEvaluation.grade}级）`
      : ukEvaluation.isGradeCapped
      ? "⚠️ 英国站触发商业风控熔断（封顶 C 级）"
      : "🔍 英国站综合偏弱，建议优化";
  } else {
    strategyBadge = deGood
      ? `🇩🇪 德国站推荐立项（${deEvaluation.grade}级）`
      : deEvaluation.isGradeCapped
      ? "⚠️ 德国站触发商业风控熔断（封顶 C 级）"
      : "🔍 德国站综合偏弱，建议优化";
  }

  const meta = GRADE_META[grade];

  // 3. 自动生成五维综合诊断结论
  const diagnosisParts: string[] = [];

  if (isPendingCompetitors) {
    diagnosisParts.push(
      `【待补充竞品】当前需求周期与合规安全初筛 ${totalScore}/35 分，因尚未录入站内竞品样本，暂不判定最终 S/A/C 评级。请前往区块 B 采集竞品。`
    );
  } else if (isVetoed) {
    diagnosisParts.push(
      `【红线预警】触发 ${vetoReasons.length} 项一票否决条件（${vetoReasons.join(
        "；"
      )}），强制判定为淘汰（0 分）。`
    );
  } else if (isGradeCapped) {
    diagnosisParts.push(
      `【商业风控熔断】原始五维得分 ${rawScore} 分，但因命中硬性风控短板（${primaryEval.capReasons.join(
        "；"
      )}），评级已强制封顶为 C 级。`
    );
  }

  const trendLabel = TREND_LABELS[input.trendStatus] || TREND_LABELS.STEADY;
  diagnosisParts.push(
    `策略建议：${strategyBadge}。`
  );
  diagnosisParts.push(
    `需求与周期（${scoring5D.demandCycle.score}/20）：趋势「${trendLabel}」· ${scoring5D.demandCycle.details}。`
  );
  diagnosisParts.push(
    `竞争与冷启动（${scoring5D.competitionEntry.score}/25）：${scoring5D.competitionEntry.details}。`
  );
  diagnosisParts.push(
    `差异化护城河（${scoring5D.differentiationMoat.score}/15）：${scoring5D.differentiationMoat.details}。`
  );
  diagnosisParts.push(
    `真实利润与 ROI（${scoring5D.profitRoi.score}/25）：UK 净利 ${profit.uk.marginPct}% (ROI ${profit.uk.unitRoiPct}%) / DE 净利 ${profit.de.marginPct}% (ROI ${profit.de.unitRoiPct}%)。`
  );
  diagnosisParts.push(
    `物理与合规（${scoring5D.compliancePhysics.score}/15）：${scoring5D.compliancePhysics.details}。`
  );

  return {
    onsite,
    profit,
    seaFreight,
    isVetoed: effectiveVetoed,
    vetoReasons: effectiveVetoReasons,
    scores: {
      offsiteTotal,
      offsiteTrend,
      offsiteBuzz,
      onsiteTotal,
      onsiteMonopoly,
      onsiteNewListing,
      onsiteRating,
      financialTotal,
    },
    scoring4D,
    scoring5D,
    ukEvaluation,
    deEvaluation,
    quantDecision,
    sortPriorityKey: quantDecision.sortPriorityKey,
    strategyBadge:
      quantDecision.portfolioRecommendation.bestPlanKey !== "HOLD"
        ? quantDecision.portfolioRecommendation.label
        : strategyBadge,
    rawScore,
    isGradeCapped,
    capReasons,
    totalScore,
    grade,
    gradeLabel: isGradeCapped ? "C级 · 条件通行（需整改）" : meta.fullLabel,
    actionAdvice: isGradeCapped
      ? "先按条件门禁与逆向破局方案优化采购/尺寸/差异化后再立项"
      : meta.action,
    diagnosisText: diagnosisParts.join(" "),
  };
}
