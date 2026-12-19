import { getAmazonSizeTier, type SizeTierThresholdAlert } from "./fba-size-tier";
import {
  calculateSeaFreightGate,
  type SeaFreightGateResult,
} from "./erp-rules-engine";
import {
  cleanCompetitorSamples,
  type CleanableCompetitor,
  type CompetitorCleanResult,
  type CompetitorSnapshotLike,
  type MarketplaceSite,
  type MetricDataSourceTag,
} from "./competitor-cleaner";
import {
  analyzeNichePockets,
  type NichePocketAnalysisResult,
} from "./niche-pocket-analyzer";
import type { FiveYearCycleClass, TrendDataset } from "./trends";

export type StrategyTrack = "SEA_LONG_TERM" | "AIR_FAST_TRACK";
export type QuantVerdict = "GO" | "CONDITIONAL" | "REJECT" | "PENDING";
export type GateStatus = "PASS" | "WARN" | "FAIL" | "EXEMPT";

export interface CalibrationPrior {
  id?: string;
  categoryTag: string;
  site: MarketplaceSite;
  actualAvgPrice: number;
  actualReturnRatePct: number;
  actualAvgCpc: number;
  actualFreightPerKg: number;
  notes?: string | null;
  isActive: boolean;
}

export interface QuantResearchInput {
  id?: string;
  name: string;
  targetSite: "UK" | "DE" | "UK_DE";
  ukKeyword?: string;
  deKeyword?: string;
  trendStatus?: string;
  daysToPeak?: number | null;
  offsiteSources?: string[];
  offsiteMaxPriceGbp?: number | null;
  offsiteMaxPriceEur?: number | null;
  trendData?: TrendDataset | null;
  trendFiveYearClass?: FiveYearCycleClass | string;
  ukReturnRatePct?: number;
  deReturnRatePct?: number;
  painPoints?: string;
  vocRawReviewsText?: string;
  aiBundleAnalysis?: {
    bundleSchemes?: Array<{
      schemeTitle?: string;
      addedCostRmb?: number;
      estimatedUkPriceUpliftGbp?: number;
      estimatedDePriceUpliftEur?: number;
    }>;
  } | null;
  competitors: CleanableCompetitor[];

  // Supply chain & dual-track parameters
  strategyTrack?: StrategyTrack;
  purchasePriceRmb: number;
  packagingCostRmb: number;
  qcLaborCostRmb?: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightG: number;
  shippingRateRmbPerKg: number;
  airFreightRateRmbPerKg?: number;
  airFreightPricePerKg?: number;
  eventWindowDays?: number;
  packingSecondsPerUnit?: number;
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

  // Compliance & physical flags
  attrHasBattery?: boolean;
  attrFoodOrChild?: boolean;
  attrHasBrandOrDesign?: boolean;
  patentChecked: boolean;
  ukcaChecked: boolean;
  ceEprChecked: boolean;
}

export interface CpcSurvivalRow {
  cvrPct: number; // 6 | 8 | 10
  maxBreakEvenCpcLocal: number;
  referenceCpcLocal: number;
  theoreticalAcosFloorPct: number;
  isSurvivable: boolean;
  dataSource: MetricDataSourceTag;
}

export interface PackingEfficiencyResult {
  packingSecondsPerUnit: number;
  firstBatchUnits: number;
  firstBatchPackingHours: number;
  profitPerPackingHourRmb: number;
  warning: boolean; // < ¥80/h
  summary: string;
  dataSource: MetricDataSourceTag;
}

export interface DifferentiationFeasibilityResult {
  level: "HIGH" | "MEDIUM" | "LOW" | "NONE";
  solvablePainPoints: string[];
  hardwareRiskPainPoints: string[];
  hasBundlePlan: boolean;
  summary: string;
  dataSource: MetricDataSourceTag;
}

export interface TrendDecayCheckResult {
  fiveYearClass: string;
  fadDecayRisk: boolean;
  peakDropPct: number | null;
  exemptByAirTrack: boolean;
  seaFreightGate: SeaFreightGateResult;
  summary: string;
  dataSource: MetricDataSourceTag;
}

export interface MonteCarloResult {
  iterations: number;
  seedHash: number;
  profitProbabilityPct: number;
  p50MarginPct: number;
  p10TailMarginPct: number;
  var95MaxLossRmb: number;
  regimes: Array<{
    key: "NORMAL" | "PRICE_WAR" | "RETURN_AVALANCHE" | "LOGISTICS_DELAY";
    label: string;
    weightPct: number;
    avgMarginPct: number;
  }>;
  dataSource: MetricDataSourceTag;
}

export interface MonthlyCashflowPoint {
  month: number; // 1..12
  salesUnits: number;
  revenueRmb: number;
  outflowRmb: number;
  netCashflowRmb: number;
  cumulativeCashflowRmb: number;
  endingInventoryUnits: number;
  agedStorageFeeRmb: number;
  milestoneNote: string;
}

export interface CashflowSimulationResult {
  strategyTrack: StrategyTrack;
  horizonMonths: number; // 12 for SEA, 2 for AIR
  firstBatchUnits: number;
  recommendedSafeBatchUnits: number;
  launchLeadDays: number;
  goldenSellingDays: number | null;
  monthlyCashflow: MonthlyCashflowPoint[];
  peakCashTroughRmb: number;
  cashBreakevenMonth: number | null;
  totalPeriodNetProfitRmb: number;
  singleCycleRoiPct: number;
  annualizedRoicPct: number;
  hasRestockDeathValley: boolean;
  agedInventoryWarning: boolean;
  dataSource: MetricDataSourceTag;
}

export interface QuantGateCheck {
  code: string;
  title: string;
  status: GateStatus;
  impact: "REJECT" | "CONDITIONAL" | "PENDING" | "INFO";
  actualValue: string;
  threshold: string;
  reason: string;
  dataSource: MetricDataSourceTag;
}

export interface ActionableFixItem {
  code:
    | "PURCHASE_PRICE_TARGET"
    | "FBA_PACKAGING_TRIM"
    | "VOC_RETURN_REDUCTION"
    | "BUNDLE_POCKET_UPGRADE";
  title: string;
  achievable: boolean;
  targetValueText: string;
  impactText: string;
  detail: string;
  estimated12mGainRmb: number;
  dataSource: MetricDataSourceTag;
}

export interface MarketplaceQuantAnalysis {
  site: MarketplaceSite;
  currency: "GBP" | "EUR";
  currencySymbol: "£" | "€";
  strategyTrack: StrategyTrack;
  verdict: QuantVerdict;
  verdictLabel: string;

  // Pricing & Cost Anchors with explicit Data Source Tags
  targetPrice: number;
  anchorPrice: number | null;
  anchorPriceDetail: string;
  anchorPriceSource: MetricDataSourceTag;
  anchorPriceOutlierWarning: string | null;
  effectiveFbaFee: number;
  fbaFeeSource: MetricDataSourceTag;
  fbaSizeTierLabel: string;
  fbaThresholdAlerts: SizeTierThresholdAlert[];
  freightRatePerKg: number;
  freightRateSource: MetricDataSourceTag;
  freightBillableWeightG: number;
  unitHeadFreightRmb: number;
  headFreightShareOfPricePct: number;
  returnRatePct: number;
  returnRateSource: MetricDataSourceTag;
  certAmortizationRmb: number;
  unitBaseLandedCostRmb: number;
  unitStressedLandedCostRmb: number;

  // Unit Profitability
  baseNetProfitRmb: number;
  baseMarginPct: number;
  stressedNetProfitRmb: number;
  stressedMarginPct: number;
  conservativeNetProfitRmb: number;
  conservativeMarginPct: number;
  marginAtAnchorPct: number | null;
  netProfitAtAnchorRmb: number | null;
  unitRoiPct: number;
  breakEvenPrice: number;
  maxBreakEvenAcosPct: number;

  // Cleaning, Pocket, Trend, VOC, PPC & Labor
  cleanResult: CompetitorCleanResult;
  pocketResult: NichePocketAnalysisResult;
  trendCheck: TrendDecayCheckResult;
  differentiation: DifferentiationFeasibilityResult;
  cpcSurvivalMatrix: CpcSurvivalRow[];
  packingEfficiency: PackingEfficiencyResult;

  // Risk & Cashflow Simulations
  monteCarlo: MonteCarloResult;
  cashflow: CashflowSimulationResult;

  // Hard Gate Checks & Reverse Fix Solver
  gateChecks: QuantGateCheck[];
  failedHardGates: QuantGateCheck[];
  conditionalGates: QuantGateCheck[];
  pendingGates: QuantGateCheck[];
  actionableFixes: ActionableFixItem[];

  calibrationApplied: boolean;
  calibrationNote: string | null;
}

export interface PortfolioPlanOption {
  planKey: "UK_ONLY" | "DE_ONLY" | "UK_DE_SYNERGY";
  label: string;
  qualified: boolean;
  peakCashTroughRmb: number;
  annualNetProfitRmb: number;
  annualizedRoicPct: number;
  synergySavingsRmb: number;
  rationale: string;
}

