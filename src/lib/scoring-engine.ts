/**
 * 欧跨 ERP 100 分制「英德海运风控综合算分与评级算法」（src/lib/scoring-engine.ts）
 *
 * 四大核心风控维度（满分 100 分）：
 * 1. 周期确定性与海运窗口（25 分）：奖励 5 年验证常青刚需或踩中提前 ≥3 个月海运窗口的季节品；短周期网红预警扣 12 分。
 * 2. 供给壁垒与微创新空间（25 分）：Top 3 品牌垄断度 + 180 天新品占比 + 合规洗牌真空与北美 US 验证加分 + 高销 3.8★-4.3★ 可改良痛点。
 * 3. 泡重比与英德双站抗压利润（30 分）：基准净利率（目标 ≥20%）+ 最大 ACOS 红线 + 单件海运头程占售价校验（>15% 扣分预警）。
 * 4. 物理结构与英德合规安全分（20 分）：纯物理/无电/无磁/不易破损满分；命中带电/强磁/儿童玩具/接触皮肤食品等词根扣 8–12 分并触发 UKCA/WEEE/GPSR 预警。
 */

import type { FiveYearCycleClass } from "./trends";

export interface Scoring4DInputs {
  name: string;
  ukKeyword: string;
  deKeyword: string;
  targetSite: "UK" | "DE" | "UK_DE";
  trendStatus: "RISING" | "STEADY" | "SEASONAL" | "DECLINING";
  fiveYearClass?: FiveYearCycleClass;
  daysToPeak: number | null;
  offsiteSourcesCount: number;
  usValidated?: boolean;
  complianceVacuumFlag?: boolean;
  seaFreightHasOverdue: boolean;

  // On-site metrics
  sampleCount: number;
  top3MonopolyPct: number;
  recent180dCount: number;
  hasHotNewListing: boolean;
  avgRating: number;
  improvablePainPointCount: number; // 高销量(>=200)且评分在 3.8–4.3★ 之间的可改良竞品数

  // Profit & volumetric metrics
  effectiveMarginPct: number;
  maxBreakEvenAcosPct: number;
  firstLegShippingRmb: number;
  effectiveRevenueRmb: number;
  isVolumetricApplied: boolean;

  // Physical / compliance attributes
  attrHasBattery?: boolean;
  attrFoodOrChild?: boolean;
  attrHasBrandOrDesign?: boolean;
}

export interface RiskDimensionScore {
  score: number;
  max: number;
  details: string;
  warnings: string[];
}

