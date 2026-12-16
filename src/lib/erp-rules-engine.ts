import { estimateUkDeFbaFees } from "./fba-estimator";

export type RequirementKind = "STATUTORY" | "AI_SUGGESTED";

// ============================================================================
// 1. FBA Size Tier & Margin-to-Threshold Engine (SKILL.md §2.2)
//    Volumetric Weight = (L * W * H) / 5000 (kg) -> * 1000 (g)
// ============================================================================
export interface FbaThresholdAlert {
  targetTierLabel: string;
  axisLabel: string; // e.g. "宽度", "高度", "长度", "计费重"
  excessText: string; // e.g. "4mm" or "25g"
  ukSavingsGbp: number;
  deSavingsEur: number;
  message: string;
}

export interface FbaSizeAnalysis {
  sortedDimsCm: [number, number, number]; // [L, W, H]
  actualWeightG: number;
  actualWeightKg: number;
  volumetricWeightG: number; // L*W*H / 5000 * 1000
  volumetricWeightKg: number;
  chargeableWeightG: number;
  chargeableWeightKg: number;
  isVolumetricDominant: boolean;
  tierLabel: string;
  tierEn: string;
  ukFeeGbp: number;
  deFeeEur: number;
  thresholdAlerts: FbaThresholdAlert[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function analyzeFbaSizeAndThreshold(params: {
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  grossWeightG?: number | null;
}): FbaSizeAnalysis {
  const rawL = Math.max(0, Number(params.lengthCm) || 0);
  const rawW = Math.max(0, Number(params.widthCm) || 0);
  const rawH = Math.max(0, Number(params.heightCm) || 0);
  const sorted = [rawL, rawW, rawH].sort((a, b) => b - a) as [
    number,
    number,
    number
  ];
  const [L, W, H] = sorted;

  const actualWeightG = Math.max(0, Math.round(Number(params.grossWeightG) || 0));
  const actualWeightKg = round2(actualWeightG / 1000);
  const hasDims = L > 0 && W > 0 && H > 0;
  // Exact SKILL.md §2.2 volumetric weight divisor: / 5000 (kg) => / 5 (g)
  const volumetricWeightG = hasDims ? Math.round((L * W * H) / 5) : 0;
  const volumetricWeightKg = round2(volumetricWeightG / 1000);
  const chargeableWeightG = Math.max(actualWeightG, volumetricWeightG);
  const chargeableWeightKg = round2(chargeableWeightG / 1000);
  const isVolumetricDominant = hasDims && volumetricWeightG > actualWeightG;

  const current = estimateUkDeFbaFees({
    lengthCm: L,
    widthCm: W,
    heightCm: H,
    weightG: actualWeightG,
  });

  const thresholdAlerts: FbaThresholdAlert[] = [];

  if (hasDims && actualWeightG > 0) {
    // Define target cheaper tier limits [L, W, H, maxActualG]
    const tierTargets: Array<{
      label: string;
      maxL: number;
      maxW: number;
      maxH: number;
      maxActualG: number;
    }> = [
      { label: "超大号信封件", maxL: 33, maxW: 23, maxH: 6, maxActualG: 960 },
      { label: "小号包裹", maxL: 35, maxW: 25, maxH: 12, maxActualG: 3900 },
      { label: "标准包裹", maxL: 45, maxW: 34, maxH: 26, maxActualG: 11900 },
    ];

    for (const target of tierTargets) {
      const overL = round1(L - target.maxL);
      const overW = round1(W - target.maxW);
      const overH = round1(H - target.maxH);
      const overWeight = actualWeightG - target.maxActualG;

      // Only trigger actionable near-threshold alert when NOT already inside this tier,
      // weight qualifies (or within 200g), and 1–2 dimensions exceed by <= 3.5 cm (35mm)
      const exceededAxes: Array<{ label: string; overCm: number }> = [];
      if (overL > 0) exceededAxes.push({ label: "长度", overCm: overL });
      if (overW > 0) exceededAxes.push({ label: "宽度", overCm: overW });
      if (overH > 0) exceededAxes.push({ label: "高度", overCm: overH });

      const allSmallExcess =
        exceededAxes.length >= 1 &&
        exceededAxes.length <= 2 &&
        exceededAxes.every((ax) => ax.overCm <= 3.5) &&
        overWeight <= 150;

      if (!allSmallExcess) continue;

      const simulated = estimateUkDeFbaFees({
        lengthCm: Math.min(L, target.maxL),
        widthCm: Math.min(W, target.maxW),
        heightCm: Math.min(H, target.maxH),
        weightG: Math.min(actualWeightG, target.maxActualG),
      });

      const ukSave = round2(current.ukFeeGbp - simulated.ukFeeGbp);
      const deSave = round2(current.deFeeEur - simulated.deFeeEur);

      if (ukSave >= 0.08 || deSave >= 0.08) {
        const axisText = exceededAxes
          .map((ax) => `${ax.label}超出 ${Math.round(ax.overCm * 10)}mm`)
          .join("、");
        const excessText = exceededAxes
          .map((ax) => `${Math.round(ax.overCm * 10)}mm`)
          .join(" / ");
        thresholdAlerts.push({
          targetTierLabel: target.label,
          axisLabel: exceededAxes.map((ax) => ax.label).join("/"),
          excessText,
          ukSavingsGbp: Math.max(0, ukSave),
          deSavingsEur: Math.max(0, deSave),
          message: `${axisText}（超过「${target.label}」上限），压缩包装尺寸后单件预计可省 £${Math.max(
            0,
            ukSave
          ).toFixed(2)}（英国）/ €${Math.max(0, deSave).toFixed(2)}（德国）`,
        });
      }
    }

    // Also check weight sub-bracket overshoot (within 80g above a cheaper weight bracket!)
    const weightBrackets = [100, 150, 210, 400, 460, 900, 1400, 1900, 2900];
    for (const bracketG of weightBrackets) {
      const overG = chargeableWeightG - bracketG;
      if (overG > 0 && overG <= 80) {
        // Simulate reducing weight/dim-weight just inside bracketG
        const scale = Math.cbrt(bracketG / Math.max(1, volumetricWeightG));
        const simL = isVolumetricDominant ? round1(L * scale * 0.99) : L;
        const simW = isVolumetricDominant ? round1(W * scale * 0.99) : W;
        const simH = isVolumetricDominant ? round1(H * scale * 0.99) : H;
        const simWeight = Math.min(actualWeightG, bracketG);
        const simulated = estimateUkDeFbaFees({
          lengthCm: simL,
          widthCm: simW,
          heightCm: simH,
          weightG: simWeight,
        });
        const ukSave = round2(current.ukFeeGbp - simulated.ukFeeGbp);
        const deSave = round2(current.deFeeEur - simulated.deFeeEur);
        if (ukSave >= 0.08 || deSave >= 0.08) {
          thresholdAlerts.push({
            targetTierLabel: `${bracketG}g 运费档`,
            axisLabel: isVolumetricDominant ? "体积计费重" : "含包装毛重",
            excessText: `${overG}g`,
            ukSavingsGbp: Math.max(0, ukSave),
            deSavingsEur: Math.max(0, deSave),
            message: `${
              isVolumetricDominant ? "体积计费重" : "实测毛重"
            }超出 ${bracketG}g 档位仅 ${overG}g，优化包材减重/微缩后单件可省 £${Math.max(
              0,
              ukSave
            ).toFixed(2)}（英国）/ €${Math.max(0, deSave).toFixed(2)}（德国）`,
          });
          break;
        }
      }
    }
  }

  return {
    sortedDimsCm: sorted,
    actualWeightG,
    actualWeightKg,
    volumetricWeightG,
    volumetricWeightKg,
    chargeableWeightG,
    chargeableWeightKg,
    isVolumetricDominant,
    tierLabel: current.tierLabel,
    tierEn: current.tierEn,
    ukFeeGbp: current.ukFeeGbp,
    deFeeEur: current.deFeeEur,
    thresholdAlerts,
  };
}

// ============================================================================
// 2. 3-Scenario Stress Profit Matrix & ACOS Redline (SKILL.md §2.3)
// ============================================================================
export type StressScenarioKey = "OPTIMISTIC" | "BASELINE" | "CONSERVATIVE";

export interface ScenarioProfitRow {
  scenario: StressScenarioKey;
  label: string;
  sellingPrice: number; // Site currency (GBP / EUR)
  returnRatePct: number; // UK: 4/5/6%, DE: 8/10/12%
  adAcosPct: number; // 8 / 12 / 18%
  netSalesExVat: number;
  commissionFee: number;
  fbaFee: number;
  returnLossCost: number;
  landedCostSite: number;
  adCost: number;
  netProfitSite: number;
  netProfitRmb: number;
  netMarginPct: number;
  preAdMarginPct: number; // Max Break-Even ACOS for this scenario
}

export interface SiteProfitStressMatrix {
  marketplace: "UK" | "DE";
  currency: "GBP" | "EUR";
  currencySymbol: "£" | "€";
  vatRatePct: number; // UK 20, DE 19
  exchangeRate: number;
  baseSellingPrice: number;
  fbaFee: number;
  landedCostRmb: number;
  landedCostSite: number;
  breakEvenPrice: number; // 保本售价（基准退货率 & 基准广告下净利=0）
  maxBreakEvenAcosPct: number; // 最大可承受广告 ACOS 红线（广告前毛利率）
  scenarios: ScenarioProfitRow[];
}

export interface ProductProfitStressSummary {
  landedCostBreakdownRmb: {
    purchasePriceRmb: number;
    packagingBomRmb: number;
    qcLaborRmb: number;
    headFreightRmb: number;
    totalLandedCostRmb: number;
  };
  uk: SiteProfitStressMatrix;
  de: SiteProfitStressMatrix;
}

function buildSiteMatrix(params: {
  marketplace: "UK" | "DE";
  baseSellingPrice: number;
  exchangeRate: number;
  fbaFee: number;
  landedCostRmb: number;
  commissionRatePct?: number;
  adAcosPct?: number;
  customReturnRatePct?: number | null;
}): SiteProfitStressMatrix {
  const isDe = params.marketplace === "DE";
  const vatRate = isDe ? 0.19 : 0.2;
  const commRate = Math.max(0, (params.commissionRatePct ?? 15) / 100);
  const baseAcosPct = Math.max(0, Number(params.adAcosPct ?? 12));
  const baseAcos = baseAcosPct / 100;
  const optAcos = Math.max(0.04, (baseAcosPct - 4) / 100);
  const consAcos = Math.min(0.45, (baseAcosPct + 6) / 100);
  const fx = params.exchangeRate > 0 ? params.exchangeRate : isDe ? 7.8 : 9.2;
  const landedCostSite = params.landedCostRmb / fx;
  const fbaFee = Math.max(0, params.fbaFee);
  const basePrice = Math.max(0, params.baseSellingPrice);

  // Use custom category return rate from Block A if supplied; else SKILL.md §2.3 defaults (UK 5% / DE 10%)
  const defaultRetPct = isDe ? 10 : 5;
  const baseRetPct =
    params.customReturnRatePct !== undefined &&
    params.customReturnRatePct !== null &&
    Number.isFinite(Number(params.customReturnRatePct)) &&
    Number(params.customReturnRatePct) >= 0
      ? Math.min(45, Number(params.customReturnRatePct))
      : defaultRetPct;
  const baseRet = baseRetPct / 100;
  const optRet = Math.max(0.01, (baseRetPct * 0.8) / 100);
  const consRet = Math.min(0.5, (baseRetPct * 1.2) / 100);

  const configs: Array<{
    scenario: StressScenarioKey;
    label: string;
    priceMultiplier: number;
    returnRate: number;
    adAcos: number;
  }> = [
    {
      scenario: "OPTIMISTIC",
      label: "乐观",
      priceMultiplier: 1.05,
      returnRate: optRet,
      adAcos: optAcos,
    },
    {
      scenario: "BASELINE",
      label: "基准",
      priceMultiplier: 1.0,
      returnRate: baseRet,
      adAcos: baseAcos,
    },
    {
      scenario: "CONSERVATIVE",
      label: "保守",
      priceMultiplier: 0.95,
      returnRate: consRet,
      adAcos: consAcos,
    },
  ];

  // Refund fee + outbound FBA burn + partial unsellable write-off (35% of landed cost)
  const computeReturnLoss = (price: number, retRate: number) =>
    retRate * (fbaFee + landedCostSite * 0.35 + price * commRate * 0.2);

  const scenarios: ScenarioProfitRow[] = configs.map((cfg) => {
    const price = round2(basePrice * cfg.priceMultiplier);
    const netSalesExVat = price / (1 + vatRate);
    const commissionFee = price * commRate;
    const returnLossCost = computeReturnLoss(price, cfg.returnRate);
    const adCost = price * cfg.adAcos;

    // Exact SKILL.md §2.3 Net Profit formula:
    // 净利 = 含税售价/(1+VAT) - 亚马逊佣金 - FBA配送费 - 退货损耗摊销 - Landed Cost - 广告费
    const preAdProfit =
      netSalesExVat - commissionFee - fbaFee - returnLossCost - landedCostSite;
    const netProfitSite = preAdProfit - adCost;
    const netMarginPct = price > 0 ? (netProfitSite / price) * 100 : 0;
    const preAdMarginPct = price > 0 ? (preAdProfit / price) * 100 : 0;

    return {
      scenario: cfg.scenario,
      label: cfg.label,
      sellingPrice: price,
      returnRatePct: Math.round(cfg.returnRate * 100),
      adAcosPct: Math.round(cfg.adAcos * 100),
      netSalesExVat: round2(netSalesExVat),
      commissionFee: round2(commissionFee),
      fbaFee: round2(fbaFee),
      returnLossCost: round2(returnLossCost),
      landedCostSite: round2(landedCostSite),
      adCost: round2(adCost),
      netProfitSite: round2(netProfitSite),
      netProfitRmb: round2(netProfitSite * fx),
      netMarginPct: round1(netMarginPct),
      preAdMarginPct: round1(preAdMarginPct),
    };
  });

  // Baseline algebraic break-even price (at active baseline returnRate & baseline ACOS):
  const priceCoeff =
    1 / (1 + vatRate) - commRate - baseRet * commRate * 0.2 - baseAcos;
  const fixedCost =
    fbaFee * (1 + baseRet) + landedCostSite * (1 + baseRet * 0.35);
  const breakEvenPrice =
    priceCoeff > 0.05 ? round2(fixedCost / priceCoeff) : 0;

  const baselineRow = scenarios.find((s) => s.scenario === "BASELINE")!;
  const maxBreakEvenAcosPct = Math.max(0, baselineRow.preAdMarginPct);

  return {
    marketplace: params.marketplace,
    currency: isDe ? "EUR" : "GBP",
    currencySymbol: isDe ? "€" : "£",
    vatRatePct: isDe ? 19 : 20,
    exchangeRate: fx,
    baseSellingPrice: round2(basePrice),
    fbaFee: round2(fbaFee),
    landedCostRmb: round2(params.landedCostRmb),
    landedCostSite: round2(landedCostSite),
    breakEvenPrice,
    maxBreakEvenAcosPct,
    scenarios,
  };
}

export function calculate3ScenarioProfitMatrix(params: {
  purchasePriceRmb?: number | null;
  packagingBomRmb?: number | null;
  qcLaborRmb?: number | null;
  headFreightRmb?: number | null;
  ukSellingPriceGbp?: number | null;
  deSellingPriceEur?: number | null;
  ukFbaFeeGbp: number;
  deFbaFeeEur: number;
  ukExchangeRate?: number;
  deExchangeRate?: number;
  commissionRatePct?: number;
  adAcosPct?: number;
  ukReturnRatePct?: number | null;
  deReturnRatePct?: number | null;
}): ProductProfitStressSummary {
  const purchasePriceRmb = Math.max(0, Number(params.purchasePriceRmb) || 0);
  const packagingBomRmb = Math.max(0, Number(params.packagingBomRmb) || 0);
  const qcLaborRmb = Math.max(0, Number(params.qcLaborRmb) || 0);
  const headFreightRmb = Math.max(0, Number(params.headFreightRmb) || 0);

  const totalLandedCostRmb = round2(
    purchasePriceRmb + packagingBomRmb + qcLaborRmb + headFreightRmb
  );

  return {
    landedCostBreakdownRmb: {
      purchasePriceRmb: round2(purchasePriceRmb),
      packagingBomRmb: round2(packagingBomRmb),
      qcLaborRmb: round2(qcLaborRmb),
      headFreightRmb: round2(headFreightRmb),
      totalLandedCostRmb,
    },
    uk: buildSiteMatrix({
      marketplace: "UK",
      baseSellingPrice: Number(params.ukSellingPriceGbp) || 0,
      exchangeRate: params.ukExchangeRate ?? 9.2,
      fbaFee: params.ukFbaFeeGbp,
      landedCostRmb: totalLandedCostRmb,
      commissionRatePct: params.commissionRatePct,
      adAcosPct: params.adAcosPct,
      customReturnRatePct: params.ukReturnRatePct,
    }),
    de: buildSiteMatrix({
      marketplace: "DE",
      baseSellingPrice: Number(params.deSellingPriceEur) || 0,
      exchangeRate: params.deExchangeRate ?? 7.8,
      fbaFee: params.deFbaFeeEur,
      landedCostRmb: totalLandedCostRmb,
      commissionRatePct: params.commissionRatePct,
      adAcosPct: params.adAcosPct,
      customReturnRatePct: params.deReturnRatePct,
    }),
  };
}

// ============================================================================
// 3. Sea Freight Reverse Gate & Replenishment Scheduler (SKILL.md §2.1)
//    TargetPeakFirstDay - FBA Buffer(14) - Sea Transit(UK 38 / DE 42) - Pack/QC(6) - Supplier Lead
// ============================================================================
export type SeaFreightGateStatus =
  | "OVERDUE_SEA_FREIGHT"
  | "URGENT"
  | "ON_TRACK"
  | "NO_PEAK_DATE";

export interface SeaFreightGateResult {
  marketplace: "UK" | "DE";
  peakStartDate: string | null;
  fbaBufferDays: number;
  seaTransitDays: number;
  domesticPackQcDays: number;
  supplierLeadTimeDays: number;
  totalLeadTimeDays: number;
  latestOrderDeadline: string | null;
  daysUntilDeadline: number | null;
  status: SeaFreightGateStatus;
  statusLabel: string;
  guidance: string;
  currentStock: number;
  dailySales: number;
  daysOfSupply: number | null; // DOS
  recommendedSeaQty: number;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function calculateSeaFreightGate(params: {
  marketplace: "UK" | "DE";
  peakSeasonStartDate?: string | null;
  supplierLeadTimeDays?: number | null;
  fbaBufferDays?: number;
  domesticPackQcDays?: number;
  currentStock?: number | null;
  dailySales?: number | null;
  now?: Date;
}): SeaFreightGateResult {
  const now = params.now ?? new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const fbaBufferDays = params.fbaBufferDays ?? 14;
  const seaTransitDays = params.marketplace === "DE" ? 42 : 38;
  const domesticPackQcDays = params.domesticPackQcDays ?? 6;
  const supplierLeadTimeDays = Math.max(
    1,
    Math.round(Number(params.supplierLeadTimeDays) || 7)
  );
  const totalLeadTimeDays =
    fbaBufferDays + seaTransitDays + domesticPackQcDays + supplierLeadTimeDays;

  const currentStock = Math.max(0, Math.round(Number(params.currentStock) || 0));
  const dailySales = Math.max(0, Number(params.dailySales) || 0);
  const daysOfSupply =
    dailySales > 0 ? Math.round((currentStock / dailySales) * 10) / 10 : null;

  // Target stock cover: total sea lead time + 30 days safety stock
  const recommendedSeaQty =
    dailySales > 0
      ? Math.max(
          0,
          Math.ceil((totalLeadTimeDays + 30) * dailySales - currentStock)
        )
      : 0;

  const rawDate = String(params.peakSeasonStartDate || "").trim();
  const parsedMatch = rawDate.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!parsedMatch) {
    return {
      marketplace: params.marketplace,
      peakStartDate: null,
      fbaBufferDays,
      seaTransitDays,
      domesticPackQcDays,
      supplierLeadTimeDays,
      totalLeadTimeDays,
      latestOrderDeadline: null,
      daysUntilDeadline: null,
      status: "NO_PEAK_DATE",
      statusLabel: "未设旺季首日",
      guidance: `标准海运全链路约 ${totalLeadTimeDays} 天（${
        params.marketplace === "DE" ? "德国海运 42 天" : "英国海运 38 天"
      } + 上架缓冲 ${fbaBufferDays} 天 + 质检自包 ${domesticPackQcDays} 天 + 交期 ${supplierLeadTimeDays} 天）`,
      currentStock,
      dailySales,
      daysOfSupply,
      recommendedSeaQty,
    };
  }

  const peakDate = new Date(
    Number(parsedMatch[1]),
    Number(parsedMatch[2]) - 1,
    Number(parsedMatch[3])
  );
  const deadline = new Date(
    peakDate.getTime() - totalLeadTimeDays * 86_400_000
  );
  const daysUntilDeadline = Math.round(
    (deadline.getTime() - today.getTime()) / 86_400_000
  );

  let status: SeaFreightGateStatus;
  let statusLabel: string;
  let guidance: string;

  if (daysUntilDeadline < 0) {
    status = "OVERDUE_SEA_FREIGHT";
    statusLabel = `已超海运死线 ${Math.abs(daysUntilDeadline)} 天`;
    guidance = "赶不上海运头程，建议立即按空派/卡航重算毛利或延后至下一季布局";
  } else if (daysUntilDeadline < 7) {
    status = "URGENT";
    statusLabel = `紧急 · 剩 ${daysUntilDeadline} 天`;
    guidance = "距 1688 最晚下单死线不足 7 天，需本周内锁单排产并备齐包材";
  } else {
    status = "ON_TRACK";
    statusLabel = `正常 · 剩 ${daysUntilDeadline} 天`;
    guidance = `请在 ${toIsoDate(deadline)} 前完成 1688 采购下单以赶上 ${rawDate} 旺季首日`;
  }

  return {
    marketplace: params.marketplace,
    peakStartDate: rawDate,
    fbaBufferDays,
    seaTransitDays,
    domesticPackQcDays,
    supplierLeadTimeDays,
    totalLeadTimeDays,
    latestOrderDeadline: toIsoDate(deadline),
    daysUntilDeadline,
    status,
    statusLabel,
    guidance,
    currentStock,
    dailySales,
    daysOfSupply,
    recommendedSeaQty,
  };
}

// ============================================================================
// 4. Default Statutory UK/DE Compliance Templates & Account Readiness Milestones
//    Strictly separating STATUTORY vs AI_SUGGESTED (SKILL.md §3)
// ============================================================================
export const DEFAULT_PRODUCT_COMPLIANCE_TEMPLATES: Array<{
  marketplace: "UK" | "DE" | "BOTH";
  itemCode: string;
  title: string;
  requirementType: RequirementKind;
}> = [
  {
    marketplace: "UK",
    itemCode: "UKCA",
    title: "英国 UKCA 符合性评估与标识",
    requirementType: "STATUTORY",
  },
  {
    marketplace: "UK",
    itemCode: "UK_REP",
    title: "英国负责人（英代 UKRP）协议与外盒标签",
    requirementType: "STATUTORY",
  },
  {
    marketplace: "UK",
    itemCode: "UK_PLUG_BATTERY",
    title: "英标 BS 1363 插头 / 锂电池 UN38.3 安全报告",
    requirementType: "STATUTORY",
  },
  {
    marketplace: "DE",
    itemCode: "DE_VERPACKG",
    title: "德国 VerpackG (LUCID) 包装法注册与双元回收申报",
    requirementType: "STATUTORY",
  },
  {
    marketplace: "DE",
    itemCode: "DE_WEEE",
    title: "德国 WEEE (EAR) 电子电气设备回收注册",
    requirementType: "STATUTORY",
  },
  {
    marketplace: "DE",
    itemCode: "DE_PPWR",
    title: "欧盟 PPWR 包装减量化与可回收标识核验",
    requirementType: "STATUTORY",
  },
  {
    marketplace: "DE",
    itemCode: "DE_CE",
    title: "欧盟 CE 认证 DoC 符合性声明与检测报告",
    requirementType: "STATUTORY",
  },
  {
    marketplace: "DE",
    itemCode: "EU_REP",
    title: "欧盟 GPSR 欧代协议及德语安全警告说明书",
    requirementType: "STATUTORY",
  },
];

export const DEFAULT_ACCOUNT_READINESS_TASKS: Array<{
  code: string;
  category: "STORE" | "TAX" | "EPR" | "REP" | "FINANCE";
  marketplace: "UK" | "DE" | "BOTH";
  title: string;
  description: string;
  requirementType: RequirementKind;
  sortOrder: number;
}> = [
  {
    code: "STORE_COMPANY_REG",
    category: "STORE",
    marketplace: "BOTH",
    title: "国内/香港公司主体营业执照与双币信用卡准备",
    description: "注册亚马逊欧洲统一账号所需的最新营业执照、法人身份证、水电账单及 VISA/Mastercard 扣费卡。",
    requirementType: "STATUTORY",
    sortOrder: 1,
  },
  {
    code: "STORE_AMAZON_KYC",
    category: "STORE",
    marketplace: "BOTH",
    title: "亚马逊英国站 / 德国站专业卖家账号注册与 KYC 审核",
    description: "通过视频验证与受益人 KYC 审核，开通 UK 与 DE 站点 FBA 发货权限。",
    requirementType: "STATUTORY",
    sortOrder: 2,
  },
  {
    code: "FINANCE_RECEIVING_ACCOUNT",
    category: "FINANCE",
    marketplace: "BOTH",
    title: "绑定英镑 (GBP) 与欧元 (EUR) 跨境收款账户",
    description: "在 Seller Central 绑定 PingPong / 连连 / Airwallex 的英镑与欧元本地收款银行账户，避免亚马逊官方换汇高费率。",
    requirementType: "STATUTORY",
    sortOrder: 3,
  },
  {
    code: "TAX_UK_VAT",
    category: "TAX",
    marketplace: "UK",
    title: "英国 VAT 税号注册与 EORI (GB) 申请",
    description: "发往英国 FBA 仓前必须完成英国 VAT 税号及 GB 开头 EORI 清关号注册（标准税率 20%）。",
    requirementType: "STATUTORY",
    sortOrder: 4,
  },
  {
    code: "TAX_DE_VAT",
    category: "TAX",
    marketplace: "DE",
    title: "德国 VAT 税号（Steuernummer + USt-IdNr）与欧盟 EORI",
    description: "发往德国 FBA 仓前必须完成德国本土税号及 EU EORI 注册（标准税率 19%），并上传亚马逊后台核验。",
    requirementType: "STATUTORY",
    sortOrder: 5,
  },
  {
    code: "EPR_DE_VERPACKG",
    category: "EPR",
    marketplace: "DE",
    title: "德国 VerpackG 包装法（LUCID）注册号上传",
    description: "德国站全品类强制要求，在 LUCID 官网完成登记并购买双元回收系统额度，将 DE 开头注册号提交亚马逊。",
    requirementType: "STATUTORY",
    sortOrder: 6,
  },
  {
    code: "EPR_DE_WEEE",
    category: "EPR",
    marketplace: "DE",
    title: "德国 WEEE / 电池法（BattG）合规评估与注册",
    description: "若销售带电、USB 或含电池商品，发货前必须完成 EAR 局 WEEE 注册（周期 6–10 周），无电品类可标记不适用。",
    requirementType: "STATUTORY",
    sortOrder: 7,
  },
  {
    code: "REP_EU_UK",
    category: "REP",
    marketplace: "BOTH",
    title: "签署欧代（EU GPSR）与英代（UKRP）合规协议",
    description: "按 EU GPSR 法规要求签署欧代/英代协议，将负责人名称、地址、邮箱印刷在产品彩盒与外箱贴纸上。",
    requirementType: "STATUTORY",
    sortOrder: 8,
  },
  {
    code: "AI_TRADEMARK_PRECHECK",
    category: "STORE",
    marketplace: "BOTH",
    title: "UKIPO / EUIPO 商标检索与品牌备案（Brand Registry）筹备",
    description: "建议在首批测款出单后尽早启动英国/欧盟商标申请，开启 A+ 页面、视频位与跟卖保护。",
    requirementType: "AI_SUGGESTED",
    sortOrder: 9,
  },
];

export interface DeterministicCompliancePrecheckItem {
  itemCode: string;
  marketplace: "UK" | "DE" | "BOTH";
  title: string;
  reason: string;
  requirementType: RequirementKind;
}

/**
 * Deterministic UK & DE Statutory Compliance Pre-screen Generator (SKILL.md §3)
 * Statutory legal requirements are ALWAYS computed deterministically and never confused with AI advice.
 */
export function buildStatutoryCompliancePrecheck(params: {
  targetSite: string;
  attrHasBattery?: boolean;
  attrFoodOrChild?: boolean;
  attrHasBrandOrDesign?: boolean;
}): DeterministicCompliancePrecheckItem[] {
  const ukActive = params.targetSite === "UK" || params.targetSite === "UK_DE";
  const deActive = params.targetSite === "DE" || params.targetSite === "UK_DE";
  const list: DeterministicCompliancePrecheckItem[] = [];

  if (deActive) {
    list.push({
      itemCode: "DE_VERPACKG",
      marketplace: "DE",
      title: "德国 VerpackG (LUCID) 包装法注册与双元回收申报",
      reason: "德国站全品类法定准入红线，未提交 LUCID 号将被亚马逊强制停售。",
      requirementType: "STATUTORY",
    });
    list.push({
      itemCode: "DE_PPWR",
      marketplace: "DE",
      title: "欧盟 PPWR 包装减量化与可回收材质合规核验",
      reason: "欧盟新包装法规强制要求外盒与缓冲包材满足可回收与空隙率限制。",
      requirementType: "STATUTORY",
    });
    list.push({
      itemCode: "EU_REP",
      marketplace: "DE",
      title: "欧盟 GPSR 欧代协议与德语安全警示标签",
      reason: "欧盟通用产品安全法规强制要求外盒印制欧代地址、邮箱及德语警示语。",
      requirementType: "STATUTORY",
    });
  }

  if (ukActive) {
    list.push({
      itemCode: "UK_REP",
      marketplace: "UK",
      title: "英国负责人（英代 UKRP）协议与外盒标签",
      reason: "英国站消费品强制要求标注英国本地负责人及批次追溯标识。",
      requirementType: "STATUTORY",
    });
    list.push({
      itemCode: "UKCA",
      marketplace: "UK",
      title: "英国 UKCA 符合性评估声明与标识",
      reason: "英国市场法定安全准入评估（带电、机械、玩具等品类强制加贴 UKCA）。",
      requirementType: "STATUTORY",
    });
  }

  if (params.attrHasBattery) {
    if (deActive) {
      list.push({
        itemCode: "DE_CE",
        marketplace: "DE",
        title: "欧盟 CE 认证（EMC/LVD/RED）与 DoC 符合性声明",
        reason: "带电/无线产品进入德国站的法定强制认证。",
        requirementType: "STATUTORY",
      });
      list.push({
        itemCode: "DE_WEEE",
        marketplace: "DE",
        title: "德国 WEEE (EAR) 电子电气回收与电池法 (BattG) 注册",
        reason: "含电路或锂电池商品德国站强制注册，周期 6–10 周。",
        requirementType: "STATUTORY",
      });
    }
    if (ukActive) {
      list.push({
        itemCode: "UK_PLUG_BATTERY",
        marketplace: "UK",
        title: "英标 BS 1363 插头 / 锂电池 UN38.3 及 MSDS 安全报告",
        reason: "英国站插电或含电池商品海空运与上架的法定硬性门槛。",
        requirementType: "STATUTORY",
      });
    }
  }

  if (params.attrFoodOrChild) {
    if (deActive) {
      list.push({
        itemCode: "DE_LFGB_EN71",
        marketplace: "DE",
        title: "德国 LFGB 食品接触安全测试 / 欧盟 EN71 玩具指令报告",
        reason: "接触食物、皮肤或 14 岁以下儿童商品的法定强制检测报告。",
        requirementType: "STATUTORY",
      });
    }
    if (ukActive) {
      list.push({
        itemCode: "UK_FOOD_TOY",
        marketplace: "UK",
        title: "英国食品接触级检测 / UKCA EN71 玩具安全声明",
        reason: "英国站食品接触/儿童用品高危审查品类必备法定检测凭证。",
        requirementType: "STATUTORY",
      });
    }
  }

  if (params.attrHasBrandOrDesign) {
    list.push({
      itemCode: "IP_PATENT_CHECK",
      marketplace: "BOTH",
      title: "UKIPO / EUIPO 外观专利与商标侵权交叉检索存证",
      reason: "涉及特殊外观结构或品牌元素，上架前必须完成官方库侵权排查。",
      requirementType: "STATUTORY",
    });
  }

  return list;
}