export interface DualMarketplaceQuantDecision {
  strategyTrack: StrategyTrack;
  overallVerdict: QuantVerdict;
  overallVerdictLabel: string;
  sortPriorityKey: number;
  uk: MarketplaceQuantAnalysis;
  de: MarketplaceQuantAnalysis;
  primarySite: MarketplaceSite;
  portfolioPlans: PortfolioPlanOption[];
  portfolioRecommendation: {
    bestPlanKey: "UK_ONLY" | "DE_ONLY" | "UK_DE_SYNERGY" | "HOLD";
    label: string;
    peakCashTroughRmb: number;
    annualizedRoicPct: number;
    rationale: string;
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Deterministic string -> uint32 hash (FNV-1a) */
function hashSeedString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic Mulberry32 PRNG */
function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface UnitEconResult {
  preAdProfitLocal: number;
  netProfitLocal: number;
  netProfitRmb: number;
  marginPct: number;
  preAdMarginPct: number;
  breakEvenPrice: number;
}

function computeUnitEconomics(params: {
  priceLocal: number;
  vatRate: number;
  commRate: number;
  fbaFeeLocal: number;
  returnRate: number;
  unsellableWriteoffRatio: number;
  adRate: number;
  landedCostRmb: number;
  fx: number;
  extraLocalFee?: number;
}): UnitEconResult {
  const {
    priceLocal,
    vatRate,
    commRate,
    fbaFeeLocal,
    returnRate,
    unsellableWriteoffRatio,
    adRate,
    landedCostRmb,
    fx,
    extraLocalFee = 0,
  } = params;

  const safeFx = fx > 0 ? fx : 8.5;
  const landedSite = landedCostRmb / safeFx;
  const safePrice = Math.max(0, priceLocal);

  // Break-even denominator: 1/(1+VAT) - comm - ad - returnRate*comm*0.2
  const denom = 1 / (1 + vatRate) - commRate - adRate - returnRate * commRate * 0.2;
  const fixedLocal =
    fbaFeeLocal +
    landedSite +
    extraLocalFee +
    returnRate * (fbaFeeLocal + landedSite * unsellableWriteoffRatio);
  const breakEvenPrice = denom > 0.02 ? round2(fixedLocal / denom) : 0;

  if (safePrice <= 0) {
    return {
      preAdProfitLocal: 0,
      netProfitLocal: 0,
      netProfitRmb: 0,
      marginPct: 0,
      preAdMarginPct: 0,
      breakEvenPrice,
    };
  }

  const netSalesExVat = safePrice / (1 + vatRate);
  const commission = safePrice * commRate;
  const returnLoss =
    returnRate *
    (fbaFeeLocal +
      landedSite * unsellableWriteoffRatio +
      safePrice * commRate * 0.2);
  const preAdProfitLocal =
    netSalesExVat - commission - fbaFeeLocal - returnLoss - landedSite - extraLocalFee;
  const adCost = safePrice * adRate;
  const netProfitLocal = preAdProfitLocal - adCost;

  return {
    preAdProfitLocal: round2(preAdProfitLocal),
    netProfitLocal: round2(netProfitLocal),
    netProfitRmb: round2(netProfitLocal * safeFx),
    marginPct: round1((netProfitLocal / safePrice) * 100),
    preAdMarginPct: round1((preAdProfitLocal / safePrice) * 100),
    breakEvenPrice,
  };
}

function analyzeDifferentiationFeasibility(
  research: QuantResearchInput
): DifferentiationFeasibilityResult {
  const combinedText = `${research.painPoints || ""}\n${
    research.vocRawReviewsText || ""
  }`.trim();
  const hasBundlePlan = Boolean(
    research.aiBundleAnalysis?.bundleSchemes &&
      research.aiBundleAnalysis.bundleSchemes.length > 0
  );

  if (!combinedText && !hasBundlePlan) {
    return {
      level: "NONE",
      solvablePainPoints: [],
      hardwareRiskPainPoints: [],
      hasBundlePlan: false,
      summary: "尚未录入竞品 1–3 星差评 VOC 或 Bundle 微创新方案，存在公模同质化风险。",
      dataSource: "VERIFIED",
    };
  }

  const solvableRules: Array<{ label: string; regex: RegExp }> = [
    {
      label: "运输破损/压变形（可通过加固飞机盒/气泡柱解决）",
      regex: /(破损|压扁|碎|裂|变形|包装差|damaged|broken in transit|crushed|verpackung|beschädigt|kaputt)/i,
    },
    {
      label: "缺小配件/螺丝/挂钩/收纳袋（国内手工打包加配即可解决）",
      regex: /(缺件|配件|螺丝|卡扣|收纳袋|刷子|替换|missing|screw|hook|pouch|bag|brush|spare|fehlt|schraube|beutel)/i,
    },
    {
      label: "说明书难懂/无德语（印制英德双语图文彩页即可解决）",
      regex: /(说明书|看不懂|德语|安装难|manual|instructions|german|anleitung|deutsch|hard to install)/i,
    },
    {
      label: "粘性不足/胶条脱落/尺寸微差（升级 3M 背胶或加配备用贴解决）",
      regex: /(脱落|粘不住|背胶|胶带|滑|松|adhesive|sticky|falls off|peel|klebt nicht|hält nicht|rutscht)/i,
    },
  ];

  const hardwareRules: Array<{ label: string; regex: RegExp }> = [
    {
      label: "电池衰减/充电故障/发热（涉及核心电芯与安规硬伤）",
      regex: /(电池|充不进|发热|爆炸|短路|battery|charging|overheat|akku|lädt nicht|heiß)/i,
    },
    {
      label: "电机烧毁/主板死机/电路故障（需模具级/电路级研发改动）",
      regex: /(电机|主板|死机|异响|漏电|motor|circuit|pcb|stopped working|defekt|motor)/i,
    },
    {
      label: "结构承重断裂/核心阀芯漏水（开模材料级硬伤，非贴标打包可解）",
      regex: /(承重断裂|核心漏水|结构断裂|valve leak|snapped in half|melted|gebrochen|undicht)/i,
    },
  ];

  const solvablePainPoints = solvableRules
    .filter((r) => r.regex.test(combinedText))
    .map((r) => r.label);
  const hardwareRiskPainPoints = hardwareRules
    .filter((r) => r.regex.test(combinedText))
    .map((r) => r.label);

  if (solvablePainPoints.length === 0 && combinedText.length >= 15) {
    solvablePainPoints.push("已记录人工 VOC 差评痛点（建议明确可由包材/小配件解决的切入点）");
  }

  let level: DifferentiationFeasibilityResult["level"] = "MEDIUM";
  if (hardwareRiskPainPoints.length > 0 && solvablePainPoints.length === 0) {
    level = "LOW";
  } else if (hasBundlePlan && solvablePainPoints.length > 0 && hardwareRiskPainPoints.length === 0) {
    level = "HIGH";
  } else if (hasBundlePlan || solvablePainPoints.length > 0) {
    level = hardwareRiskPainPoints.length > 0 ? "MEDIUM" : "HIGH";
  }

  const summary =
    level === "HIGH"
      ? `可落地性高：已识别 ${solvablePainPoints.length} 类国内手工打包/配件/说明书可低成本解决的痛点${
          hasBundlePlan ? "，且已配置防比价 Bundle 方案" : ""
        }。`
      : level === "MEDIUM"
      ? `可落地性中等：同时存在可低成本打包解决的痛点与 ${hardwareRiskPainPoints.length} 类硬件/结构风险，打样需重点质检。`
      : `可落地性偏低：差评集中于硬件/电芯/核心结构硬伤，单纯国内自打包难以根本解决。`;

  return {
    level,
    solvablePainPoints,
    hardwareRiskPainPoints,
    hasBundlePlan,
    summary,
    dataSource: hasBundlePlan ? "AI_INFERENCE" : "VERIFIED",
  };
}

function analyzeTrendDecay(
  site: MarketplaceSite,
  research: QuantResearchInput,
  strategyTrack: StrategyTrack,
  referenceDate: Date
): TrendDecayCheckResult {
  const seaFreightGate = calculateSeaFreightGate({
    marketplace: site,
    peakSeasonStartDate: research.peakSeasonStartDate,
    supplierLeadTimeDays: research.supplierLeadTimeDays ?? 7,
    now: referenceDate,
  });

  const fiveYearClass =
    String(
      research.trendFiveYearClass ||
        research.trendData?.analysis?.fiveYearClass ||
        ""
    ).trim() || "UNKNOWN";

  // Detect single-spike crash > 60% from 5-year trend timeline if available
  let peakDropPct: number | null = null;
  let timelineCrash = false;
  const points = research.trendData?.points || [];
  if (points.length >= 12) {
    const vals = points.map((p) => {
      if (site === "DE" && typeof p.de === "number") return p.de;
      if (site === "UK" && typeof p.uk === "number") return p.uk;
      return p.value;
    });
    const maxVal = Math.max(...vals);
    const tailSlice = vals.slice(-6);
    const recentAvg =
      tailSlice.reduce((sum, v) => sum + v, 0) / Math.max(1, tailSlice.length);
    if (maxVal > 0) {
      peakDropPct = round1(((maxVal - recentAvg) / maxVal) * 100);
      // Count distinct high-peak segments (>= 65% of max) to separate repeatable seasonal from single-spike fad
      let peakClusters = 0;
      let inPeak = false;
      for (const v of vals) {
        if (v >= maxVal * 0.65) {
          if (!inPeak) {
            peakClusters += 1;
            inPeak = true;
          }
        } else if (v < maxVal * 0.4) {
          inPeak = false;
        }
      }
      if (peakClusters <= 1 && peakDropPct > 60) {
        timelineCrash = true;
      }
    }
  }

  const rawFadRisk =
    fiveYearClass === "SHORT_TERM_FAD" ||
    research.trendStatus === "DECLINING" ||
    timelineCrash;
  const exemptByAirTrack = strategyTrack === "AIR_FAST_TRACK";
  const fadDecayRisk = exemptByAirTrack ? false : rawFadRisk;

  let summary = "";
  if (exemptByAirTrack) {
    summary = `空运快反轨道豁免 5 年长趋势衰减锁，聚焦 ${
      research.eventWindowDays ?? 45
    } 天事件红利窗口。`;
  } else if (fadDecayRisk) {
    summary = `检测到短命网红单峰衰减风险（${
      peakDropPct !== null ? `较峰值回落 ${peakDropPct}%` : fiveYearClass
    }），海运长周期极易到货即滞销。`;
  } else if (seaFreightGate.status === "OVERDUE_SEA_FREIGHT") {
    summary = `海运倒推排期已超期（${seaFreightGate.guidance}），需改空运重算或放弃。`;
  } else {
    summary =
      fiveYearClass === "EVERGREEN_RESILIENT"
        ? "5 年趋势平稳抗周期，适配海运长线补货。"
        : fiveYearClass === "CONFIRMED_SEASONAL"
        ? `多年同月规律旺季，海运排期状态：${seaFreightGate.guidance}`
        : `常规趋势校验通过（${seaFreightGate.guidance}）。`;
  }

  return {
    fiveYearClass,
    fadDecayRisk,
    peakDropPct,
    exemptByAirTrack,
    seaFreightGate,
    summary,
    dataSource: points.length > 0 ? "VERIFIED" : "CALCULATED",
  };
}

function runRegimeSwitchingMonteCarlo(params: {
  seedStr: string;
  site: MarketplaceSite;
  strategyTrack: StrategyTrack;
  targetPrice: number;
  vatRate: number;
  commRate: number;
  fbaFee: number;
  baseReturnRate: number;
  baseAdRate: number;
  unitStressedLandedCostRmb: number;
  fx: number;
  firstBatchUnits: number;
}): MonteCarloResult {
  const iterations = 1000;
  const seedHash = hashSeedString(params.seedStr);
  const rand = createMulberry32(seedHash);
  const isDe = params.site === "DE";

  const margins: number[] = [];
  const batchPnlsRmb: number[] = [];
  let profitableCount = 0;

  const regimeAcc = {
    NORMAL: { sumMargin: 0, count: 0 },
    PRICE_WAR: { sumMargin: 0, count: 0 },
    RETURN_AVALANCHE: { sumMargin: 0, count: 0 },
    LOGISTICS_DELAY: { sumMargin: 0, count: 0 },
  };

  for (let i = 0; i < iterations; i += 1) {
    const u = rand();
    let regimeKey: keyof typeof regimeAcc = "NORMAL";
    let simPrice = params.targetPrice;
    let simAdRate = params.baseAdRate;
    let simReturnRate = params.baseReturnRate;
    let unsellableRatio = 0.35;
    let extraLocalFee = 0;
    let volumeMultiplier = 1.0;

    if (u < 0.55) {
      // 1. Normal Stable (55%)
      regimeKey = "NORMAL";
      simPrice = params.targetPrice * (0.97 + rand() * 0.06);
      simAdRate = Math.max(0.03, params.baseAdRate * (0.9 + rand() * 0.22));
      simReturnRate = Math.max(
        0.01,
        params.baseReturnRate * (0.85 + rand() * 0.3)
      );
    } else if (u < 0.75) {
      // 2. Price War Outbreak (20%): price -12%..-18%, CPC +25%, CVR -15% -> ACOS ~1.47x
      regimeKey = "PRICE_WAR";
      const priceDrop = 0.12 + rand() * 0.06;
      simPrice = params.targetPrice * (1 - priceDrop);
      const acosMultiplier = (1.25 / 0.85) * (0.95 + rand() * 0.1);
      simAdRate = Math.min(0.55, Math.max(params.baseAdRate * acosMultiplier, 0.18));
      simReturnRate = params.baseReturnRate * (1.0 + rand() * 0.15);
    } else if (u < 0.9) {
      // 3. Return / Bad-Review Avalanche (15%): DE 18-25% / UK 10-16%, 2x unsellable write-off + 180d long-term storage
      regimeKey = "RETURN_AVALANCHE";
      simPrice = params.targetPrice * (0.94 + rand() * 0.06);
      simReturnRate = isDe
        ? 0.18 + rand() * 0.07
        : 0.1 + rand() * 0.06;
      unsellableRatio = 0.7; // Doubled unsellable disposal loss
      extraLocalFee = isDe ? 0.42 : 0.35; // 180-day aged inventory storage fee per unit
      simAdRate = Math.min(0.45, params.baseAdRate * 1.15);
    } else {
      // 4. Logistics Delay / Window Expiry (10%)
      regimeKey = "LOGISTICS_DELAY";
      if (params.strategyTrack === "AIR_FAST_TRACK") {
        // Event window ends 30% early -> 35% of batch cleared at 25%-35% discount
        const clearDiscount = 0.25 + rand() * 0.1;
        simPrice = params.targetPrice * (0.65 + 0.35 * (1 - clearDiscount));
        simAdRate = Math.min(0.45, params.baseAdRate * 1.2);
      } else {
        // Sea freight 21d delay -> stockout + 2nd cold-start ad boost (+8% TACoS)
        simPrice = params.targetPrice * (0.95 + rand() * 0.05);
        simAdRate = Math.min(0.5, params.baseAdRate + 0.08);
        volumeMultiplier = 0.78;
      }
    }

    const econ = computeUnitEconomics({
      priceLocal: simPrice,
      vatRate: params.vatRate,
      commRate: params.commRate,
      fbaFeeLocal: params.fbaFee,
      returnRate: simReturnRate,
      unsellableWriteoffRatio: unsellableRatio,
      adRate: simAdRate,
      landedCostRmb: params.unitStressedLandedCostRmb,
      fx: params.fx,
      extraLocalFee,
    });

    margins.push(econ.marginPct);
    const batchPnl = econ.netProfitRmb * params.firstBatchUnits * volumeMultiplier;
    batchPnlsRmb.push(batchPnl);
    if (econ.netProfitRmb > 0) profitableCount += 1;

    regimeAcc[regimeKey].sumMargin += econ.marginPct;
    regimeAcc[regimeKey].count += 1;
  }

  margins.sort((a, b) => a - b);
  batchPnlsRmb.sort((a, b) => a - b);

  const pickPct = (arr: number[], p: number) =>
    arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * p)))] ?? 0;

  const p50MarginPct = round1(pickPct(margins, 0.5));
  const p10TailMarginPct = round1(pickPct(margins, 0.1));
  const p05PnlRmb = pickPct(batchPnlsRmb, 0.05);
  const var95MaxLossRmb = p05PnlRmb < 0 ? Math.round(Math.abs(p05PnlRmb)) : 0;

  return {
    iterations,
    seedHash,
    profitProbabilityPct: round1((profitableCount / iterations) * 100),
    p50MarginPct,
    p10TailMarginPct,
    var95MaxLossRmb,
    regimes: [
      {
        key: "NORMAL",
        label: "常态平稳",
        weightPct: 55,
        avgMarginPct:
          regimeAcc.NORMAL.count > 0
            ? round1(regimeAcc.NORMAL.sumMargin / regimeAcc.NORMAL.count)
            : 0,
      },
      {
        key: "PRICE_WAR",
        label: "价格战爆发",
        weightPct: 20,
        avgMarginPct:
          regimeAcc.PRICE_WAR.count > 0
            ? round1(regimeAcc.PRICE_WAR.sumMargin / regimeAcc.PRICE_WAR.count)
            : 0,
      },
      {
        key: "RETURN_AVALANCHE",
        label: "退货/差评雪崩",
        weightPct: 15,
        avgMarginPct:
          regimeAcc.RETURN_AVALANCHE.count > 0
            ? round1(
                regimeAcc.RETURN_AVALANCHE.sumMargin /
                  regimeAcc.RETURN_AVALANCHE.count
              )
            : 0,
      },
      {
        key: "LOGISTICS_DELAY",
        label:
          params.strategyTrack === "AIR_FAST_TRACK"
            ? "窗口提前失效清仓"
            : "海运延误二次冷启动",
        weightPct: 10,
        avgMarginPct:
          regimeAcc.LOGISTICS_DELAY.count > 0
            ? round1(
                regimeAcc.LOGISTICS_DELAY.sumMargin /
                  regimeAcc.LOGISTICS_DELAY.count
              )
            : 0,
      },
    ],
    dataSource: "CALCULATED",
  };
}

