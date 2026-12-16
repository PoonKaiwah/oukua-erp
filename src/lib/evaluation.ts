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
  computeUkDeSeaFreightScore,
  type SeaFreightScoring4DResult,
} from "./scoring-engine";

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

export interface OnSiteMetrics {
  sampleCount: number;
  totalMonthlySales: number;
  avgPrice: number;
  ukAvgPriceGbp: number | null;
  deAvgPriceEur: number | null;
  top3Brands: BrandShare[];
  top3MonopolyPct: number;
  monopolyWarning: boolean;
  avgReviewsCount: number;
  avgRating: number;
  ratingSweetSpot: boolean;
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
  totalUnitCostRmb: number;
  netProfitRmb: number;
  marginPct: number;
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
  fbaAnalysis: FbaSizeAnalysis;
  stressMatrix: ProductProfitStressSummary;
  airTestPlan: AirTestLaunchPlan;
  uk: SiteProfitResult;
  de: SiteProfitResult;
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

export function calculateOnSiteMetrics(
  competitors: CompetitorInput[],
  referenceDate = new Date()
): OnSiteMetrics {
  const sampleCount = competitors.length;
  if (sampleCount === 0) {
    return {
      sampleCount: 0,
      totalMonthlySales: 0,
      avgPrice: 0,
      ukAvgPriceGbp: null,
      deAvgPriceEur: null,
      top3Brands: [],
      top3MonopolyPct: 0,
      monopolyWarning: false,
      avgReviewsCount: 0,
      avgRating: 0,
      ratingSweetSpot: false,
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

  let ukPriceSum = 0;
  let ukPriceCount = 0;
  let dePriceSum = 0;
  let dePriceCount = 0;

  let ukFbaSum = 0;
  let ukFbaCount = 0;
  let deFbaSum = 0;
  let deFbaCount = 0;
  let allFbaSum = 0;
  let allFbaCount = 0;

  const brandMap = new Map<string, { displayName: string; sales: number }>();
  const hotNewListings: OnSiteMetrics["hotNewListings"] = [];
  let recent180dCount = 0;
  let cnSellerCount = 0;
  let knownOriginCount = 0;
  const featureCorpusParts: string[] = [];

  for (const c of competitors) {
    const sales = Number(c.monthlySales) || 0;
    const price = Number(c.price) || 0;
    const reviews = Number(c.reviewsCount) || 0;
    const rating = Number(c.rating) || 0;
    const fba = Number(c.fbaFee) || 0;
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
    if (rating > 0) {
      totalRating += rating;
      ratingCount += 1;
    }

    if (normalizedSite === "UK") {
      if (price > 0) {
        ukPriceSum += price;
        ukPriceCount += 1;
      }
      if (fba > 0) {
        ukFbaSum += fba;
        ukFbaCount += 1;
      }
    } else {
      if (price > 0) {
        dePriceSum += price;
        dePriceCount += 1;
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

    const rawBrand = (c.brand || "").trim() || "未知品牌";
    const brandKey = rawBrand.toLowerCase();
    const existing = brandMap.get(brandKey);
    if (existing) {
      existing.sales += sales;
    } else {
      brandMap.set(brandKey, { displayName: rawBrand, sales });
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

  const sortedBrands = Array.from(brandMap.values()).sort((a, b) => b.sales - a.sales);
  const top3Brands: BrandShare[] = sortedBrands.slice(0, 3).map((b) => ({
    brand: b.displayName,
    monthlySales: b.sales,
    sharePct: totalMonthlySales > 0 ? round1((b.sales / totalMonthlySales) * 100) : 0,
  }));

  const top3SalesSum = sortedBrands.slice(0, 3).reduce((acc, b) => acc + b.sales, 0);
  const top3MonopolyPct =
    totalMonthlySales > 0 ? round1((top3SalesSum / totalMonthlySales) * 100) : 0;

  const avgRating = ratingCount > 0 ? round2(totalRating / ratingCount) : 0;
  const ratingSweetSpot = avgRating >= 3.8 && avgRating <= 4.4;

  return {
    sampleCount,
    totalMonthlySales,
    avgPrice: round2(totalPrice / sampleCount),
    ukAvgPriceGbp: ukPriceCount > 0 ? round2(ukPriceSum / ukPriceCount) : null,
    deAvgPriceEur: dePriceCount > 0 ? round2(dePriceSum / dePriceCount) : null,
    top3Brands,
    top3MonopolyPct,
    monopolyWarning: top3MonopolyPct > 60,
    avgReviewsCount: Math.round(totalReviews / sampleCount),
    avgRating,
    ratingSweetSpot,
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

  const buildSiteResult = (
    site: "UK" | "DE",
    currency: "GBP" | "EUR",
    vatRate: number,
    targetPrice: number,
    exchangeRate: number,
    effectiveFbaFee: number
  ): SiteProfitResult => {
    const matrix = site === "DE" ? stressMatrix.de : stressMatrix.uk;
    const baseRow =
      matrix.scenarios.find((s) => s.scenario === "BASELINE") ??
      matrix.scenarios[0];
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
      totalUnitCostRmb: round2(totalUnitCostRmb),
      netProfitRmb: round2(netProfitRmb),
      marginPct: round1(marginPct),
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
    effectiveUkFba
  );

  const de = buildSiteResult(
    "DE",
    "EUR",
    DE_VAT_RATE,
    input.deTargetPriceEur,
    deFx,
    effectiveDeFba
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
    fbaAnalysis,
    stressMatrix,
    airTestPlan,
    uk,
    de,
    effectiveMarginPct,
    effectiveNetProfitRmb,
    marginWarning: effectiveMarginPct < 15,
  };
}

export function evaluateResearch(
  input: ResearchFormInput,
  referenceDate = new Date()
): EvaluationResult {
  const onsite = calculateOnSiteMetrics(input.competitors, referenceDate);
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

  // 2. 新版 100 分制「英德海运风控综合算分」（25 / 25 / 30 / 20）
  const activeRevs = [
    ukActive && profit.uk.grossRevenueRmb > 0 ? profit.uk.grossRevenueRmb : null,
    deActive && profit.de.grossRevenueRmb > 0 ? profit.de.grossRevenueRmb : null,
  ].filter((x): x is number => x !== null);
  const effectiveRevenueRmb =
    activeRevs.length > 0
      ? activeRevs.reduce((a, b) => a + b, 0) / activeRevs.length
      : 0;
  const activeAcosList = [
    ukActive && profit.uk.targetPrice > 0 ? profit.uk.maxBreakEvenAcosPct : null,
    deActive && profit.de.targetPrice > 0 ? profit.de.maxBreakEvenAcosPct : null,
  ].filter((x): x is number => x !== null);
  const effectiveMaxAcosPct =
    activeAcosList.length > 0
      ? activeAcosList.reduce((a, b) => a + b, 0) / activeAcosList.length
      : 0;

  const improvablePainPointCount = (input.competitors || []).filter(
    (c) => Number(c.monthlySales) >= 200 && Number(c.rating) >= 3.8 && Number(c.rating) <= 4.3
  ).length;

  const resolvedFiveYearClass =
    input.trendFiveYearClass || input.trendData?.analysis?.fiveYearClass || "";

  const scoring4D = computeUkDeSeaFreightScore({
    name: input.name || "",
    ukKeyword: input.ukKeyword || "",
    deKeyword: input.deKeyword || "",
    targetSite: input.targetSite,
    trendStatus: input.trendStatus,
    fiveYearClass: resolvedFiveYearClass,
    daysToPeak: input.daysToPeak ?? null,
    offsiteSourcesCount: (input.offsiteSources ?? []).length,
    usValidated: Boolean(input.usValidated),
    complianceVacuumFlag: Boolean(input.complianceVacuumFlag),
    seaFreightHasOverdue: seaFreight.hasOverdue,
    sampleCount: onsite.sampleCount,
    top3MonopolyPct: onsite.top3MonopolyPct,
    recent180dCount: onsite.recent180dCount,
    hasHotNewListing: onsite.hasHotNewListing,
    avgRating: onsite.avgRating,
    improvablePainPointCount,
    effectiveMarginPct: profit.effectiveMarginPct,
    maxBreakEvenAcosPct: effectiveMaxAcosPct,
    firstLegShippingRmb: profit.firstLegShippingRmb,
    effectiveRevenueRmb,
    isVolumetricApplied: profit.isVolumetricApplied,
    attrHasBattery: Boolean(input.attrHasBattery),
    attrFoodOrChild: Boolean(input.attrFoodOrChild),
    attrHasBrandOrDesign: Boolean(input.attrHasBrandOrDesign),
  });

  // Backwards-compatible score fields mapped directly from 4D engine
  const offsiteTotal = scoring4D.cycleSeaWindow.score;
  const offsiteTrend = Math.max(0, offsiteTotal - ((input.offsiteSources?.length ?? 0) > 0 ? 2 : 0));
  const offsiteBuzz = offsiteTotal - offsiteTrend;
  const onsiteTotal = scoring4D.supplyInnovation.score;
  const onsiteMonopoly =
    onsite.sampleCount === 0
      ? 0
      : onsite.top3MonopolyPct < 40
      ? 9
      : onsite.top3MonopolyPct <= 60
      ? 5
      : 1;
  const onsiteNewListing =
    onsite.sampleCount === 0 ? 0 : onsite.hasHotNewListing ? 6 : onsite.recent180dCount > 0 ? 3 : 1;
  const onsiteRating = Math.max(0, onsiteTotal - onsiteMonopoly - onsiteNewListing);
  const financialTotal = scoring4D.profitVolumetric.score;

  const rawScore = scoring4D.rawTotal;
  const isPendingCompetitors = onsite.sampleCount === 0;
  const totalScore = isPendingCompetitors
    ? scoring4D.cycleSeaWindow.score + scoring4D.complianceSafety.score
    : isVetoed
    ? 0
    : rawScore;

  let grade: EvaluationGrade = "VETO";
  if (isPendingCompetitors) {
    grade = "PENDING_COMPETITORS";
  } else if (isVetoed) {
    grade = "VETO";
  } else if (totalScore >= 80) {
    grade = "S";
  } else if (totalScore >= 60) {
    grade = "A";
  } else {
    grade = "C";
  }

  const meta = GRADE_META[grade];

  // 3. 自动生成综合诊断结论
  const diagnosisParts: string[] = [];

  if (isPendingCompetitors) {
    diagnosisParts.push(
      `【待补充竞品】当前周期与合规初筛得分 ${totalScore}/45 分，因尚未录入站内竞品样本，暂不判定最终 S/A/C 评级。请先前往区块 B 采集或导入竞品后查看完整 100 分海运风控评级。`
    );
  } else if (isVetoed) {
    diagnosisParts.push(
      `【红线预警】该项目触发 ${vetoReasons.length} 项一票否决条件（${vetoReasons.join("；")}），系统强制判定为“淘汰 - Veto”（0 分），建议先解决红线问题再行推进。`
    );
  }

  // 维度 1：周期与海运窗口
  const trendLabel = TREND_LABELS[input.trendStatus] || TREND_LABELS.STEADY;
  diagnosisParts.push(
    `周期与海运窗口（${scoring4D.cycleSeaWindow.score}/25 分）：趋势「${trendLabel}」· ${scoring4D.cycleSeaWindow.details}。`
  );

  // 维度 2：供给与微创新
  if (onsite.sampleCount === 0) {
    diagnosisParts.push(
      `供给壁垒与微创新（${scoring4D.supplyInnovation.score}/25 分）：尚未录入竞品样本，请先通过插件或大盘导入补齐竞品。`
    );
  } else {
    diagnosisParts.push(
      `供给壁垒与微创新（${scoring4D.supplyInnovation.score}/25 分）：基于 ${onsite.sampleCount} 条样本，${scoring4D.supplyInnovation.details}。`
    );
  }

  // 维度 3：泡重与抗压利润
  diagnosisParts.push(
    `泡重与抗压利润（${scoring4D.profitVolumetric.score}/30 分）：UK 毛利 ${profit.uk.marginPct}% / DE 毛利 ${profit.de.marginPct}%，海运头程占比 ${scoring4D.seaFreightRatioPct}%${
      scoring4D.seaFreightRatioWarning ? "（⚠️ 超 15% 红线需优化包装体积）" : ""
    }。`
  );

  // 维度 4：物理结构与合规安全
  diagnosisParts.push(
    `物理与合规安全（${scoring4D.complianceSafety.score}/20 分）：${scoring4D.complianceSafety.details}。`
  );

  // 下一步打样与立项建议
  const hasPainPoints = String(input.painPoints || "").trim().length > 0;
  if (grade === "S") {
    diagnosisParts.push(
      `下一步建议：综合得分 ${totalScore} 分达 S 级，建议立即点击「确认立项」生成本地 SKU，同步安排 2–3 家 1688 优质工厂寄样核验包装尺寸与重量${
        hasPainPoints ? "，并重点围绕已提炼的差评痛点完成微创新打样" : ""
      }。`
    );
  } else if (grade === "A") {
    diagnosisParts.push(
      `下一步建议：综合得分 ${totalScore} 分达 A 级，具备切入价值但需控制试销风险；建议优先围绕差评痛点完成结构/配件微创新，小批量试产并做英德双语包装与合规文件准备后再立项放量。`
    );
  } else if (grade === "C") {
    diagnosisParts.push(
      `下一步建议：综合得分 ${totalScore} 分偏低，建议暂缓立项，优先评估能否通过更换供应链压低 1688 拿货价、优化包材减重或切换更细分长尾词提升毛利与突围概率。`
    );
  }

  return {
    onsite,
    profit,
    seaFreight,
    isVetoed,
    vetoReasons,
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
    totalScore,
    grade,
    gradeLabel: meta.fullLabel,
    actionAdvice: meta.action,
    diagnosisText: diagnosisParts.join(" "),
  };
}
