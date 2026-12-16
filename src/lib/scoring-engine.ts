/**
 * 欧跨 ERP 100 分制「五维商业实战决策引擎 + 英德独立双站评级 + 商业风控熔断拦截」
 *
 * 五大商业实战维度（满分 100 分，按英国 UK / 德国 DE 单站独立计算）：
 * 1. 市场需求与周期窗口（20 分）：5 年趋势形态（剔除短命网红）、海运最晚下单死线余量、北美 US 验证
 * 2. 竞争格局与冷启动门槛（25 分）：Top 3 垄断度、弱竞品漏洞数、首页评论 P50 门槛、月新增评论速度、CN 卖家占比与多变体惩罚
 * 3. 差异化与微创新护城河（15 分）：竞品低分痛点集中度（3.8–4.3★ 占比）、差评痛点记录、防比价 Bundle 方案
 * 4. 真实价格带利润与 ROI（25 分）：预期售价净利率、市场 P50 中位价真实净利率、最大 ACOS 红线、泡重比、单件资金 ROI
 * 5. 物理属性与英德合规安全（15 分）：非带电/非食品儿童加分、固定认证摊销抗压度、FBA 尺寸降档优化空间
 *
 * 硬性商业风控熔断降级（Grade Cap Guardrails）：
 * 即使总分 >= 60 或 >= 80，触发任一短板即强制封顶 C 级，保留 rawScore 并输出 capReasons。
 */

import type { FiveYearCycleClass } from "./trends";
import type { SeaFreightGateStatus } from "./erp-rules-engine";

export type MarketplaceGrade = "S" | "A" | "C" | "VETO" | "PENDING_COMPETITORS";

export interface RiskDimensionScore {
  score: number;
  max: number;
  details: string;
  warnings: string[];
}

export interface FiveDimensionBreakdown {
  demandCycle: RiskDimensionScore; // 20 pts
  competitionEntry: RiskDimensionScore; // 25 pts
  differentiationMoat: RiskDimensionScore; // 15 pts
  profitRoi: RiskDimensionScore; // 25 pts
  compliancePhysics: RiskDimensionScore; // 15 pts
}

export interface SingleMarketplaceInputs {
  site: "UK" | "DE";
  name: string;
  ukKeyword: string;
  deKeyword: string;
  trendStatus: "RISING" | "STEADY" | "SEASONAL" | "DECLINING";
  fiveYearClass?: FiveYearCycleClass;
  daysToPeak: number | null;
  offsiteSourcesCount: number;
  usValidated?: boolean;
  complianceVacuumFlag?: boolean;
  seaFreightStatus: SeaFreightGateStatus;
  seaFreightDaysMargin: number | null;

  // Site-specific on-site metrics
  sampleCount: number;
  top3MonopolyPct: number;
  weakCompetitorCount: number;
  medianReviewsCount: number;
  p25Reviews: number;
  avgMonthlyNewReviews: number;
  avgVariationCount: number;
  cnSellerRatioPct: number;
  recent180dCount: number;
  hasHotNewListing: boolean;
  avgRating: number;
  lowRatingPainRatioPct: number; // 3.8-4.3★ ratio (%)

  // Differentiation & innovation readiness
  hasPainPoints: boolean;
  hasBundlePlan: boolean;

  // Site-specific real profit & stress metrics
  targetPrice: number;
  medianPrice: number | null;
  marginPct: number;
  stressedMarginPct: number;
  marginAtMedianPct: number | null;
  conservativeNetProfitRmb: number;
  maxBreakEvenAcosPct: number;
  unitRoiPct: number;
  firstLegShippingRmb: number;
  grossRevenueRmb: number;
  certAmortizationRmb: number;
  fbaThresholdAlertCount: number;

  // Physical / compliance attributes
  attrHasBattery?: boolean;
  attrFoodOrChild?: boolean;
  attrHasBrandOrDesign?: boolean;
}

export interface MarketplaceEvaluation {
  site: "UK" | "DE";
  currencySymbol: "£" | "€";
  siteSampleCount: number;
  dimensions: FiveDimensionBreakdown;
  rawScore: number;
  effectiveScore: number;
  grade: MarketplaceGrade;
  isGradeCapped: boolean;
  capReasons: string[];