function simulateDynamicCashflow(params: {
  strategyTrack: StrategyTrack;
  site: MarketplaceSite;
  targetPrice: number;
  vatRate: number;
  commRate: number;
  fbaFee: number;
  returnRate: number;
  baseAdRate: number;
  unitBaseLandedCostRmb: number;
  certAmortizationRmb: number;
  fx: number;
  steadyMonthlySalesEst: number;
  eventWindowDays: number;
}): CashflowSimulationResult {
  const {
    strategyTrack,
    site,
    targetPrice,
    vatRate,
    commRate,
    fbaFee,
    returnRate,
    baseAdRate,
    unitBaseLandedCostRmb,
    certAmortizationRmb,
    fx,
    steadyMonthlySalesEst,
    eventWindowDays,
  } = params;

  const certFixedRmb = Math.round(certAmortizationRmb * 500);

  // Fast-track Air 60-day turnaround simulation
  if (strategyTrack === "AIR_FAST_TRACK") {
    const launchLeadDays = 15;
    const goldenSellingDays = Math.max(0, eventWindowDays - launchLeadDays);
    const estDailySales = Math.max(5, Math.min(12, steadyMonthlySalesEst / 30));
    const recommendedSafeBatchUnits = Math.max(
      150,
      Math.min(300, Math.round((estDailySales * Math.max(15, goldenSellingDays) * 0.8) / 10) * 10)
    );
    const firstBatchUnits = recommendedSafeBatchUnits;
    const initialOutflow = Math.round(
      firstBatchUnits * unitBaseLandedCostRmb + certFixedRmb
    );

    const baseEcon = computeUnitEconomics({
      priceLocal: targetPrice,
      vatRate,
      commRate,
      fbaFeeLocal: fbaFee,
      returnRate,
      unsellableWriteoffRatio: 0.35,
      adRate: Math.max(baseAdRate, 0.16),
      landedCostRmb: 0, // Inventory already paid in outflow
      fx,
    });
    const netPayoutPerUnitRmb = baseEcon.netProfitRmb; // Revenue after VAT, Amazon fees, returns & ads

    const m1Sales = Math.round(firstBatchUnits * 0.45);
    const m2Sales = firstBatchUnits - m1Sales;

    // 14-day settlement lag: 50% of M1 payout lands in M1, 50% in M2; M2 payout lands at end of 60d cycle
    const m1Payout = Math.round(m1Sales * netPayoutPerUnitRmb * 0.5);
    const m2Payout = Math.round(
      m1Sales * netPayoutPerUnitRmb * 0.5 + m2Sales * netPayoutPerUnitRmb
    );

    const m1Cum = m1Payout - initialOutflow;
    const m2Cum = m1Cum + m2Payout;
    const peakCashTroughRmb = Math.max(initialOutflow, Math.abs(Math.min(0, m1Cum, m2Cum)));
    const totalPeriodNetProfitRmb = m2Cum;
    const singleCycleRoiPct =
      peakCashTroughRmb > 0
        ? round1((totalPeriodNetProfitRmb / peakCashTroughRmb) * 100)
        : 0;
    // Conservative 3 fast-turn cycles/year equivalence for cross-track ROIC comparison
    const annualizedRoicPct = round1(singleCycleRoiPct * 3);

    const monthlyCashflow: MonthlyCashflowPoint[] = [
      {
        month: 1,
        salesUnits: m1Sales,
        revenueRmb: m1Payout,
        outflowRmb: initialOutflow,
        netCashflowRmb: m1Payout - initialOutflow,
        cumulativeCashflowRmb: m1Cum,
        endingInventoryUnits: m2Sales,
        agedStorageFeeRmb: 0,
        milestoneNote: `空运 DDP 15 天上架 · 首单 ${firstBatchUnits} 件防压货快反起售`,
      },
      {
        month: 2,
        salesUnits: m2Sales,
        revenueRmb: m2Payout,
        outflowRmb: 0,
        netCashflowRmb: m2Payout,
        cumulativeCashflowRmb: m2Cum,
        endingInventoryUnits: 0,
        agedStorageFeeRmb: 0,
        milestoneNote: `60 天窗口收尾清库 · 回款结清（有效黄金期 ${goldenSellingDays} 天）`,
      },
    ];

    return {
      strategyTrack,
      horizonMonths: 2,
      firstBatchUnits,
      recommendedSafeBatchUnits,
      launchLeadDays,
      goldenSellingDays,
      monthlyCashflow,
      peakCashTroughRmb,
      cashBreakevenMonth: m1Cum >= 0 ? 1 : m2Cum >= 0 ? 2 : null,
      totalPeriodNetProfitRmb,
      singleCycleRoiPct,
      annualizedRoicPct,
      hasRestockDeathValley: false,
      agedInventoryWarning: false,
      dataSource: "CALCULATED",
    };
  }

  // Sea Long-Term 12-Month Dynamic Cashflow & Restock Death Valley Simulation
  const firstBatchUnits = 500;
  const steadySales = Math.round(
    Math.max(120, Math.min(420, steadyMonthlySalesEst || 220))
  );
  const restockQty = Math.round(Math.max(400, Math.min(800, steadySales * 2.5)));

  // Payout per unit BEFORE inventory purchase/freight (inventory is deducted when batches are ordered)
  const payoutPerUnit = (adRateVal: number, couponRateVal = 0) =>
    computeUnitEconomics({
      priceLocal: targetPrice * (1 - couponRateVal),
      vatRate,
      commRate,
      fbaFeeLocal: fbaFee,
      returnRate,
      unsellableWriteoffRatio: 0.35,
      adRate: adRateVal,
      landedCostRmb: 0,
      fx,
    }).netProfitRmb;

  const monthlyCashflow: MonthlyCashflowPoint[] = [];
  let cumulativeCash = 0;
  let minCumulativeCash = 0;
  let inventoryOnHand = 0;
  let inTransitQueue: Array<{ arriveMonth: number; units: number }> = [];
  let pendingSettlementRmb = 0; // 14-day settlement lag carry-over
  let totalOrderedUnits = 0;
  let totalSoldUnits = 0;
  let hasRestockDeathValley = false;
  let agedInventoryWarning = false;
  let cashBreakevenMonth: number | null = null;

  for (let m = 1; m <= 12; m += 1) {
    // Receive arriving sea freight shipments
    for (const ship of inTransitQueue) {
      if (ship.arriveMonth === m) {
        inventoryOnHand += ship.units;
      }
    }
    inTransitQueue = inTransitQueue.filter((s) => s.arriveMonth > m);

    let outflowRmb = 0;
    let salesUnits = 0;
    let earnedThisMonthRmb = 0;
    let agedStorageFeeRmb = 0;
    const notes: string[] = [];

    if (m === 1) {
      // Order first sea batch (500 units) + fixed compliance cert cost
      outflowRmb += Math.round(firstBatchUnits * unitBaseLandedCostRmb + certFixedRmb);
      inTransitQueue.push({ arriveMonth: 3, units: firstBatchUnits });
      totalOrderedUnits += firstBatchUnits;
      notes.push(`首单 ${firstBatchUnits} 件海运下单垫资`);
    } else if (m === 2) {
      // Sea transit + Vine enrollment & listing prep
      outflowRmb += 1500;
      notes.push("海运在途 + Vine/视觉冷启动筹备");
    } else {
      // Selling months M3..M12
      let demandUnits = steadySales;
      let monthAdRate = baseAdRate;
      let monthCoupon = 0;

      if (m === 3) {
        demandUnits = Math.round(steadySales * 0.4);
        monthAdRate = 0.4; // Launch 40% TACoS
        monthCoupon = 0.1; // 10% launch coupon
        notes.push("M3 上架冷启动（40%销量·40%TACoS·10%Coupon）");
      } else if (m === 4) {
        demandUnits = Math.round(steadySales * 0.75);
        monthAdRate = Math.max(baseAdRate + 0.08, 0.24);
        monthCoupon = 0.05;
        // Mandatory M4 pre-funding for 2nd sea batch -> triggers Restock Death Valley!
        const batch2Outflow = Math.round(restockQty * unitBaseLandedCostRmb);
        outflowRmb += batch2Outflow;
        inTransitQueue.push({ arriveMonth: 6, units: restockQty });
        totalOrderedUnits += restockQty;
        hasRestockDeathValley = true;
        notes.push(`M4 二次补货死亡谷（提前垫资 ${restockQty} 件）`);
      } else {
        // Steady state M5..M12: check if restock is needed (only up to M10 so M12 ends clean)
        const totalPipeline =
          inventoryOnHand + inTransitQueue.reduce((s, q) => s + q.units, 0);
        if (m <= 10 && totalPipeline < steadySales * 2.2) {
          const orderUnits = restockQty;
          outflowRmb += Math.round(orderUnits * unitBaseLandedCostRmb);
          inTransitQueue.push({ arriveMonth: m + 2, units: orderUnits });
          totalOrderedUnits += orderUnits;
          notes.push(`海运循环补货 ${orderUnits} 件`);
        } else {
          notes.push("稳态销售回款");
        }
      }

      salesUnits = Math.min(inventoryOnHand, demandUnits);
      inventoryOnHand -= salesUnits;
      totalSoldUnits += salesUnits;

      const perUnitPayout = payoutPerUnit(monthAdRate, monthCoupon);
      earnedThisMonthRmb = Math.round(salesUnits * perUnitPayout);

      // 180-day (M9+) & 270-day (M12) aged inventory surcharge check if initial batch still unsold
      if (m >= 9 && totalSoldUnits < firstBatchUnits) {
        const agedUnits = firstBatchUnits - totalSoldUnits;
        const unitFee = m >= 12 ? (site === "DE" ? 0.55 : 0.45) : site === "DE" ? 0.25 : 0.2;
        agedStorageFeeRmb = Math.round(agedUnits * unitFee * fx);
        outflowRmb += agedStorageFeeRmb;
        agedInventoryWarning = true;
        notes.push(`库龄超 ${m >= 12 ? "270" : "180"} 天长仓费预警`);
      }
    }

    // 14-day Amazon settlement lag: 50% of earned payout arrives this month, 50% next month
    const cashInRmb = Math.round(pendingSettlementRmb + earnedThisMonthRmb * 0.5);
    pendingSettlementRmb = Math.round(earnedThisMonthRmb * 0.5);

    const netCashflowRmb = cashInRmb - outflowRmb;
    cumulativeCash += netCashflowRmb;
    if (cumulativeCash < minCumulativeCash) {
      minCumulativeCash = cumulativeCash;
    }
    if (m >= 3 && cashBreakevenMonth === null && cumulativeCash >= 0) {
      cashBreakevenMonth = m;
    }

    monthlyCashflow.push({
      month: m,
      salesUnits,
      revenueRmb: cashInRmb,
      outflowRmb,
      netCashflowRmb,
      cumulativeCashflowRmb: cumulativeCash,
      endingInventoryUnits: inventoryOnHand,
      agedStorageFeeRmb,
      milestoneNote: notes.join(" · "),
    });
  }

  // Economic 12-month net profit = cumulative cash + pending settlement + ending unsold inventory value at cost
  const endingPipelineUnits =
    inventoryOnHand + inTransitQueue.reduce((s, q) => s + q.units, 0);
  const endingInventoryValueRmb = Math.round(
    endingPipelineUnits * unitBaseLandedCostRmb
  );
  const totalPeriodNetProfitRmb = Math.round(
    cumulativeCash + pendingSettlementRmb + endingInventoryValueRmb
  );
  const peakCashTroughRmb = Math.max(1, Math.round(Math.abs(minCumulativeCash)));
  const annualizedRoicPct = round1(
    (totalPeriodNetProfitRmb / peakCashTroughRmb) * 100
  );
  const firstBatchCapital = Math.max(
    1,
    Math.round(firstBatchUnits * unitBaseLandedCostRmb + certFixedRmb)
  );
  const singleCycleRoiPct = round1(
    ((totalSoldUnits > 0
      ? (totalPeriodNetProfitRmb / Math.max(1, totalOrderedUnits)) * firstBatchUnits
      : totalPeriodNetProfitRmb) /
      firstBatchCapital) *
      100
  );

  return {
    strategyTrack,
    horizonMonths: 12,
    firstBatchUnits,
    recommendedSafeBatchUnits: firstBatchUnits,
    launchLeadDays: site === "DE" ? 62 : 58,
    goldenSellingDays: null,
    monthlyCashflow,
    peakCashTroughRmb,
    cashBreakevenMonth,
    totalPeriodNetProfitRmb,
    singleCycleRoiPct,
    annualizedRoicPct,
    hasRestockDeathValley,
    agedInventoryWarning,
    dataSource: "CALCULATED",
  };
}