export interface SeaFreightScoring4DResult {
  cycleSeaWindow: RiskDimensionScore; // 25 pts
  supplyInnovation: RiskDimensionScore; // 25 pts
  profitVolumetric: RiskDimensionScore; // 30 pts
  complianceSafety: RiskDimensionScore; // 20 pts
  rawTotal: number;
  seaFreightRatioPct: number;
  seaFreightRatioWarning: boolean;
  shortTermFadPenalty: number;
  complianceRiskAlerts: string[];
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function computeUkDeSeaFreightScore(
  input: Scoring4DInputs
): SeaFreightScoring4DResult {
  // --------------------------------------------------------------------------
  // 1. 周期确定性与海运窗口（25 分）
  // --------------------------------------------------------------------------
  let cyclePts = 0;
  let shortTermFadPenalty = 0;
  const cycleWarnings: string[] = [];
  const cycleNotes: string[] = [];

  if (input.fiveYearClass === "EVERGREEN_RESILIENT") {
    cyclePts = 23;
    cycleNotes.push("5年趋势验证「长青抗周期刚需」");
  } else if (input.fiveYearClass === "CONFIRMED_SEASONAL") {
    if (
      !input.seaFreightHasOverdue &&
      (input.daysToPeak === null || input.daysToPeak >= 90)
    ) {
      cyclePts = 22;
      cycleNotes.push("5年规律爆发季节品且精准踩中提前≥3个月海运窗口");
    } else if (
      !input.seaFreightHasOverdue &&
      input.daysToPeak !== null &&
      input.daysToPeak >= 45
    ) {
      cyclePts = 14;
      cycleNotes.push(`5年季节品（距旺季 ${input.daysToPeak} 天，海运偏紧）`);
    } else {
      cyclePts = 4;
      cycleWarnings.push("季节品已错过中欧海运 45–65 天备货死线");
    }
  } else {
    switch (input.trendStatus) {
      case "RISING":
        cyclePts = 21;
        cycleNotes.push("需求持续上升");
        break;
      case "STEADY":
        cyclePts = 19;
        cycleNotes.push("全年平稳刚需");
        break;
      case "SEASONAL":
        if (
          !input.seaFreightHasOverdue &&
          (input.daysToPeak === null || input.daysToPeak >= 90)
        ) {
          cyclePts = 18;
          cycleNotes.push("季节性波动（提前≥3个月海运窗口充裕）");
        } else if (input.daysToPeak !== null && input.daysToPeak >= 45) {
          cyclePts = 11;
          cycleNotes.push(`季节品距旺季 ${input.daysToPeak} 天（窗口偏紧）`);
        } else {
          cyclePts = 3;
          cycleWarnings.push("季节品距旺季不足 45 天，海运难以及时入仓");
        }
        break;
      case "DECLINING":
      default:
        cyclePts = 3;
        cycleWarnings.push("趋势呈下滑态势，慎投海运大货");
        break;
    }
  }

  if (input.offsiteSourcesCount > 0) {
    cyclePts += 2;
    cycleNotes.push(`站外 ${input.offsiteSourcesCount} 渠道有热度`);
  }

  if (input.fiveYearClass === "SHORT_TERM_FAD") {
    shortTermFadPenalty = 12;
    cyclePts -= 12;
    cycleWarnings.push(
      "⚠️ 短周期网红预警（扣 12 分）：往年无基盘仅近 3 个月突增，中欧海运在途易过气"
    );
  }

  const cycleSeaScore = clamp(cyclePts, 0, 25);

  // --------------------------------------------------------------------------
  // 2. 供给壁垒与微创新空间（25 分）
  // --------------------------------------------------------------------------
  let supplyPts = 0;
  const supplyWarnings: string[] = [];
  const supplyNotes: string[] = [];

  if (input.sampleCount > 0) {
    if (input.top3MonopolyPct < 40) {
      supplyPts += 9;
      supplyNotes.push(`Top3 垄断 ${input.top3MonopolyPct}%（分散）`);
    } else if (input.top3MonopolyPct <= 60) {
      supplyPts += 5;
      supplyNotes.push(`Top3 垄断 ${input.top3MonopolyPct}%（腰部可破）`);
    } else {
      supplyPts += 1;
      supplyWarnings.push(`Top3 垄断达 ${input.top3MonopolyPct}%（头部集中）`);
    }

    const newRatio =
      input.sampleCount > 0
        ? (input.recent180dCount / input.sampleCount) * 100
        : 0;
    if (input.hasHotNewListing || newRatio >= 25) {
      supplyPts += 6;
      supplyNotes.push(`180天新品活跃（${input.recent180dCount}款）`);
    } else if (input.recent180dCount > 0) {
      supplyPts += 3;
      supplyNotes.push(`含 ${input.recent180dCount} 款新品`);
    } else {
      supplyPts += 1;
    }

    if (
      input.improvablePainPointCount > 0 ||
      (input.avgRating >= 3.8 && input.avgRating <= 4.3)
    ) {
      supplyPts += 6;
      supplyNotes.push(
        input.improvablePainPointCount > 0
          ? `存在 ${input.improvablePainPointCount} 款高销 3.8★–4.3★ 可改良痛点`
          : `均分 ${input.avgRating}★ 处 3.8–4.3★ 黄金改良带`
      );
    } else {
      supplyPts += 2;
      supplyNotes.push(`样本均分 ${input.avgRating}★`);
    }
  } else {
    supplyNotes.push("待补充区块 B 竞品样本");
  }

  if (input.complianceVacuumFlag) {
    supplyPts += 2;
    supplyNotes.push("🛡️ 合规洗牌真空 +2");
  }
  if (input.usValidated) {
    supplyPts += 2;
    supplyNotes.push("🇺🇸 北美热销先行验证 +2");
  }

  const supplyScore = clamp(supplyPts, 0, 25);

  // --------------------------------------------------------------------------
  // 3. 泡重比与英德双站抗压利润（30 分）
  // --------------------------------------------------------------------------
  let profitPts = 0;
  const profitWarnings: string[] = [];
  const profitNotes: string[] = [];

  if (input.effectiveMarginPct >= 28) {
    profitPts += 18;
    profitNotes.push(`基准净利率 ${input.effectiveMarginPct.toFixed(1)}%（优秀）`);
  } else if (input.effectiveMarginPct >= 20) {
    profitPts += 14;
    profitNotes.push(`基准净利率 ${input.effectiveMarginPct.toFixed(1)}%（达标≥20%）`);
  } else if (input.effectiveMarginPct >= 15) {
    profitPts += 8;
    profitNotes.push(`基准净利率 ${input.effectiveMarginPct.toFixed(1)}%（偏薄）`);
  } else {
    profitWarnings.push(
      `基准净利率仅 ${input.effectiveMarginPct.toFixed(1)}%（低于 15% 红线）`
    );
  }

  if (input.maxBreakEvenAcosPct >= 32) {
    profitPts += 6;
    profitNotes.push(`最大 ACOS 红线 ${input.maxBreakEvenAcosPct.toFixed(1)}%`);
  } else if (input.maxBreakEvenAcosPct >= 24) {
    profitPts += 4;
    profitNotes.push(`最大 ACOS 红线 ${input.maxBreakEvenAcosPct.toFixed(1)}%`);
  } else if (input.maxBreakEvenAcosPct >= 18) {
    profitPts += 2;
  } else if (input.effectiveRevenueRmb > 0) {
    profitWarnings.push(
      `可承受广告 ACOS 红线偏低（${input.maxBreakEvenAcosPct.toFixed(1)}%）`
    );
  }

  const seaFreightRatioPct =
    input.effectiveRevenueRmb > 0
      ? Math.round(
          (input.firstLegShippingRmb / input.effectiveRevenueRmb) * 1000
        ) / 10
      : 0;
  const seaFreightRatioWarning = seaFreightRatioPct > 15;

  if (input.effectiveRevenueRmb > 0) {
    if (seaFreightRatioPct <= 10) {
      profitPts += 6;
      profitNotes.push(`海运头程占比 ${seaFreightRatioPct}%（泡重优）`);
    } else if (seaFreightRatioPct <= 15) {
      profitPts += 4;
      profitNotes.push(`海运头程占比 ${seaFreightRatioPct}%`);
    } else {
      profitPts -= 4;
      profitWarnings.push(
        `单件海运头程占售价 ${seaFreightRatioPct}%（超 15% 红线），建议压缩包装体积或优化抛重`
      );
    }
  }

  const profitScore = clamp(profitPts, 0, 30);

  // --------------------------------------------------------------------------
  // 4. 物理结构与英德合规安全分（20 分）
  // --------------------------------------------------------------------------
  let safetyPts = 20;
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
    safetyPts -= 10;
    complianceRiskAlerts.push(
      "带电/电子属性（-10分）：需核验英国 UKCA、德国 WEEE 电子回收注册及锂电 UN38.3/MSDS"
    );
  }
  if (hasMagnet) {
    safetyPts -= 8;
    complianceRiskAlerts.push(
      "含磁性结构（-8分）：需提前确认空派磁检报告与欧盟/英国防吞咽安全警告（GPSR）"
    );
  }
  if (hasKidsOrToy) {
    safetyPts -= 12;
    complianceRiskAlerts.push(
      "儿童/玩具高敏类目（-12分）：强制触发 EN71 / UKCA 玩具检测与 GPSR 严格审核"
    );
  } else if (hasFoodOrSkin) {
    safetyPts -= 8;
    complianceRiskAlerts.push(
      "食品接触/皮肤个护类目（-8分）：需提前核查 LFGB / UKCA 食品接触测试或 GPSR 安全文档"
    );
  }
  if (hasFragile) {
    safetyPts -= 4;
    complianceRiskAlerts.push(
      "易碎玻璃/陶瓷材质（-4分）：FBA 抛扔退损风险偏高，需升级气泡柱缓冲包材"
    );
  }
  if (input.attrHasBrandOrDesign) {
    safetyPts -= 6;
    complianceRiskAlerts.push(
      "存在外观专利/知名品牌关联（-6分）：1688 拿货前务必排查 EUIPO / UKIPO 外观专利"
    );
  }

  const safetyScore = clamp(safetyPts, 0, 20);
  const safetyDetails =
    complianceRiskAlerts.length === 0
      ? "纯物理结构、无电无磁、非高危类目（合规安全满分，仅需标准 GPSR / VerpackG 贴标）"
      : complianceRiskAlerts[0];

  const rawTotal = cycleSeaScore + supplyScore + profitScore + safetyScore;

  return {
    cycleSeaWindow: {
      score: cycleSeaScore,
      max: 25,
      details: cycleNotes.join(" · ") || "待完善周期与海运窗口",
      warnings: cycleWarnings,
    },
    supplyInnovation: {
      score: supplyScore,
      max: 25,
      details: supplyNotes.join(" · "),
      warnings: supplyWarnings,
    },
    profitVolumetric: {
      score: profitScore,
      max: 30,
      details: profitNotes.join(" · ") || "请填写采购价、尺寸与英德售价",
      warnings: profitWarnings,
    },
    complianceSafety: {
      score: safetyScore,
      max: 20,
      details: safetyDetails,
      warnings: complianceRiskAlerts,
    },
    rawTotal,
    seaFreightRatioPct,
    seaFreightRatioWarning,
    shortTermFadPenalty,
    complianceRiskAlerts,
  };
}