  // Key financial & competitive snapshot for dual-site cards
  targetPrice: number;
  medianPrice: number | null;
  marginPct: number;
  stressedMarginPct: number;
  marginAtMedianPct: number | null;
  conservativeNetProfitRmb: number;
  maxBreakEvenAcosPct: number;
  unitRoiPct: number;
  weakCompetitorCount: number;
  medianReviewsCount: number;
  top3MonopolyPct: number;
  seaFreightRatioPct: number;
  seaFreightRatioWarning: boolean;
  shortTermFadPenalty: number;
  complianceRiskAlerts: string[];
}

/**
 * Legacy 4D result shape retained strictly for backward compatibility with older callers.
 */
export interface SeaFreightScoring4DResult {
  cycleSeaWindow: RiskDimensionScore;
  supplyInnovation: RiskDimensionScore;
  profitVolumetric: RiskDimensionScore;
  complianceSafety: RiskDimensionScore;
  rawTotal: number;
  seaFreightRatioPct: number;
  seaFreightRatioWarning: boolean;
  shortTermFadPenalty: number;
  complianceRiskAlerts: string[];
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function evaluateSingleMarketplace(
  input: SingleMarketplaceInputs
): MarketplaceEvaluation {
  const currencySymbol: "£" | "€" = input.site === "DE" ? "€" : "£";

  // --------------------------------------------------------------------------
  // 维度 1 · 市场需求与周期窗口（20 分）
  // --------------------------------------------------------------------------
  let d1 = 0;
  let shortTermFadPenalty = 0;
  const d1Warnings: string[] = [];
  const d1Notes: string[] = [];

  if (input.fiveYearClass === "EVERGREEN_RESILIENT") {
    d1 = 15;
    d1Notes.push("5年验证长青抗周期刚需");
  } else if (input.fiveYearClass === "CONFIRMED_SEASONAL") {
    if (
      input.seaFreightStatus !== "OVERDUE_SEA_FREIGHT" &&
      (input.daysToPeak === null || input.daysToPeak >= 90)
    ) {
      d1 = 14;
      d1Notes.push("5年规律季节品且海运窗口充裕");
    } else if (
      input.seaFreightStatus !== "OVERDUE_SEA_FREIGHT" &&
      input.daysToPeak !== null &&
      input.daysToPeak >= 45
    ) {
      d1 = 9;
      d1Notes.push(`季节品距旺季 ${input.daysToPeak} 天（窗口偏紧）`);
    } else {
      d1 = 2;
      d1Warnings.push("季节品已错过中欧海运备货死线");
    }
  } else {
    switch (input.trendStatus) {
      case "RISING":
        d1 = 14;
        d1Notes.push("需求持续上升");
        break;
      case "STEADY":
        d1 = 13;
        d1Notes.push("全年平稳刚需");
        break;
      case "SEASONAL":
        if (
          input.seaFreightStatus !== "OVERDUE_SEA_FREIGHT" &&
          (input.daysToPeak === null || input.daysToPeak >= 90)
        ) {
          d1 = 12;
          d1Notes.push("季节波动且提前≥3个月窗口充裕");
        } else if (input.daysToPeak !== null && input.daysToPeak >= 45) {
          d1 = 7;
          d1Notes.push(`季节品距旺季 ${input.daysToPeak} 天`);
        } else {
          d1 = 2;
          d1Warnings.push("距旺季不足 45 天，海运难以及时入仓");
        }
        break;
      case "DECLINING":
      default:
        d1 = 2;
        d1Warnings.push("需求呈下滑趋势，慎投海运大货");
        break;
    }
  }

  if (input.seaFreightStatus === "OVERDUE_SEA_FREIGHT") {
    d1 = Math.min(d1, 4);
    d1Warnings.push("已超最晚 1688 海运下单死线");
  } else if (
    input.seaFreightStatus === "ON_TRACK" &&
    input.seaFreightDaysMargin !== null &&
    input.seaFreightDaysMargin >= 15
  ) {
    d1 += 2;
    d1Notes.push(`海运余量 +${input.seaFreightDaysMargin} 天`);
  } else if (input.seaFreightStatus === "NO_PEAK_DATE") {
    d1 += 2;
    d1Notes.push("常青随时可发海运");
  }

  if (input.usValidated) {
    d1 += 2;
    d1Notes.push("🇺🇸 北美热销先行验证");
  }
  if (input.offsiteSourcesCount > 0) {
    d1 += 1;
    d1Notes.push(`站外 ${input.offsiteSourcesCount} 源有热度`);
  }

  if (input.fiveYearClass === "SHORT_TERM_FAD") {
    shortTermFadPenalty = 10;
    d1 -= 10;
    d1Warnings.push(
      "⚠️ 短周期网红预警（-10分）：往年无基盘仅近 3 月突增，海运在途易过气"
    );
  }

  const demandCycle: RiskDimensionScore = {
    score: clamp(d1, 0, 20),
    max: 20,
    details: d1Notes.join(" · ") || "待完善趋势与海运窗口",
    warnings: d1Warnings,
  };

  // --------------------------------------------------------------------------
  // 维度 2 · 竞争格局与冷启动门槛（25 分）
  // --------------------------------------------------------------------------
  let d2 = 0;
  const d2Warnings: string[] = [];
  const d2Notes: string[] = [];

  if (input.sampleCount > 0) {
    // 2.1 Top 3 brand monopoly (up to 7)
    if (input.top3MonopolyPct < 40) {
      d2 += 7;
      d2Notes.push(`Top3 垄断 ${input.top3MonopolyPct}%（分散）`);
    } else if (input.top3MonopolyPct <= 60) {
      d2 += 4;
      d2Notes.push(`Top3 垄断 ${input.top3MonopolyPct}%（腰部可破）`);
    } else {
      d2 += 1;
      d2Warnings.push(`Top3 品牌垄断达 ${input.top3MonopolyPct}%（头部集中）`);
    }

    // 2.2 Weak competitor vulnerability count (up to 8)
    if (input.weakCompetitorCount >= 3) {
      d2 += 8;
      d2Notes.push(`弱竞品漏洞 ${input.weakCompetitorCount} 条（冷启动极佳）`);
    } else if (input.weakCompetitorCount === 2) {
      d2 += 5;
      d2Notes.push("弱竞品漏洞 2 条");
    } else if (input.weakCompetitorCount === 1) {
      d2 += 3;
      d2Notes.push("弱竞品漏洞 1 条");
    } else {
      d2Warnings.push("样本中暂无低评/低星高销弱竞品漏洞");
    }

    // 2.3 Homepage review P50 threshold (up to 5)
    if (input.medianReviewsCount <= 80) {
      d2 += 5;
      d2Notes.push(`评论 P50 仅 ${input.medianReviewsCount} 条`);
    } else if (input.medianReviewsCount <= 200) {
      d2 += 3;
      d2Notes.push(`评论 P50 ${input.medianReviewsCount} 条`);
    } else if (input.medianReviewsCount <= 400) {
      d2 += 1;
      d2Notes.push(`评论 P50 ${input.medianReviewsCount} 条（偏高）`);
    } else {
      d2Warnings.push(`评论门槛 P50 高达 ${input.medianReviewsCount} 条`);
    }

    // 2.4 Monthly new review velocity (up to 3)
    if (input.avgMonthlyNewReviews <= 15) {
      d2 += 3;
    } else if (input.avgMonthlyNewReviews <= 40) {
      d2 += 2;
    } else {
      d2Warnings.push(
        `竞品月均增评 ${input.avgMonthlyNewReviews} 条，老品积累速度快`
      );
    }

    // 2.5 Compliance vacuum bonus (+2)
    if (input.complianceVacuumFlag) {
      d2 += 2;
      d2Notes.push("🛡️ 合规洗牌真空");
    }

    // 2.6 CN seller overcrowding & multi-variation penalty
    if (input.cnSellerRatioPct >= 80) {
      d2 -= 2;
      d2Warnings.push(`中国卖家占比高达 ${input.cnSellerRatioPct}%（价格内卷风险）`);
    }
    if (input.avgVariationCount >= 6) {
      d2 -= 2;
      d2Warnings.push(`竞品平均 ${input.avgVariationCount} 个变体（多 SKU 铺货资金门槛高）`);
    }

    // Hard ceiling inside Dimension 2: dead-sea lock <= 8 pts
    if (
      input.sampleCount >= 8 &&
      input.weakCompetitorCount === 0 &&
      input.medianReviewsCount > 300
    ) {
      d2 = Math.min(d2, 8);
      d2Warnings.push(
        "🚨 死海格局锁定上限 ≤8 分：样本≥8且0弱竞品漏洞、评论中位数>300"
      );
    }
  } else {
    d2Notes.push(`待补充 ${input.site} 站点竞品样本`);
  }

  const competitionEntry: RiskDimensionScore = {
    score: clamp(d2, 0, 25),
    max: 25,
    details: d2Notes.join(" · ") || "待补充站内竞品",
    warnings: d2Warnings,
  };

  // --------------------------------------------------------------------------
  // 维度 3 · 差异化与微创新护城河（15 分）
  // --------------------------------------------------------------------------
  let d3 = 0;
  const d3Warnings: string[] = [];
  const d3Notes: string[] = [];

  if (input.sampleCount > 0) {
    if (input.lowRatingPainRatioPct >= 35) {
      d3 += 6;
      d3Notes.push(`3.8–4.3★ 低分痛点占比 ${input.lowRatingPainRatioPct}%（极易超越）`);
    } else if (input.lowRatingPainRatioPct >= 15) {
      d3 += 4;
      d3Notes.push(`3.8–4.3★ 痛点占比 ${input.lowRatingPainRatioPct}%`);
    } else if (input.lowRatingPainRatioPct > 0) {
      d3 += 2;
      d3Notes.push(`3.8–4.3★ 占比 ${input.lowRatingPainRatioPct}%`);
    } else {
      d3 += 1;
      d3Notes.push(`竞品均星 ${input.avgRating}★（满意度普遍较高）`);
    }
  } else {
    d3Notes.push("待采集样本评估低分痛点集中度");
  }

  if (input.hasPainPoints) {
    d3 += 5;
    d3Notes.push("已沉淀差评改款痛点");
  } else {
    d3Warnings.push("未填写差评改款痛点（painPoints），公模易陷入纯比价");
  }

  if (input.hasBundlePlan) {
    d3 += 4;
    d3Notes.push("已生成防比价 Bundle 方案");
  } else {
    d3Warnings.push("尚未生成防比价 Bundle 组合微创新方案");
  }

  const differentiationMoat: RiskDimensionScore = {
    score: clamp(d3, 0, 15),
    max: 15,
    details: d3Notes.join(" · "),
    warnings: d3Warnings,
  };

  // --------------------------------------------------------------------------
  // 维度 4 · 真实价格带利润与 ROI（25 分）
  // --------------------------------------------------------------------------
  let d4 = 0;
  const d4Warnings: string[] = [];
  const d4Notes: string[] = [];

  // 4.1 Expected target-price net margin (up to 8)
  if (input.stressedMarginPct >= 26) {
    d4 += 8;
    d4Notes.push(`预期抗压净利 ${input.stressedMarginPct.toFixed(1)}%`);
  } else if (input.stressedMarginPct >= 20) {
    d4 += 6;
    d4Notes.push(`预期抗压净利 ${input.stressedMarginPct.toFixed(1)}%`);
  } else if (input.stressedMarginPct >= 15) {
    d4 += 4;
    d4Notes.push(`预期净利 ${input.stressedMarginPct.toFixed(1)}%（偏薄）`);
  } else {
    d4Warnings.push(
      `预期抗压净利率仅 ${input.stressedMarginPct.toFixed(1)}%（低于 15%）`
    );
  }

  // 4.2 Real margin at market P50 median price (up to 6)
  if (input.marginAtMedianPct !== null) {
    if (input.marginAtMedianPct >= 20) {
      d4 += 6;
      d4Notes.push(`中位价真实净利 ${input.marginAtMedianPct.toFixed(1)}%（扎实）`);
    } else if (input.marginAtMedianPct >= 15) {
      d4 += 4;
      d4Notes.push(`中位价净利 ${input.marginAtMedianPct.toFixed(1)}%`);
    } else if (input.marginAtMedianPct >= 10) {
      d4 += 2;
      d4Notes.push(`中位价净利 ${input.marginAtMedianPct.toFixed(1)}%（紧绷）`);
    } else {
      d4 -= 2;
      d4Warnings.push(
        `按竞品 P50 中位价（${currencySymbol}${input.medianPrice?.toFixed(
          2
        )}）测算真实净利率仅 ${input.marginAtMedianPct.toFixed(1)}%（<10% 抗压不足）`
      );
    }
  } else {
    d4 += 3;
    d4Notes.push("暂无本站中位价锚点");
  }

  // 4.3 Max Break-Even ACOS redline (up to 5)
  if (input.maxBreakEvenAcosPct >= 32) {
    d4 += 5;
    d4Notes.push(`ACOS红线 ${input.maxBreakEvenAcosPct.toFixed(1)}%`);
  } else if (input.maxBreakEvenAcosPct >= 25) {
    d4 += 3;
    d4Notes.push(`ACOS红线 ${input.maxBreakEvenAcosPct.toFixed(1)}%`);
  } else if (input.maxBreakEvenAcosPct >= 22) {
    d4 += 2;
    d4Notes.push(`ACOS红线 ${input.maxBreakEvenAcosPct.toFixed(1)}%`);
  } else if (input.targetPrice > 0) {
    d4Warnings.push(
      `最大可承受 ACOS 仅 ${input.maxBreakEvenAcosPct.toFixed(1)}%（低于 22% 广告生存线）`
    );
  }

  // 4.4 Volumetric sea-freight ratio (up to 3, >15% penalty)
  const seaFreightRatioPct =
    input.grossRevenueRmb > 0
      ? round1((input.firstLegShippingRmb / input.grossRevenueRmb) * 100)
      : 0;
  const seaFreightRatioWarning = seaFreightRatioPct > 15;

  if (input.grossRevenueRmb > 0) {
    if (seaFreightRatioPct <= 10) {
      d4 += 3;
      d4Notes.push(`头程占比 ${seaFreightRatioPct}%`);
    } else if (seaFreightRatioPct <= 15) {
      d4 += 2;
      d4Notes.push(`头程占比 ${seaFreightRatioPct}%`);
    } else {
      d4 -= 3;
      d4Warnings.push(
        `单件头程占售价 ${seaFreightRatioPct}%（超 15% 红线），泡重偏大需压寸`
      );
    }
  }

  // 4.5 Unit capital ROI (up to 3)
  if (input.unitRoiPct >= 80) {
    d4 += 3;
    d4Notes.push(`单件 ROI ${input.unitRoiPct.toFixed(0)}%`);
  } else if (input.unitRoiPct >= 45) {
    d4 += 2;
    d4Notes.push(`单件 ROI ${input.unitRoiPct.toFixed(0)}%`);
  } else if (input.targetPrice > 0) {
    d4Warnings.push(
      `单件资金回报率 ROI 仅 ${input.unitRoiPct.toFixed(1)}%（低于 45% 效率线）`
    );
  }

  const profitRoi: RiskDimensionScore = {
    score: clamp(d4, 0, 25),
    max: 25,
    details: d4Notes.join(" · ") || "请填写采购价与目标售价",
    warnings: d4Warnings,
  };

  // --------------------------------------------------------------------------
  // 维度 5 · 物理属性与英德合规安全（15 分）
  // --------------------------------------------------------------------------
  let d5 = 15;
  const complianceRiskAlerts: string[] = [];
  const hay = `${input.name} ${input.ukKeyword} ${input.deKeyword}`.toLowerCase();

  const hasBatteryOrElectric =
    Boolean(input.attrHasBattery) ||
    /(battery|lithium|usb-?c|rechargeable|cordless|electric|led\b|heater|plug|akku|elektrisch|ladegerät|带电|锂电|充电|插头|感应灯|融蜡灯|电器)/i.test(
      hay
    );
  const hasMagnet = /(magnet|magnetic|magnetisch|磁吸|强磁|磁铁)/i.test(hay);
  const hasKidsOrToy =
    /(baby|toddler|infant|kids?\b|child|toy|plush|kinder|spielzeug|婴儿|儿童|宝宝|玩具|幼童)/i.test(
      hay
    );
  const hasFoodOrSkin =
    Boolean(input.attrFoodOrChild) ||
    /(food\s*contact|bottle|flask|mug|lunch\s*box|cutlery|kitchen\s*utensil|skin|serum|cream|cosmetic|lotion|trinkflasche|lebensmittel|haut|水壶|餐具|厨具接触食品|护肤|面霜|接触皮肤)/i.test(
      hay
    );
  const hasFragile = /(glass|ceramic|porcelain|crystal|glas|keramik|玻璃|陶瓷)/i.test(
    hay
  );

  if (hasBatteryOrElectric) {
    d5 -= 5;
    complianceRiskAlerts.push(
      "带电/电子属性（-5分，已按首单500件摊销¥10/件认证费）：需核验 UKCA / WEEE / UN38.3"
    );
  }
  if (hasMagnet) {
    d5 -= 3;
    complianceRiskAlerts.push(
      "含磁性结构（-3分）：需确认空派磁检报告与 GPSR 防吞咽警示"
    );
  }
  if (hasKidsOrToy) {
    d5 -= 6;
    complianceRiskAlerts.push(
      "儿童/玩具高敏类目（-6分，已摊销检测费）：触发 EN71 / UKCA 强制检测"
    );
  } else if (hasFoodOrSkin) {
    d5 -= 4;
    complianceRiskAlerts.push(
      "食品接触/皮肤个护（-4分，已按首单500件摊销¥8/件检测费）：需核查 LFGB / UK FCM"
    );
  }
  if (hasFragile) {
    d5 -= 2;
    complianceRiskAlerts.push("易碎玻璃/陶瓷（-2分）：需升级珍珠棉/气泡柱防摔内托");
  }
  if (input.attrHasBrandOrDesign) {
    d5 -= 3;
    complianceRiskAlerts.push(
      "外观专利/品牌风险（-3分）：拿货前务必排查 EUIPO / UKIPO"
    );
  }
  if (input.certAmortizationRmb > 0 && input.stressedMarginPct < 15) {
    d5 -= 2;
    complianceRiskAlerts.push(
      `摊销 ¥${input.certAmortizationRmb}/件固定检测注册费后净利跌破 15%`
    );
  }
  if (input.fbaThresholdAlertCount > 0) {
    d5 -= 1;
    complianceRiskAlerts.push(
      `存在 ${input.fbaThresholdAlertCount} 项 FBA 临界压寸/减重降档省费空间，建议包装优化`
    );
  }

  const compliancePhysics: RiskDimensionScore = {
    score: clamp(d5, 0, 15),
    max: 15,
    details:
      complianceRiskAlerts.length === 0
        ? "纯物理无电无高危类目，无认证摊销负担，FBA 尺寸档位合理"
        : complianceRiskAlerts[0],
    warnings: complianceRiskAlerts,
  };

  const dimensions: FiveDimensionBreakdown = {
    demandCycle,
    competitionEntry,
    differentiationMoat,
    profitRoi,
    compliancePhysics,
  };

  const rawScore =
    demandCycle.score +
    competitionEntry.score +
    differentiationMoat.score +
    profitRoi.score +
    compliancePhysics.score;

  // --------------------------------------------------------------------------
  // 硬性商业风控熔断降级（Grade Cap Guardrails — 任一命中最高封顶 C 级）
  // --------------------------------------------------------------------------
  const capReasons: string[] = [];

  if (input.sampleCount > 0) {
    // (a) 虚高定价拦截
    if (
      input.medianPrice !== null &&
      input.medianPrice > 0 &&
      input.targetPrice > input.medianPrice * 1.15 &&
      input.marginAtMedianPct !== null &&
      input.marginAtMedianPct < 10
    ) {
      capReasons.push(
        `虚高定价拦截：目标价 ${currencySymbol}${input.targetPrice.toFixed(
          2
        )} 超竞品中位价 ${currencySymbol}${input.medianPrice.toFixed(
          2
        )} 达 15%+，且按中位价真实净利仅 ${input.marginAtMedianPct.toFixed(1)}% (<10%)`
      );
    }

    // (b) 抗压与广告生存线拦截
    if (
      input.conservativeNetProfitRmb < 0 ||
      (input.targetPrice > 0 && input.maxBreakEvenAcosPct < 22)
    ) {
      const parts: string[] = [];
      if (input.conservativeNetProfitRmb < 0) {
        parts.push(`保守压力场景亏损 ¥${Math.abs(input.conservativeNetProfitRmb).toFixed(1)}/件`);
      }
      if (input.targetPrice > 0 && input.maxBreakEvenAcosPct < 22) {
        parts.push(`最大可承受 ACOS ${input.maxBreakEvenAcosPct.toFixed(1)}% < 22%`);
      }
      capReasons.push(`抗压与广告生存线拦截：${parts.join("，")}`);
    }

    // (c) 死海无漏洞拦截
    if (
      input.sampleCount >= 8 &&
      input.weakCompetitorCount === 0 &&
      input.medianReviewsCount > 300
    ) {
      capReasons.push(
        `死海无漏洞拦截：样本 ${input.sampleCount} 条中弱竞品漏洞为 0，且首页评论 P50 高达 ${input.medianReviewsCount} 条 (>300)`
      );
    }

    // (d) 公模裸奔拦截
    if (
      input.weakCompetitorCount < 2 &&
      !input.hasPainPoints &&
      !input.hasBundlePlan
    ) {
      capReasons.push(
        `公模裸奔拦截：弱竞品漏洞仅 ${input.weakCompetitorCount} 条 (<2)，且既无差评改款痛点也无防比价 Bundle 方案`
      );
    }

    // (e) 低资金回报率拦截
    if (input.targetPrice > 0 && input.unitRoiPct < 45) {
      capReasons.push(
        `低资金回报率拦截：单件资金 ROI 仅 ${input.unitRoiPct.toFixed(1)}% (<45%)，备货资金周转效率过低`
      );
    }
  }

  let grade: MarketplaceGrade = "C";
  let isGradeCapped = false;

  if (input.sampleCount === 0) {
    grade = "PENDING_COMPETITORS";
  } else {
    const uncappedGrade: MarketplaceGrade =
      rawScore >= 80 ? "S" : rawScore >= 60 ? "A" : "C";
    if (capReasons.length > 0 && (uncappedGrade === "S" || uncappedGrade === "A")) {
      grade = "C";
      isGradeCapped = true;
    } else if (capReasons.length > 0) {
      grade = "C";
      isGradeCapped = true;
    } else {
      grade = uncappedGrade;
    }
  }

  const effectiveScore =
    grade === "PENDING_COMPETITORS"
      ? demandCycle.score + compliancePhysics.score
      : rawScore;

  return {
    site: input.site,
    currencySymbol,
    siteSampleCount: input.sampleCount,
    dimensions,
    rawScore,
    effectiveScore,
    grade,
    isGradeCapped,
    capReasons,
    targetPrice: input.targetPrice,
    medianPrice: input.medianPrice,
    marginPct: input.marginPct,
    stressedMarginPct: input.stressedMarginPct,
    marginAtMedianPct: input.marginAtMedianPct,
    conservativeNetProfitRmb: input.conservativeNetProfitRmb,
    maxBreakEvenAcosPct: input.maxBreakEvenAcosPct,
    unitRoiPct: input.unitRoiPct,
    weakCompetitorCount: input.weakCompetitorCount,
    medianReviewsCount: input.medianReviewsCount,
    top3MonopolyPct: input.top3MonopolyPct,
    seaFreightRatioPct,
    seaFreightRatioWarning,
    shortTermFadPenalty,
    complianceRiskAlerts,
  };
}

/**
 * Helper converting a 5D single-marketplace evaluation into legacy 4D shape
 * so any downstream consumer still reading `scoring4D` stays type-safe.
 */
export function mapMarketplaceToLegacy4D(
  ev: MarketplaceEvaluation
): SeaFreightScoring4DResult {
  return {
    cycleSeaWindow: ev.dimensions.demandCycle,
    supplyInnovation: {
      score: Math.min(
        25,
        Math.round(
          ((ev.dimensions.competitionEntry.score +
            ev.dimensions.differentiationMoat.score) /
            40) *
            25
        )
      ),
      max: 25,
      details: `${ev.dimensions.competitionEntry.details} · ${ev.dimensions.differentiationMoat.details}`,
      warnings: [
        ...ev.dimensions.competitionEntry.warnings,
        ...ev.dimensions.differentiationMoat.warnings,
      ],
    },
    profitVolumetric: ev.dimensions.profitRoi,
    complianceSafety: ev.dimensions.compliancePhysics,
    rawTotal: ev.rawScore,
    seaFreightRatioPct: ev.seaFreightRatioPct,
    seaFreightRatioWarning: ev.seaFreightRatioWarning,
    shortTermFadPenalty: ev.shortTermFadPenalty,
    complianceRiskAlerts: ev.complianceRiskAlerts,
  };
}