function solveActionableFixes(params: {
  site: MarketplaceSite;
  symbol: "£" | "€";
  fx: number;
  vatRate: number;
  commRate: number;
  fbaFee: number;
  returnRate: number;
  baseAdRate: number;
  targetPrice: number;
  purchasePriceRmb: number;
  otherLandedCostRmb: number;
  certAmortizationRmb: number;
  strategyTrack: StrategyTrack;
  firstBatchUnits: number;
  seedPrefix: string;
  currentProfitProbPct: number;
  fbaThresholdAlerts: SizeTierThresholdAlert[];
  projectedAnnualUnits: number;
  cashflow: CashflowSimulationResult;
  pocketResult: NichePocketAnalysisResult;
  bundleAddedCostRmb: number;
}): ActionableFixItem[] {
  const fixes: ActionableFixItem[] = [];

  // Fix 1: 1688 Purchase Price Target to reach >= 80% Monte Carlo profit probability
  if (params.currentProfitProbPct >= 80) {
    fixes.push({
      code: "PURCHASE_PRICE_TARGET",
      title: "1688 采购价安全边际校验",
      achievable: true,
      targetValueText: `当前采购价 ¥${params.purchasePriceRmb.toFixed(1)} 已达标`,
      impactText: `蒙特卡洛盈利概率已达 ${params.currentProfitProbPct}% (≥80%)`,
      detail: "采购成本已具备充足安全垫，可重点谈判起订量（MOQ）与账期以压缩资金峰值。",
      estimated12mGainRmb: 0,
      dataSource: "CALCULATED",
    });
  } else {
    let lo = 0;
    let hi = Math.max(1, params.purchasePriceRmb);
    let solvedPrice: number | null = null;
    for (let iter = 0; iter < 14; iter += 1) {
      const mid = round2((lo + hi) / 2);
      const testMc = runRegimeSwitchingMonteCarlo({
        seedStr: `${params.seedPrefix}|solve-cost`,
        site: params.site,
        strategyTrack: params.strategyTrack,
        targetPrice: params.targetPrice,
        vatRate: params.vatRate,
        commRate: params.commRate,
        fbaFee: params.fbaFee,
        baseReturnRate: params.returnRate,
        baseAdRate: params.baseAdRate,
        unitStressedLandedCostRmb: mid + params.otherLandedCostRmb + params.certAmortizationRmb,
        fx: params.fx,
        firstBatchUnits: params.firstBatchUnits,
      });
      if (testMc.profitProbabilityPct >= 80) {
        solvedPrice = mid;
        lo = mid;
      } else {
        hi = mid;
      }
    }

    const deltaRmb =
      solvedPrice !== null
        ? round2(Math.max(0, params.purchasePriceRmb - solvedPrice))
        : 0;
    const annualGain = Math.round(deltaRmb * params.projectedAnnualUnits);

    fixes.push({
      code: "PURCHASE_PRICE_TARGET",
      title: "1688 采购降价逆向求解",
      achievable: solvedPrice !== null && solvedPrice > 0,
      targetValueText:
        solvedPrice !== null && solvedPrice > 0
          ? `降至 ¥${solvedPrice.toFixed(2)}（压降 ¥${deltaRmb.toFixed(2)}/件）`
          : "仅靠压采购价无法达到 80% 盈利概率（需同步提价或降 FBA/头程）",
      impactText:
        solvedPrice !== null && solvedPrice > 0
          ? `可将蒙特卡洛盈利概率从 ${params.currentProfitProbPct}% 提至 ≥80%`
          : `当前盈利概率仅 ${params.currentProfitProbPct}%`,
      detail:
        solvedPrice !== null && solvedPrice > 0
          ? `按年销 ${params.projectedAnnualUnits} 件测算，采购价谈至 ¥${solvedPrice.toFixed(
              2
            )} 可额外释放年利润约 ¥${annualGain.toLocaleString()}。`
          : "即使采购价趋近于 0，售价与平台费用/头程结构仍过紧，建议切换高客单溢价带或优化尺寸。",
      estimated12mGainRmb: annualGain,
      dataSource: "CALCULATED",
    });
  }

  // Fix 2: FBA Packaging Trim Savings (reusing single-source thresholdAlerts)
  const topAlert = params.fbaThresholdAlerts[0] || null;
  if (topAlert) {
    const unitSaveLocal =
      params.site === "DE" ? topAlert.deSavingsEur : topAlert.ukSavingsGbp;
    const unitSaveRmb = round2(unitSaveLocal * params.fx);
    const annualSaveRmb = Math.round(unitSaveRmb * params.projectedAnnualUnits);
    fixes.push({
      code: "FBA_PACKAGING_TRIM",
      title: "FBA 包装压寸/减重降档省费",
      achievable: unitSaveLocal > 0,
      targetValueText: `降至「${topAlert.targetTierLabel}」（压缩 ${topAlert.axisLabel} ${topAlert.excessText}）`,
      impactText: `单件省 ${params.symbol}${unitSaveLocal.toFixed(
        2
      )}（¥${unitSaveRmb.toFixed(2)}），12个月共省 ¥${annualSaveRmb.toLocaleString()}`,
      detail: topAlert.message,
      estimated12mGainRmb: annualSaveRmb,
      dataSource: "CALCULATED",
    });
  } else {
    fixes.push({
      code: "FBA_PACKAGING_TRIM",
      title: "FBA 包装压寸/减重降档省费",
      achievable: false,
      targetValueText: "当前尺寸重量未贴近上一更便宜档位临界点（≤2cm / ≤40g）",
      impactText: "暂无需为降档大幅改模",
      detail: "已通过单一真源 FBA 尺寸分段核验，当前尺寸处于稳定费率区间。",
      estimated12mGainRmb: 0,
      dataSource: "CALCULATED",
    });
  }

  // Fix 3: VOC Self-Packaging Optimization -> -5% Return Rate ROIC Gain
  const improvedReturnRate = Math.max(0.01, params.returnRate - 0.05);
  const actualDropPct = round1((params.returnRate - improvedReturnRate) * 100);
  const improvedCashflow = simulateDynamicCashflow({
    strategyTrack: params.strategyTrack,
    site: params.site,
    targetPrice: params.targetPrice,
    vatRate: params.vatRate,
    commRate: params.commRate,
    fbaFee: params.fbaFee,
    returnRate: improvedReturnRate,
    baseAdRate: params.baseAdRate,
    unitBaseLandedCostRmb:
      params.purchasePriceRmb + params.otherLandedCostRmb,
    certAmortizationRmb: params.certAmortizationRmb,
    fx: params.fx,
    steadyMonthlySalesEst: Math.round(params.projectedAnnualUnits / 10),
    eventWindowDays: 45,
  });
  const roicGainPct = round1(
    improvedCashflow.annualizedRoicPct - params.cashflow.annualizedRoicPct
  );
  const annualGainRmb = Math.max(
    0,
    Math.round(
      improvedCashflow.totalPeriodNetProfitRmb -
        params.cashflow.totalPeriodNetProfitRmb
    )
  );
  fixes.push({
    code: "VOC_RETURN_REDUCTION",
    title: "VOC 自打包改款降退货 5% 增益",
    achievable: actualDropPct > 0,
    targetValueText: `退货率从 ${round1(params.returnRate * 100)}% 降至 ${round1(
      improvedReturnRate * 100
    )}%（-${actualDropPct}%）`,
    impactText: `年化 ROIC 提升 +${roicGainPct.toFixed(
      1
    )}%，12个月增利约 ¥${annualGainRmb.toLocaleString()}`,
    detail:
      "通过国内加固包装、德语图文说明书及易损配件双倍防震，同步降低退货弃置与差评率。",
    estimated12mGainRmb: annualGainRmb,
    dataSource: "CALCULATED",
  });

  // Fix 4: Bundle Upgrade to target recommendedPocket price band
  const recPocket = params.pocketResult.recommendedPocket;
  const targetBundlePrice =
    recPocket && recPocket.medianPrice > params.targetPrice
      ? recPocket.medianPrice
      : round2(params.targetPrice * 1.15);
  const bundleAddCost = params.bundleAddedCostRmb > 0 ? params.bundleAddedCostRmb : 8;
  const currentEcon = computeUnitEconomics({
    priceLocal: params.targetPrice,
    vatRate: params.vatRate,
    commRate: params.commRate,
    fbaFeeLocal: params.fbaFee,
    returnRate: params.returnRate,
    unsellableWriteoffRatio: 0.35,
    adRate: params.baseAdRate,
    landedCostRmb:
      params.purchasePriceRmb +
      params.otherLandedCostRmb +
      params.certAmortizationRmb,
    fx: params.fx,
  });
  const upgradedEcon = computeUnitEconomics({
    priceLocal: targetBundlePrice,
    vatRate: params.vatRate,
    commRate: params.commRate,
    fbaFeeLocal: params.fbaFee,
    returnRate: params.returnRate,
    unsellableWriteoffRatio: 0.35,
    adRate: params.baseAdRate,
    landedCostRmb:
      params.purchasePriceRmb +
      params.otherLandedCostRmb +
      params.certAmortizationRmb +
      bundleAddCost,
    fx: params.fx,
  });
  const unitProfitDelta = round2(upgradedEcon.netProfitRmb - currentEcon.netProfitRmb);
  const annualBundleGain = Math.max(
    0,
    Math.round(unitProfitDelta * params.projectedAnnualUnits)
  );
  fixes.push({
    code: "BUNDLE_POCKET_UPGRADE",
    title: "升级 Bundle 卡位最优生态溢价带",
    achievable: unitProfitDelta > 0 && targetBundlePrice > 0,
    targetValueText: recPocket
      ? `卡位「${recPocket.label}」中位价 ${params.symbol}${targetBundlePrice.toFixed(
          2
        )}（配件成本 +¥${bundleAddCost}）`
      : `提价至 ${params.symbol}${targetBundlePrice.toFixed(2)}（配件成本 +¥${bundleAddCost}）`,
    impactText: `净利率 ${currentEcon.marginPct}% → ${
      upgradedEcon.marginPct
    }%（单件增利 ${unitProfitDelta >= 0 ? "+" : ""}¥${unitProfitDelta.toFixed(1)}）`,
    detail: `通过高感知低成本小配件组合脱离低价内卷，按年销 ${params.projectedAnnualUnits} 件预计增利 ¥${annualBundleGain.toLocaleString()}。`,
    estimated12mGainRmb: annualBundleGain,
    dataSource: "CALCULATED",
  });

  return fixes;
}

/**
 * 投研级单站点量化决策分析引擎（UK / DE 独立运行）
 */
export function runMarketplaceQuantAnalysis(
  site: MarketplaceSite,
  research: QuantResearchInput,
  cleanResult: CompetitorCleanResult,
  pocketResult: NichePocketAnalysisResult,
  calibrationPrior?: CalibrationPrior | null,
  referenceDate = new Date()
): MarketplaceQuantAnalysis {
  const isDe = site === "DE";
  const currency: "GBP" | "EUR" = isDe ? "EUR" : "GBP";
  const symbol: "£" | "€" = isDe ? "€" : "£";
  const vatRate = isDe ? 0.19 : 0.2;
  const strategyTrack: StrategyTrack =
    research.strategyTrack === "AIR_FAST_TRACK"
      ? "AIR_FAST_TRACK"
      : "SEA_LONG_TERM";

  const hasActiveCal = Boolean(calibrationPrior && calibrationPrior.isActive);
  const fx = isDe
    ? research.deExchangeRate > 0
      ? research.deExchangeRate
      : 7.8
    : research.ukExchangeRate > 0
    ? research.ukExchangeRate
    : 9.2;
  const targetPrice = Math.max(
    0,
    Number(isDe ? research.deTargetPriceEur : research.ukTargetPriceGbp) || 0
  );
  const commRate = Math.max(0, (Number(research.commissionRate) || 15) / 100);
  const baseAdRate = Math.max(0, (Number(research.adRate) || 12) / 100);

  // 1. Single-source FBA size tier & site-specific fee
  const fbaTier = getAmazonSizeTier(
    site,
    research.lengthCm,
    research.widthCm,
    research.heightCm,
    research.weightG
  );
  const manualFba = isDe ? research.deFbaFeeEur : research.ukFbaFeeGbp;
  const useManualFba = !research.fbaFeeAutoSync && manualFba > 0;
  const effectiveFbaFee = useManualFba
    ? round2(manualFba)
    : fbaTier
    ? isDe
      ? fbaTier.deFeeEur
      : fbaTier.ukFeeGbp
    : isDe
    ? 4.25
    : 3.38;
  const fbaFeeSource: MetricDataSourceTag = useManualFba ? "VERIFIED" : "CALCULATED";

  // 2. Dual-track freight & volumetric weight (/6000)
  const actualWeightKg = Math.max(0, Number(research.weightG) || 0) / 1000;
  const volWeightKg6000 =
    research.lengthCm > 0 && research.widthCm > 0 && research.heightCm > 0
      ? (research.lengthCm * research.widthCm * research.heightCm) / 6000
      : 0;
  const freightBillableKg = Math.max(actualWeightKg, volWeightKg6000);
  const freightBillableWeightG = Math.round(freightBillableKg * 1000);

  let freightRatePerKg =
    strategyTrack === "AIR_FAST_TRACK"
      ? Number(research.airFreightPricePerKg || research.airFreightRateRmbPerKg) || 58
      : Number(research.shippingRateRmbPerKg) || 18;
  let freightRateSource: MetricDataSourceTag = "CALCULATED";
  if (hasActiveCal && calibrationPrior && calibrationPrior.actualFreightPerKg > 0) {
    freightRatePerKg = calibrationPrior.actualFreightPerKg;
    freightRateSource = "CALIBRATED";
  }

  const unitHeadFreightRmb = round2(freightBillableKg * freightRatePerKg);
  const grossRevenueRmb = targetPrice * fx;
  const headFreightShareOfPricePct =
    grossRevenueRmb > 0 ? round1((unitHeadFreightRmb / grossRevenueRmb) * 100) : 0;

  // 3. Site-specific return rate (DE > UK; calibration overrides default)
  let returnRatePct = isDe
    ? Number(research.deReturnRatePct ?? 10)
    : Number(research.ukReturnRatePct ?? 5);
  let returnRateSource: MetricDataSourceTag = "CALCULATED";
  if (hasActiveCal && calibrationPrior && calibrationPrior.actualReturnRatePct > 0) {
    returnRatePct = calibrationPrior.actualReturnRatePct;
    returnRateSource = "CALIBRATED";
  }
  const returnRate = Math.max(0.01, Math.min(0.45, returnRatePct / 100));

  // 4. Landed cost + 500-unit fixed compliance amortization
  const safePurchase = Math.max(0, Number(research.purchasePriceRmb) || 0);
  const safePack = Math.max(0, Number(research.packagingCostRmb) || 0);
  const safeQc = Math.max(0, Number(research.qcLaborCostRmb ?? 1.2) || 0);
  const certAmortizationRmb = round2(
    (research.attrHasBattery ? 10 : 0) + (research.attrFoodOrChild ? 8 : 0)
  );
  const unitBaseLandedCostRmb = round2(
    safePurchase + safePack + safeQc + unitHeadFreightRmb
  );
  const unitStressedLandedCostRmb = round2(
    unitBaseLandedCostRmb + certAmortizationRmb
  );

  // 5. Dual-Anchor Market Price (DE = min(cleaned P50, idealo.de); UK = cleaned P50)
  // Guardrail: Anchor price is strictly for downward market-ceiling stress testing.
  // Ignore aberrant idealo.de prices > 2.5x targetPrice (category mismatch like €659 patio umbrella vs €20 car sunshade).
  let anchorPrice: number | null = null;
  let anchorPriceDetail = "暂无市场价格锚点";
  let anchorPriceSource: MetricDataSourceTag = "CALCULATED";
  let anchorPriceOutlierWarning: string | null = null;
  const cleanedMedian = pocketResult.medianPrice;
  const rawIdealoEur =
    isDe &&
    typeof research.offsiteMaxPriceEur === "number" &&
    research.offsiteMaxPriceEur > 0
      ? round2(research.offsiteMaxPriceEur)
      : null;

  let validIdealoEur: number | null = rawIdealoEur;
  if (rawIdealoEur !== null && targetPrice > 0 && rawIdealoEur > targetPrice * 2.5) {
    validIdealoEur = null;
    anchorPriceOutlierWarning = `⚠️ idealo 均价（€${rawIdealoEur.toFixed(
      2
    )}）偏离目标价（€${targetPrice.toFixed(
      2
    )}）过大，疑似抓偏品类，已暂停用作锚点`;
  }

  if (isDe) {
    if (cleanedMedian !== null && cleanedMedian > 0 && validIdealoEur !== null) {
      anchorPrice = Math.min(cleanedMedian, validIdealoEur);
      anchorPriceDetail = `min(DE清洗中位 €${cleanedMedian.toFixed(
        2
      )}, idealo.de €${validIdealoEur.toFixed(2)})`;
      anchorPriceSource = "VERIFIED";
    } else if (cleanedMedian !== null && cleanedMedian > 0) {
      anchorPrice = cleanedMedian;
      anchorPriceDetail = `DE 清洗竞品 P50 中位价 €${cleanedMedian.toFixed(2)}`;
      anchorPriceSource = "VERIFIED";
    } else if (validIdealoEur !== null) {
      // Downward-only stress ceiling: never inflate profit margin above target price using offsite median alone
      anchorPrice =
        targetPrice > 0 ? Math.min(targetPrice, validIdealoEur) : validIdealoEur;
      anchorPriceDetail =
        targetPrice > 0 && validIdealoEur > targetPrice
          ? `idealo.de €${validIdealoEur.toFixed(2)}（高于目标价，按目标价 €${targetPrice.toFixed(
              2
            )} 下界压测）`
          : `idealo.de 站外中位价 €${validIdealoEur.toFixed(2)}`;
      anchorPriceSource = "VERIFIED";
    }
  } else if (cleanedMedian !== null && cleanedMedian > 0) {
    anchorPrice = cleanedMedian;
    anchorPriceDetail = `UK 清洗竞品 P50 中位价 £${cleanedMedian.toFixed(2)}`;
    anchorPriceSource = "VERIFIED";
  }

  // 6. Deterministic Unit Economics (Base / Stressed / Conservative / At-Anchor)
  const baseEcon = computeUnitEconomics({
    priceLocal: targetPrice,
    vatRate,
    commRate,
    fbaFeeLocal: effectiveFbaFee,
    returnRate,
    unsellableWriteoffRatio: 0.35,
    adRate: baseAdRate,
    landedCostRmb: unitBaseLandedCostRmb,
    fx,
  });
  const stressedEcon = computeUnitEconomics({
    priceLocal: targetPrice,
    vatRate,
    commRate,
    fbaFeeLocal: effectiveFbaFee,
    returnRate,
    unsellableWriteoffRatio: 0.35,
    adRate: baseAdRate,
    landedCostRmb: unitStressedLandedCostRmb,
    fx,
  });
  const consEcon = computeUnitEconomics({
    priceLocal: targetPrice * 0.95,
    vatRate,
    commRate,
    fbaFeeLocal: effectiveFbaFee,
    returnRate: Math.min(0.5, returnRate * 1.2),
    unsellableWriteoffRatio: 0.35,
    adRate: Math.min(0.45, baseAdRate + 0.06),
    landedCostRmb: unitStressedLandedCostRmb,
    fx,
  });

  let marginAtAnchorPct: number | null = null;
  let netProfitAtAnchorRmb: number | null = null;
  if (anchorPrice !== null && anchorPrice > 0) {
    const anchorEcon = computeUnitEconomics({
      priceLocal: anchorPrice,
      vatRate,
      commRate,
      fbaFeeLocal: effectiveFbaFee,
      returnRate,
      unsellableWriteoffRatio: 0.35,
      adRate: baseAdRate,
      landedCostRmb: unitStressedLandedCostRmb,
      fx,
    });
    marginAtAnchorPct = anchorEcon.marginPct;
    netProfitAtAnchorRmb = anchorEcon.netProfitRmb;
  }

  const unitRoiPct =
    unitStressedLandedCostRmb > 0 && targetPrice > 0
      ? round1((stressedEcon.netProfitRmb / unitStressedLandedCostRmb) * 100)
      : 0;

  // 7. Trend Decay & Differentiation Feasibility
  const trendCheck = analyzeTrendDecay(site, research, strategyTrack, referenceDate);
  const differentiation = analyzeDifferentiationFeasibility(research);

  // 8. PPC First-Principles CPC Survival Matrix (CVR 6% / 8% / 10%)
  const calibratedCpc =
    hasActiveCal && calibrationPrior && calibrationPrior.actualAvgCpc > 0
      ? calibrationPrior.actualAvgCpc
      : null;
  const refCpcLocal =
    calibratedCpc !== null
      ? round2(calibratedCpc)
      : round2(
          (isDe ? 0.52 : 0.45) *
            Math.max(0.75, Math.min(1.6, targetPrice > 0 ? targetPrice / 22 : 1))
        );
  const cpcSurvivalMatrix: CpcSurvivalRow[] = [6, 8, 10].map((cvrPct) => {
    const cvr = cvrPct / 100;
    const maxBreakEvenCpcLocal = round2(
      Math.max(0, stressedEcon.preAdProfitLocal * cvr)
    );
    const theoreticalAcosFloorPct =
      targetPrice > 0 ? round1(((refCpcLocal / cvr) / targetPrice) * 100) : 0;
    return {
      cvrPct,
      maxBreakEvenCpcLocal,
      referenceCpcLocal: refCpcLocal,
      theoreticalAcosFloorPct,
      isSurvivable: maxBreakEvenCpcLocal >= refCpcLocal && maxBreakEvenCpcLocal > 0,
      dataSource: calibratedCpc !== null ? "CALIBRATED" : "CALCULATED",
    };
  });

  // 9. Dynamic 12-Month Cashflow / 60-Day Air Turnaround
  const pocketAvgSales =
    pocketResult.recommendedPocket?.avgMonthlySales ||
    (pocketResult.sampleCount > 0
      ? Math.round(
          cleanResult.cleanSamples.reduce((s, c) => s + c.monthlySales, 0) /
            pocketResult.sampleCount
        )
      : 220);
  const steadyMonthlySalesEst = Math.round(
    Math.max(120, Math.min(400, pocketAvgSales * 0.65))
  );
  const eventWindowDays = Math.max(5, Number(research.eventWindowDays ?? 45) || 45);

  const cashflow = simulateDynamicCashflow({
    strategyTrack,
    site,
    targetPrice,
    vatRate,
    commRate,
    fbaFee: effectiveFbaFee,
    returnRate,
    baseAdRate,
    unitBaseLandedCostRmb,
    certAmortizationRmb,
    fx,
    steadyMonthlySalesEst,
    eventWindowDays,
  });

  // 10. Manual Packing Labor Efficiency
  const packingSecondsPerUnit = Math.max(
    5,
    Math.round(Number(research.packingSecondsPerUnit ?? 60) || 60)
  );
  const firstBatchPackingHours = round1(
    (cashflow.firstBatchUnits * packingSecondsPerUnit) / 3600
  );
  const profitPerPackingHourRmb =
    firstBatchPackingHours > 0
      ? round1(
          (stressedEcon.netProfitRmb * cashflow.firstBatchUnits) /
            firstBatchPackingHours
        )
      : 0;
  const packingWarning = profitPerPackingHourRmb < 80;
  const packingEfficiency: PackingEfficiencyResult = {
    packingSecondsPerUnit,
    firstBatchUnits: cashflow.firstBatchUnits,
    firstBatchPackingHours,
    profitPerPackingHourRmb,
    warning: packingWarning,
    summary: packingWarning
      ? `人效预警：单件打包 ${packingSecondsPerUnit}s，首单 ${cashflow.firstBatchUnits} 件耗时 ${firstBatchPackingHours}h，时薪创利仅 ¥${profitPerPackingHourRmb}/h（< ¥80/h）`
      : `人效健康：首单 ${cashflow.firstBatchUnits} 件打包耗时 ${firstBatchPackingHours}h，时薪创利 ¥${profitPerPackingHourRmb}/h`,
    dataSource: "CALCULATED",
  };

  // 11. Deterministic-Seed 1,000-Run Regime-Switching Monte Carlo
  const seedStr = [
    research.id || research.name || "research",
    site,
    strategyTrack,
    targetPrice.toFixed(2),
    safePurchase.toFixed(2),
    safePack.toFixed(2),
    research.weightG,
    research.lengthCm,
    research.widthCm,
    research.heightCm,
    freightRatePerKg.toFixed(2),
    baseAdRate.toFixed(3),
    returnRate.toFixed(3),
  ].join("|");

  const monteCarlo = runRegimeSwitchingMonteCarlo({
    seedStr,
    site,
    strategyTrack,
    targetPrice,
    vatRate,
    commRate,
    fbaFee: effectiveFbaFee,
    baseReturnRate: returnRate,
    baseAdRate,
    unitStressedLandedCostRmb,
    fx,
    firstBatchUnits: cashflow.firstBatchUnits,
  });

  // 12. Hard Red-Line Gate System (Sea Long-Term vs Air Fast-Track)
  const gateChecks: QuantGateCheck[] = [];
  const cleanCount = cleanResult.cleanSamples.length;
  const siteComplianceMissing: string[] = [];
  if (!research.patentChecked) siteComplianceMissing.push("专利侵权排查");
  if (site === "UK" && !research.ukcaChecked) siteComplianceMissing.push("英国 UKCA");
  if (site === "DE" && !research.ceEprChecked) siteComplianceMissing.push("德国 CE/EPR");

  if (strategyTrack === "AIR_FAST_TRACK") {
    // Air Fast-Track Gates (Exempt from 5-year curve & <5 sample lock)
    gateChecks.push({
      code: "AIR_EXEMPTIONS",
      title: "空运快反豁免条款",
      status: "EXEMPT",
      impact: "INFO",
      actualValue: `清洗样本 ${cleanCount} 条`,
      threshold: "豁免 5 年长趋势衰减与 <5 样本锁",
      reason: "空运快反聚焦短期事件红利，无需等待 5 年周期或大样本积累。",
      dataSource: "CALCULATED",
    });

    const g1Pass = stressedEcon.marginPct >= 18 && consEcon.marginPct >= 8;
    const g1Reject = stressedEcon.marginPct < 12 || consEcon.marginPct < 0;
    gateChecks.push({
      code: "AIR_PROFIT_MARGIN",
      title: "空运快反净利生存线",
      status: g1Pass ? "PASS" : "FAIL",
      impact: g1Pass ? "INFO" : g1Reject ? "REJECT" : "CONDITIONAL",
      actualValue: `基准 ${stressedEcon.marginPct}% / 保守 ${consEcon.marginPct}%`,
      threshold: "基准 ≥ 18% 且保守 ≥ 8%",
      reason: g1Pass
        ? "空运 DDP 成本下仍具备健康快反利润空间。"
        : "空运高头程下利润垫不足，易因退货或清仓亏损。",
      dataSource: "CALCULATED",
    });

    const g2Fail =
      freightBillableWeightG > 600 && headFreightShareOfPricePct > 28;
    gateChecks.push({
      code: "AIR_WEIGHT_RATIO",
      title: "空运计费重与头程占比门禁",
      status: g2Fail ? "FAIL" : "PASS",
      impact: g2Fail ? "REJECT" : "INFO",
      actualValue: `${freightBillableWeightG}g · 头程占售价 ${headFreightShareOfPricePct}%`,
      threshold: "禁止计费重 > 600g 且头程占比 > 28%",
      reason: g2Fail
        ? "偏重/抛货走空运 DDP 头程占比过高，空运快反经济性不成立。"
        : "空运重量与头程占比处于可操作区间。",
      dataSource: "CALCULATED",
    });

    const g3Fail = eventWindowDays < 25;
    gateChecks.push({
      code: "AIR_EVENT_WINDOW",
      title: "事件红利黄金售卖窗口",
      status: g3Fail ? "FAIL" : "PASS",
      impact: g3Fail ? "REJECT" : "INFO",
      actualValue: `窗口 ${eventWindowDays} 天（扣除 15 天上架剩 ${Math.max(
        0,
        eventWindowDays - 15
      )} 天）`,
      threshold: "红利窗口 ≥ 25 天（黄金售卖 ≥ 10 天）",
      reason: g3Fail
        ? "扣除 15 天空运上架后黄金售卖期不足 10 天，到货即窗口结束。"
        : "扣除空运上架期后仍保留充足黄金售卖期。",
      dataSource: "VERIFIED",
    });

    const g4Fail = Boolean(research.attrHasBattery || research.attrFoodOrChild);
    gateChecks.push({
      code: "AIR_NO_LONG_CERT",
      title: "禁止长周期认证属性",
      status: g4Fail ? "FAIL" : "PASS",
      impact: g4Fail ? "REJECT" : "INFO",
      actualValue: g4Fail ? "含带电/食品儿童强认证属性" : "无长周期认证属性",
      threshold: "空运快反严禁带电/食品接触/儿童品类",
      reason: g4Fail
        ? "带电或食品儿童类目检测认证耗时数周且清关风险高，与空运快反冲突。"
        : "普货快速清关，适配空运快反节奏。",
      dataSource: "VERIFIED",
    });
  } else {
    // Sea Long-Term 6 Hard Gates
    const g1Pending = cleanCount < 5;
    gateChecks.push({
      code: "SEA_SAMPLE_SUFFICIENCY",
      title: "有效清洗样本充足度",
      status: g1Pending ? "FAIL" : "PASS",
      impact: g1Pending ? "PENDING" : "INFO",
      actualValue: `${cleanCount} 条有效清洗样本`,
      threshold: "≥ 5 条同站点清洗有效竞品",
      reason: g1Pending
        ? `当前 ${site} 站清洗后有效竞品仅 ${cleanCount} 条（< 5 条），暂不发放通行证，请先补采竞品。`
        : `已通过降噪清洗（剔除 ${cleanResult.removedSummary.totalRemoved} 条噪点），样本量达标。`,
      dataSource: "VERIFIED",
    });

    const seaOverdue = trendCheck.seaFreightGate.status === "OVERDUE_SEA_FREIGHT";
    const g2Fail = seaOverdue || siteComplianceMissing.length > 0 || trendCheck.fadDecayRisk;
    gateChecks.push({
      code: "SEA_TIMELINE_COMPLIANCE",
      title: "海运排期、衰减与基础合规红线",
      status: g2Fail ? "FAIL" : "PASS",
      impact: g2Fail ? "REJECT" : "INFO",
      actualValue: seaOverdue
        ? "海运死线超期"
        : siteComplianceMissing.length > 0
        ? `未确认：${siteComplianceMissing.join("、")}`
        : trendCheck.fadDecayRisk
        ? "5年单峰暴跌 > 60%"
        : "排期与合规均通过",
      threshold: "海运未超期 + 基础合规全勾 + 非单峰网红衰减",
      reason: g2Fail
        ? [
            seaOverdue ? "海运下单死线已超期" : null,
            siteComplianceMissing.length > 0
              ? `基础合规未确认（${siteComplianceMissing.join("、")}）`
              : null,
            trendCheck.fadDecayRisk ? "5年曲线呈短命网红单峰暴跌衰减" : null,
          ]
            .filter(Boolean)
            .join("；")
        : "海运窗口、5 年趋势韧性与基础合规均满足长线准入。",
      dataSource: "VERIFIED",
    });

    const isInflated =
      anchorPrice !== null &&
      anchorPrice > 0 &&
      targetPrice > anchorPrice * 1.15 &&
      (marginAtAnchorPct === null || marginAtAnchorPct < 10);
    gateChecks.push({
      code: "SEA_ANCHOR_PRICING",
      title: "虚高定价 / 站外比价倒挂拦截",
      status: isInflated ? "FAIL" : "PASS",
      impact: isInflated
        ? marginAtAnchorPct !== null && marginAtAnchorPct < 0
          ? "REJECT"
          : "CONDITIONAL"
        : "INFO",
      actualValue:
        anchorPrice !== null
          ? `目标 ${symbol}${targetPrice.toFixed(2)} vs 锚点 ${symbol}${anchorPrice.toFixed(
              2
            )}（锚点净利 ${marginAtAnchorPct ?? "-"}%）`
          : "暂无市场锚点",
      threshold: "目标价高出锚点 >15% 时，按锚点价净利率须 ≥ 10%",
      reason: isInflated
        ? `目标售价高于市场锚点价 15% 以上，且回落至锚点价（${anchorPriceDetail}）时净利率仅 ${marginAtAnchorPct}%（<10%）。`
        : "定价与市场价格带及站外比价锚点匹配健康。",
      dataSource: anchorPriceSource,
    });

    const g4Fail =
      consEcon.netProfitRmb < 0 ||
      stressedEcon.preAdMarginPct < 22 ||
      monteCarlo.profitProbabilityPct < 70;
    const g4HardReject =
      consEcon.netProfitRmb < 0 ||
      stressedEcon.preAdMarginPct < 18 ||
      monteCarlo.profitProbabilityPct < 55;
    gateChecks.push({
      code: "SEA_PROFIT_STRESS_MC",
      title: "抗压、广告生存线与蒙特卡洛胜率",
      status: g4Fail ? "FAIL" : "PASS",
      impact: g4Fail ? (g4HardReject ? "REJECT" : "CONDITIONAL") : "INFO",
      actualValue: `保守 ¥${consEcon.netProfitRmb} · 最大ACOS ${stressedEcon.preAdMarginPct}% · 盈利概率 ${monteCarlo.profitProbabilityPct}%`,
      threshold: "保守净利 ≥ 0 + 最大ACOS ≥ 22% + 蒙特卡洛盈利概率 ≥ 70%",
      reason: g4Fail
        ? `抗压或广告安全垫不足（保守场景净利 ¥${consEcon.netProfitRmb}，最大可承受 ACOS ${stressedEcon.preAdMarginPct}%，耦合蒙特卡洛盈利概率 ${monteCarlo.profitProbabilityPct}%）。`
        : "三档压力测试、广告 ACOS 空间与 1,000 次耦合剧本胜率均达标。",
      dataSource: "CALCULATED",
    });

    const deadSea =
      cleanCount >= 8 &&
      cleanResult.trueWeakCompetitorCount === 0 &&
      pocketResult.medianReviews > 300;
    const lowTail =
      pocketResult.tailSampleSize >= 3 && pocketResult.tailSurvivalRatePct < 20;
    const g5Fail =
      cleanResult.stampedeRisk ||
      deadSea ||
      lowTail ||
      pocketResult.moatIrreversible;
    const g5HardReject =
      cleanResult.stampedeRisk || deadSea || pocketResult.moatIrreversible;
    gateChecks.push({
      code: "SEA_COMPETITION_STRUCTURE",
      title: "死海 / 抄款潮 / 长尾与评论鸿沟门禁",
      status: g5Fail ? "FAIL" : "PASS",
      impact: g5Fail ? (g5HardReject ? "REJECT" : "CONDITIONAL") : "INFO",
      actualValue: `真弱竞品 ${cleanResult.trueWeakCompetitorCount} · 抄款潮 ${
        cleanResult.stampedeRisk ? "高危" : "无"
      } · 长尾存活 ${pocketResult.tailSurvivalRatePct}% · 追赶 ${
        pocketResult.reviewCatchupMonths
      }月`,
      threshold: "无抄款潮 + 非死海 + 长尾存活 ≥ 20% + 评论护城河可追赶",
      reason: g5Fail
        ? [
            cleanResult.stampedeRisk ? cleanResult.stampedeSummary : null,
            deadSea
              ? `死海无漏洞（样本 ${cleanCount} 条、0 真弱竞品、P50 评论 ${pocketResult.medianReviews}）`
              : null,
            lowTail
              ? `腰部长尾存活率仅 ${pocketResult.tailSurvivalRatePct}%（<20%，头部通吃）`
              : null,
            pocketResult.moatIrreversible ? pocketResult.reviewCatchupSummary : null,
          ]
            .filter(Boolean)
            .join("；")
        : "竞争格局存在真弱竞品漏洞且腰部长尾具备存活空间。",
      dataSource: "VERIFIED",
    });

    const genericNaked =
      cleanResult.trueWeakCompetitorCount < 2 &&
      differentiation.level === "NONE";
    const slowPayback =
      cashflow.cashBreakevenMonth === null || cashflow.cashBreakevenMonth > 7;
    const lowRoi = unitRoiPct < 45;
    const g6Fail = genericNaked || lowRoi || slowPayback;
    const g6HardReject = unitRoiPct < 20 && slowPayback;
    gateChecks.push({
      code: "SEA_MOAT_AND_CAPITAL",
      title: "公模裸奔与资金周转效率门禁",
      status: g6Fail ? "FAIL" : "PASS",
      impact: g6Fail ? (g6HardReject ? "REJECT" : "CONDITIONAL") : "INFO",
      actualValue: `单件ROI ${unitRoiPct}% · 回正第 ${
        cashflow.cashBreakevenMonth ?? ">12"
      } 月 · 差异化 ${differentiation.level}`,
      threshold: "非公模裸奔 + 单件ROI ≥ 45% + 现金流 ≤ 7 个月回正",
      reason: g6Fail
        ? [
            genericNaked ? "真弱竞品不足 2 条且缺乏 VOC 痛点/Bundle 差异化方案（公模裸奔）" : null,
            lowRoi ? `单件资金回报率仅 ${unitRoiPct}%（<45%）` : null,
            slowPayback
              ? `12个月现金流回正偏慢（第 ${cashflow.cashBreakevenMonth ?? ">12"} 月 > 7 月）`
              : null,
          ]
            .filter(Boolean)
            .join("；")
        : "差异化切入点清晰且资金周转与单件 ROI 达标。",
      dataSource: "CALCULATED",
    });
  }

  const pendingGates = gateChecks.filter(
    (g) => g.status === "FAIL" && g.impact === "PENDING"
  );
  const failedHardGates = gateChecks.filter(
    (g) => g.status === "FAIL" && g.impact === "REJECT"
  );
  const conditionalGates = gateChecks.filter(
    (g) => g.status === "FAIL" && g.impact === "CONDITIONAL"
  );

  let verdict: QuantVerdict = "GO";
  if (pendingGates.length > 0) {
    verdict = "PENDING";
  } else if (failedHardGates.length > 0) {
    verdict = "REJECT";
  } else if (conditionalGates.length > 0) {
    verdict = "CONDITIONAL";
  }

  const verdictLabelMap: Record<QuantVerdict, string> = {
    GO: "🟢 通行（建议立项）",
    CONDITIONAL: "🟡 条件通行（需按破局方案整改）",
    REJECT: "🔴 驳回（命中硬红线）",
    PENDING: "⏳ 待补数据（有效样本不足）",
  };

  // 13. Reverse Actionable Fix Solver
  const firstScheme = research.aiBundleAnalysis?.bundleSchemes?.[0];
  const bundleAddedCostRmb =
    firstScheme && typeof firstScheme.addedCostRmb === "number" && firstScheme.addedCostRmb > 0
      ? firstScheme.addedCostRmb
      : 8;
  const projectedAnnualUnits =
    strategyTrack === "AIR_FAST_TRACK"
      ? cashflow.firstBatchUnits * 3
      : Math.max(500, steadyMonthlySalesEst * 10);

  const actionableFixes = solveActionableFixes({
    site,
    symbol,
    fx,
    vatRate,
    commRate,
    fbaFee: effectiveFbaFee,
    returnRate,
    baseAdRate,
    targetPrice,
    purchasePriceRmb: safePurchase,
    otherLandedCostRmb: safePack + safeQc + unitHeadFreightRmb,
    certAmortizationRmb,
    strategyTrack,
    firstBatchUnits: cashflow.firstBatchUnits,
    seedPrefix: seedStr,
    currentProfitProbPct: monteCarlo.profitProbabilityPct,
    fbaThresholdAlerts: fbaTier?.thresholdAlerts ?? [],
    projectedAnnualUnits,
    cashflow,
    pocketResult,
    bundleAddedCostRmb,
  });

  return {
    site,
    currency,
    currencySymbol: symbol,
    strategyTrack,
    verdict,
    verdictLabel: verdictLabelMap[verdict],
    targetPrice: round2(targetPrice),
    anchorPrice,
    anchorPriceDetail,
    anchorPriceSource,
    anchorPriceOutlierWarning,
    effectiveFbaFee,
    fbaFeeSource,
    fbaSizeTierLabel: fbaTier?.tierLabel || "标准包裹（参考）",
    fbaThresholdAlerts: fbaTier?.thresholdAlerts ?? [],
    freightRatePerKg: round2(freightRatePerKg),
    freightRateSource,
    freightBillableWeightG,
    unitHeadFreightRmb,
    headFreightShareOfPricePct,
    returnRatePct: round1(returnRatePct),
    returnRateSource,
    certAmortizationRmb,
    unitBaseLandedCostRmb,
    unitStressedLandedCostRmb,
    baseNetProfitRmb: baseEcon.netProfitRmb,
    baseMarginPct: baseEcon.marginPct,
    stressedNetProfitRmb: stressedEcon.netProfitRmb,
    stressedMarginPct: stressedEcon.marginPct,
    conservativeNetProfitRmb: consEcon.netProfitRmb,
    conservativeMarginPct: consEcon.marginPct,
    marginAtAnchorPct,
    netProfitAtAnchorRmb,
    unitRoiPct,
    breakEvenPrice: stressedEcon.breakEvenPrice,
    maxBreakEvenAcosPct: stressedEcon.preAdMarginPct,
    cleanResult,
    pocketResult,
    trendCheck,
    differentiation,
    cpcSurvivalMatrix,
    packingEfficiency,
    monteCarlo,
    cashflow,
    gateChecks,
    failedHardGates,
    conditionalGates,
    pendingGates,
    actionableFixes,
    calibrationApplied: hasActiveCal,
    calibrationNote: hasActiveCal && calibrationPrior
      ? `已接入实盘校准先验（类目：${calibrationPrior.categoryTag}）`
      : null,
  };
}

/**
 * 完整英德双站投研量化决策入口 + 双站协同组合优化
 */
export function evaluateDualMarketplaceQuant(
  research: QuantResearchInput,
  options?: {
    snapshots?: CompetitorSnapshotLike[];
    calibrationPriors?: {
      uk?: CalibrationPrior | null;
      de?: CalibrationPrior | null;
    };
    referenceDate?: Date;
  }
): DualMarketplaceQuantDecision {
  const referenceDate = options?.referenceDate ?? new Date();
  const hasTrends = Boolean(
    research.trendData?.points && research.trendData.points.length > 0
  );
  const hasVoc = Boolean(
    String(research.painPoints || "").trim().length > 0 ||
      String(research.vocRawReviewsText || "").trim().length > 0
  );

  const ukClean = cleanCompetitorSamples(research.competitors, "UK", {
    coreKeywords: [research.ukKeyword || "", research.name || ""].filter(Boolean),
    snapshots: options?.snapshots,
    hasTrends,
    hasOffsitePrice: Boolean(
      research.offsiteMaxPriceGbp && research.offsiteMaxPriceGbp > 0
    ),
    hasVoc,
    referenceDate,
  });
  const deClean = cleanCompetitorSamples(research.competitors, "DE", {
    coreKeywords: [research.deKeyword || "", research.name || ""].filter(Boolean),
    snapshots: options?.snapshots,
    hasTrends,
    hasOffsitePrice: Boolean(
      research.offsiteMaxPriceEur && research.offsiteMaxPriceEur > 0
    ),
    hasVoc,
    referenceDate,
  });

  const ukPocket = analyzeNichePockets(ukClean.cleanSamples, "UK");
  const dePocket = analyzeNichePockets(deClean.cleanSamples, "DE");

  const uk = runMarketplaceQuantAnalysis(
    "UK",
    research,
    ukClean,
    ukPocket,
    options?.calibrationPriors?.uk ?? null,
    referenceDate
  );
  const de = runMarketplaceQuantAnalysis(
    "DE",
    research,
    deClean,
    dePocket,
    options?.calibrationPriors?.de ?? null,
    referenceDate
  );

  // Dual-site Portfolio Synergy Comparison: UK_ONLY vs DE_ONLY vs UK_DE_SYNERGY
  const ukQualified = uk.verdict === "GO" || uk.verdict === "CONDITIONAL";
  const deQualified = de.verdict === "GO" || de.verdict === "CONDITIONAL";

  // Shared 1688 sourcing MOQ synergy (~5% unit purchase discount on combined volume + shared cert fixed fee)
  const combinedUnits =
    uk.cashflow.firstBatchUnits + de.cashflow.firstBatchUnits;
  const sourcingSynergyRmb = Math.round(
    research.purchasePriceRmb * 0.05 * combinedUnits * 2
  );
  const sharedCertSynergyRmb = Math.round(uk.certAmortizationRmb * 500 * 0.4);
  const totalSynergyRmb = sourcingSynergyRmb + sharedCertSynergyRmb;

  const synergyPeakCash = Math.max(
    1,
    Math.round(
      uk.cashflow.peakCashTroughRmb +
        de.cashflow.peakCashTroughRmb -
        totalSynergyRmb * 0.4
    )
  );
  const synergyAnnualProfit = Math.round(
    uk.cashflow.totalPeriodNetProfitRmb +
      de.cashflow.totalPeriodNetProfitRmb +
      totalSynergyRmb
  );
  const synergyRoicPct = round1((synergyAnnualProfit / synergyPeakCash) * 100);

  const portfolioPlans: PortfolioPlanOption[] = [
    {
      planKey: "UK_ONLY",
      label: "🇬🇧 单攻英国站 UK",
      qualified: ukQualified,
      peakCashTroughRmb: uk.cashflow.peakCashTroughRmb,
      annualNetProfitRmb: uk.cashflow.totalPeriodNetProfitRmb,
      annualizedRoicPct: uk.cashflow.annualizedRoicPct,
      synergySavingsRmb: 0,
      rationale: `${uk.verdictLabel} · 峰值资金 ¥${uk.cashflow.peakCashTroughRmb.toLocaleString()} · 年化 ROIC ${uk.cashflow.annualizedRoicPct}%`,
    },
    {
      planKey: "DE_ONLY",
      label: "🇩🇪 单攻德国站 DE",
      qualified: deQualified,
      peakCashTroughRmb: de.cashflow.peakCashTroughRmb,
      annualNetProfitRmb: de.cashflow.totalPeriodNetProfitRmb,
      annualizedRoicPct: de.cashflow.annualizedRoicPct,
      synergySavingsRmb: 0,
      rationale: `${de.verdictLabel} · 峰值资金 ¥${de.cashflow.peakCashTroughRmb.toLocaleString()} · 年化 ROIC ${de.cashflow.annualizedRoicPct}%`,
    },
    {
      planKey: "UK_DE_SYNERGY",
      label: "🇬🇧🇩🇪 英德共用 1688 货源协同齐发",
      qualified: uk.verdict === "GO" && de.verdict === "GO",
      peakCashTroughRmb: synergyPeakCash,
      annualNetProfitRmb: synergyAnnualProfit,
      annualizedRoicPct: synergyRoicPct,
      synergySavingsRmb: totalSynergyRmb,
      rationale: `合单采购降本 + 认证分摊协同省 ¥${totalSynergyRmb.toLocaleString()} · 联合峰值资金 ¥${synergyPeakCash.toLocaleString()} · 联合年化 ROIC ${synergyRoicPct}%`,
    },
  ];

  // Determine active primary site and overall verdict
  const verdictRank = (v: QuantVerdict) =>
    v === "GO" ? 4 : v === "CONDITIONAL" ? 3 : v === "PENDING" ? 2 : 1;

  let primary: MarketplaceQuantAnalysis = uk;
  if (research.targetSite === "DE") {
    primary = de;
  } else if (research.targetSite === "UK") {
    primary = uk;
  } else {
    if (verdictRank(de.verdict) !== verdictRank(uk.verdict)) {
      primary = verdictRank(de.verdict) > verdictRank(uk.verdict) ? de : uk;
    } else if (de.cashflow.annualizedRoicPct !== uk.cashflow.annualizedRoicPct) {
      primary =
        de.cashflow.annualizedRoicPct > uk.cashflow.annualizedRoicPct ? de : uk;
    } else {
      primary =
        de.monteCarlo.profitProbabilityPct > uk.monteCarlo.profitProbabilityPct
          ? de
          : uk;
    }
  }

  let bestPlanKey: "UK_ONLY" | "DE_ONLY" | "UK_DE_SYNERGY" | "HOLD" = "HOLD";
  let bestLabel = "⏸️ 暂缓立项（先整改或补采）";
  let bestPeakCash = primary.cashflow.peakCashTroughRmb;
  let bestRoic = primary.cashflow.annualizedRoicPct;
  let bestRationale = "当前站点未满足通行门禁，建议优先执行逆向破局方案后再重算。";

  if (research.targetSite === "UK_DE" && uk.verdict === "GO" && de.verdict === "GO") {
    bestPlanKey = "UK_DE_SYNERGY";
    bestLabel = "🚀 推荐：英德共用 1688 货源协同齐发";
    bestPeakCash = synergyPeakCash;
    bestRoic = synergyRoicPct;
    bestRationale = `双站均通过硬门禁，合单协同可省 ¥${totalSynergyRmb.toLocaleString()}，联合年化 ROIC ${synergyRoicPct}%。`;
  } else if (primary.verdict === "GO" || primary.verdict === "CONDITIONAL") {
    bestPlanKey = primary.site === "DE" ? "DE_ONLY" : "UK_ONLY";
    bestLabel =
      primary.verdict === "GO"
        ? primary.site === "DE"
          ? "🇩🇪 推荐：单攻德国站 DE"
          : "🇬🇧 推荐：单攻英国站 UK"
        : primary.site === "DE"
        ? "🟡 德国站条件通行（整改后单攻）"
        : "🟡 英国站条件通行（整改后单攻）";
    bestPeakCash = primary.cashflow.peakCashTroughRmb;
    bestRoic = primary.cashflow.annualizedRoicPct;
    bestRationale = `${primary.site} 站表现更优（年化 ROIC ${primary.cashflow.annualizedRoicPct}%，盈利概率 ${primary.monteCarlo.profitProbabilityPct}%）。`;
  }

  // Deterministic sort priority key: Verdict Tier > Annualized ROIC > Monte Carlo Profit Probability
  const clampedRoic = Math.max(-500, Math.min(2000, primary.cashflow.annualizedRoicPct));
  const sortPriorityKey =
    verdictRank(primary.verdict) * 1_000_000 +
    Math.round((clampedRoic + 500) * 10) * 100 +
    Math.round(primary.monteCarlo.profitProbabilityPct);

  return {
    strategyTrack:
      research.strategyTrack === "AIR_FAST_TRACK"
        ? "AIR_FAST_TRACK"
        : "SEA_LONG_TERM",
    overallVerdict: primary.verdict,
    overallVerdictLabel: primary.verdictLabel,
    sortPriorityKey,
    uk,
    de,
    primarySite: primary.site,
    portfolioPlans,
    portfolioRecommendation: {
      bestPlanKey,
      label: bestLabel,
      peakCashTroughRmb: bestPeakCash,
      annualizedRoicPct: bestRoic,
      rationale: bestRationale,
    },
  };
}
