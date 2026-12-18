/**
 * 亚马逊英国站（UK, GBP）与德国站（DE, EUR）统一 FBA 包装尺寸分段与临界点省费判定引擎（单一真源）
 * 严格遵循 oukuo-erp-architect 确定性算账规范：
 * - 体积重 = (长cm × 宽cm × 高cm) / 5000 (kg) -> (L × W × H) / 5 (g)
 * - 计费重 = 信封类取实重，包裹及大件类取 max(实重, 体积重)
 * - 临界点预警：当长/宽/高超出上一档更便宜尺寸上限 ≤ 2.0cm，或计费重超出更便宜重量档 ≤ 40g 时触发，
 *   精准输出英国可省 £X.XX 与德国可省 €X.XX。
 */

export type FbaSite = "UK" | "DE";

export type AmazonSizeTierCode =
  | "LIGHT_ENVELOPE"
  | "STANDARD_ENVELOPE"
  | "LARGE_ENVELOPE"
  | "EXTRA_LARGE_ENVELOPE"
  | "SMALL_PARCEL"
  | "STANDARD_PARCEL"
  | "SMALL_OVERSIZE"
  | "STANDARD_OVERSIZE";

export interface SizeTierThresholdAlert {
  targetTierCode: AmazonSizeTierCode;
  targetTierLabel: string;
  targetFee: number;
  savingsAmount: number;
  ukSavingsGbp: number;
  deSavingsEur: number;
  axisLabel: string;
  excessText: string;
  currency: "GBP" | "EUR";
  currencySymbol: "£" | "€";
  exceededDimension?: "length" | "width" | "height" | "weight";
  exceededByCm?: number;
  exceededByG?: number;
  message: string;
}

export interface AmazonSizeTierResult {
  site: FbaSite;
  currency: "GBP" | "EUR";
  currencySymbol: "£" | "€";
  tierCode: AmazonSizeTierCode;
  tierLabel: string;
  tierEn: string;
  sortedDimsCm: [number, number, number]; // [L, W, H] 降序
  actualWeightG: number;
  volumetricWeightG: number;
  billableWeightG: number;
  isVolumetricDominant: boolean;
  estimatedFbaFee: number;
  ukFeeGbp: number;
  deFeeEur: number;
  maxAllowedDimsCm: [number, number, number];
  maxAllowedWeightG: number;
  dataSource: "CALCULATED";
  thresholdAlert: SizeTierThresholdAlert | null;
  thresholdAlerts: SizeTierThresholdAlert[];
}

interface TierRule {
  code: AmazonSizeTierCode;
  label: string;
  en: string;
  maxL: number;
  maxW: number;
  maxH: number;
  maxWeightG: number;
  usesVolumetric: boolean;
  weightBrackets: number[];
  calcFee: (billableG: number) => { uk: number; de: number };
}

const EU_UK_TIER_RULES: TierRule[] = [
  {
    code: "LIGHT_ENVELOPE",
    label: "轻型信封",
    en: "Light Envelope",
    maxL: 33,
    maxW: 23,
    maxH: 2.5,
    maxWeightG: 100,
    usesVolumetric: false,
    weightBrackets: [],
    calcFee: () => ({ uk: 1.83, de: 2.28 }),
  },
  {
    code: "STANDARD_ENVELOPE",
    label: "标准信封",
    en: "Standard Envelope",
    maxL: 33,
    maxW: 23,
    maxH: 2.5,
    maxWeightG: 460,
    usesVolumetric: false,
    weightBrackets: [210],
    calcFee: (g) =>
      g <= 210 ? { uk: 2.02, de: 2.52 } : { uk: 2.18, de: 2.75 },
  },
  {
    code: "LARGE_ENVELOPE",
    label: "大号信封",
    en: "Large Envelope",
    maxL: 33,
    maxW: 23,
    maxH: 4,
    maxWeightG: 960,
    usesVolumetric: false,
    weightBrackets: [460],
    calcFee: (g) =>
      g <= 460 ? { uk: 2.45, de: 3.05 } : { uk: 2.72, de: 3.42 },
  },
  {
    code: "EXTRA_LARGE_ENVELOPE",
    label: "超大号信封",
    en: "Extra-Large Envelope",
    maxL: 33,
    maxW: 23,
    maxH: 6,
    maxWeightG: 960,
    usesVolumetric: false,
    weightBrackets: [460],
    calcFee: (g) =>
      g <= 460 ? { uk: 2.58, de: 3.22 } : { uk: 2.86, de: 3.58 },
  },
  {
    code: "SMALL_PARCEL",
    label: "小号包裹",
    en: "Small Parcel",
    maxL: 35,
    maxW: 25,
    maxH: 12,
    maxWeightG: 3900,
    usesVolumetric: true,
    weightBrackets: [150, 400, 900, 1400, 1900],
    calcFee: (g) => {
      if (g <= 150) return { uk: 2.85, de: 3.45 };
      if (g <= 400) return { uk: 3.05, de: 3.75 };
      if (g <= 900) return { uk: 3.32, de: 4.1 };
      if (g <= 1400) return { uk: 3.55, de: 4.45 };
      if (g <= 1900) return { uk: 3.85, de: 4.85 };
      return { uk: 4.35, de: 5.45 };
    },
  },
  {
    code: "STANDARD_PARCEL",
    label: "标准包裹",
    en: "Standard Parcel",
    maxL: 45,
    maxW: 34,
    maxH: 26,
    maxWeightG: 11900,
    usesVolumetric: true,
    weightBrackets: [150, 400, 900, 1400, 1900, 2900, 5900],
    calcFee: (g) => {
      if (g <= 150) return { uk: 3.05, de: 3.85 };
      if (g <= 400) return { uk: 3.38, de: 4.25 };
      if (g <= 900) return { uk: 3.65, de: 4.65 };
      if (g <= 1400) return { uk: 4.15, de: 5.25 };
      if (g <= 1900) return { uk: 4.55, de: 5.75 };
      if (g <= 2900) return { uk: 5.15, de: 6.45 };
      if (g <= 5900) return { uk: 5.95, de: 7.35 };
      return { uk: 6.95, de: 8.65 };
    },
  },
  {
    code: "SMALL_OVERSIZE",
    label: "小号大件",
    en: "Small Oversize",
    maxL: 61,
    maxW: 46,
    maxH: 46,
    maxWeightG: 17600,
    usesVolumetric: true,
    weightBrackets: [1760, 2760, 3760, 4760],
    calcFee: (g) => {
      const extraKg = Math.max(0, Math.ceil((g - 1760) / 1000));
      return {
        uk: round2(6.85 + extraKg * 0.45),
        de: round2(8.35 + extraKg * 0.55),
      };
    },
  },
  {
    code: "STANDARD_OVERSIZE",
    label: "大件超规",
    en: "Standard Oversize",
    maxL: 120,
    maxW: 60,
    maxH: 60,
    maxWeightG: 23000,
    usesVolumetric: true,
    weightBrackets: [1760, 2760, 3760, 4760],
    calcFee: (g) => {
      const extraKg = Math.max(0, Math.ceil((g - 1760) / 1000));
      return {
        uk: round2(7.65 + extraKg * 0.55),
        de: round2(9.35 + extraKg * 0.65),
      };
    },
  },
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Single source of truth for Amazon UK (GBP) & DE (EUR) FBA size tier, volumetric weight,
 * estimated fee, and ALL reachable near-threshold downgrade savings alerts:
 * - Dimension excess <= 2.0 cm above a cheaper tier limit
 * - Billable/actual weight excess <= 40 g above a cheaper tier or intra-tier weight bracket
 */
export function getAmazonSizeTier(
  site: FbaSite,
  lengthCm: number,
  widthCm: number,
  heightCm: number,
  weightG: number
): AmazonSizeTierResult | null {
  const rawL = Math.max(0, Number(lengthCm) || 0);
  const rawW = Math.max(0, Number(widthCm) || 0);
  const rawH = Math.max(0, Number(heightCm) || 0);
  const actualWeightG = Math.max(0, Math.round(Number(weightG) || 0));

  const hasDims = rawL > 0 && rawW > 0 && rawH > 0;
  if (!hasDims && actualWeightG <= 0) return null;

  const sortedDims = [rawL, rawW, rawH].sort((a, b) => b - a) as [
    number,
    number,
    number
  ];
  const [L, W, H] = sortedDims;
  const volumetricWeightG = hasDims ? Math.round((L * W * H) / 5) : 0;

  // Match first tier satisfying dims + actual weight
  let matchedIdx = EU_UK_TIER_RULES.length - 1;
  for (let i = 0; i < EU_UK_TIER_RULES.length; i += 1) {
    const r = EU_UK_TIER_RULES[i];
    const dimsFit = !hasDims || (L <= r.maxL && W <= r.maxW && H <= r.maxH);
    const weightFit = actualWeightG <= r.maxWeightG;
    if (dimsFit && weightFit) {
      if (!hasDims && !r.usesVolumetric && actualWeightG > 100) {
        continue;
      }
      matchedIdx = i;
      break;
    }
  }

  const matched = EU_UK_TIER_RULES[matchedIdx];
  const billableWeightG = matched.usesVolumetric
    ? Math.max(actualWeightG, volumetricWeightG)
    : actualWeightG;
  const isVolumetricDominant =
    matched.usesVolumetric && volumetricWeightG > actualWeightG;

  const fees = matched.calcFee(billableWeightG);
  const isDe = site === "DE";
  const currency: "GBP" | "EUR" = isDe ? "EUR" : "GBP";
  const currencySymbol: "£" | "€" = isDe ? "€" : "£";
  const currentFee = isDe ? fees.de : fees.uk;

  const MAX_DIM_TRIM_CM = 2.0;
  const MAX_WEIGHT_TRIM_G = 40;
  const thresholdAlerts: SizeTierThresholdAlert[] = [];

  // 1) Cross-tier downgrade checks (dimension excess <= 2.0cm AND weight excess <= 40g)
  for (let i = 0; i < matchedIdx; i += 1) {
    const cheaper = EU_UK_TIER_RULES[i];
    const overL = hasDims ? Math.max(0, round1(L - cheaper.maxL)) : 0;
    const overW = hasDims ? Math.max(0, round1(W - cheaper.maxW)) : 0;
    const overH = hasDims ? Math.max(0, round1(H - cheaper.maxH)) : 0;
    const overG = Math.max(0, actualWeightG - cheaper.maxWeightG);

    const dimsReachable =
      overL <= MAX_DIM_TRIM_CM &&
      overW <= MAX_DIM_TRIM_CM &&
      overH <= MAX_DIM_TRIM_CM;
    const weightReachable = overG <= MAX_WEIGHT_TRIM_G;

    if (!dimsReachable || !weightReachable) continue;
    if (overL === 0 && overW === 0 && overH === 0 && overG === 0) continue;

    const trimmedL = Math.min(L, cheaper.maxL);
    const trimmedW = Math.min(W, cheaper.maxW);
    const trimmedH = Math.min(H, cheaper.maxH);
    const trimmedActualG = Math.min(actualWeightG, cheaper.maxWeightG);
    const trimmedVolG = hasDims
      ? Math.round((trimmedL * trimmedW * trimmedH) / 5)
      : 0;
    const cheaperBillableG = cheaper.usesVolumetric
      ? Math.max(trimmedActualG, trimmedVolG)
      : trimmedActualG;
    const cheaperFees = cheaper.calcFee(cheaperBillableG);
    const ukSavingsGbp = Math.max(0, round2(fees.uk - cheaperFees.uk));
    const deSavingsEur = Math.max(0, round2(fees.de - cheaperFees.de));
    const cheaperFee = isDe ? cheaperFees.de : cheaperFees.uk;
    const savings = isDe ? deSavingsEur : ukSavingsGbp;

    if (ukSavingsGbp <= 0.05 && deSavingsEur <= 0.05) continue;

    const parts: string[] = [];
    const axes: string[] = [];
    const excessParts: string[] = [];
    let primaryDim: SizeTierThresholdAlert["exceededDimension"] = undefined;
    let maxCm = 0;

    if (overH > 0) {
      parts.push(`高度超出 ${Math.round(overH * 10)}mm（限 ${cheaper.maxH}cm）`);
      axes.push("高度");
      excessParts.push(`${Math.round(overH * 10)}mm`);
      if (overH >= maxCm) {
        maxCm = overH;
        primaryDim = "height";
      }
    }
    if (overW > 0) {
      parts.push(`宽度超出 ${Math.round(overW * 10)}mm（限 ${cheaper.maxW}cm）`);
      axes.push("宽度");
      excessParts.push(`${Math.round(overW * 10)}mm`);
      if (overW >= maxCm) {
        maxCm = overW;
        primaryDim = "width";
      }
    }
    if (overL > 0) {
      parts.push(`长度超出 ${Math.round(overL * 10)}mm（限 ${cheaper.maxL}cm）`);
      axes.push("长度");
      excessParts.push(`${Math.round(overL * 10)}mm`);
      if (overL >= maxCm) {
        maxCm = overL;
        primaryDim = "length";
      }
    }
    if (overG > 0) {
      parts.push(`毛重超出 ${overG}g（限 ${cheaper.maxWeightG}g）`);
      axes.push("毛重");
      excessParts.push(`${overG}g`);
      if (!primaryDim) primaryDim = "weight";
    }

    thresholdAlerts.push({
      targetTierCode: cheaper.code,
      targetTierLabel: cheaper.label,
      targetFee: cheaperFee,
      savingsAmount: savings,
      ukSavingsGbp,
      deSavingsEur,
      axisLabel: axes.join("/"),
      excessText: excessParts.join(" / "),
      currency,
      currencySymbol,
      exceededDimension: primaryDim,
      exceededByCm: maxCm > 0 ? maxCm : undefined,
      exceededByG: overG > 0 ? overG : undefined,
      message: `距离「${cheaper.label}」仅${parts.join("、")}，压缩外包装单件可省 £${ukSavingsGbp.toFixed(
        2
      )}（英国）/ €${deSavingsEur.toFixed(2)}（德国）`,
    });
  }

  // 2) Intra-tier billable weight bracket downgrade check (excess <= 40g)
  if (billableWeightG > 0 && matched.weightBrackets.length > 0) {
    for (const limit of matched.weightBrackets) {
      const overG = billableWeightG - limit;
      if (overG > 0 && overG <= MAX_WEIGHT_TRIM_G) {
        const lowerFees = matched.calcFee(limit);
        const ukSavingsGbp = Math.max(0, round2(fees.uk - lowerFees.uk));
        const deSavingsEur = Math.max(0, round2(fees.de - lowerFees.de));
        const lowerFee = isDe ? lowerFees.de : lowerFees.uk;
        const savings = isDe ? deSavingsEur : ukSavingsGbp;

        if (ukSavingsGbp > 0.05 || deSavingsEur > 0.05) {
          thresholdAlerts.push({
            targetTierCode: matched.code,
            targetTierLabel: `${matched.label} (≤${limit}g 档)`,
            targetFee: lowerFee,
            savingsAmount: savings,
            ukSavingsGbp,
            deSavingsEur,
            axisLabel: isVolumetricDominant ? "体积计费重" : "含包装毛重",
            excessText: `${overG}g`,
            currency,
            currencySymbol,
            exceededDimension: "weight",
            exceededByG: overG,
            message: `${
              isVolumetricDominant ? "体积计费重" : "计费重"
            }（${billableWeightG}g）仅超出 ${limit}g 档位 ${overG}g，优化包材减重单件可省 £${ukSavingsGbp.toFixed(
              2
            )}（英国）/ €${deSavingsEur.toFixed(2)}（德国）`,
          });
          break;
        }
      }
    }
  }

  // Sort reachable alerts by combined dual-site savings descending
  thresholdAlerts.sort(
    (a, b) =>
      b.ukSavingsGbp + b.deSavingsEur - (a.ukSavingsGbp + a.deSavingsEur)
  );

  return {
    site,
    currency,
    currencySymbol,
    tierCode: matched.code,
    tierLabel: matched.label,
    tierEn: matched.en,
    sortedDimsCm: sortedDims,
    actualWeightG,
    volumetricWeightG,
    billableWeightG,
    isVolumetricDominant,
    estimatedFbaFee: currentFee,
    ukFeeGbp: fees.uk,
    deFeeEur: fees.de,
    maxAllowedDimsCm: [matched.maxL, matched.maxW, matched.maxH],
    maxAllowedWeightG: matched.maxWeightG,
    dataSource: "CALCULATED",
    thresholdAlert: thresholdAlerts[0] ?? null,
    thresholdAlerts,
  };
}

/**
 * Convenience shorthand for competitor tables and enrichers: returns localized Chinese
 * Amazon size tier label (e.g. "标准信封", "小号包裹", "标准包裹", "大件超规") or "".
 */
export function resolveAmazonSizeTierLabel(params: {
  site: FbaSite;
  sizeTier?: string | null;
  lengthCm?: number | null;
  widthCm?: number | null;
  heightCm?: number | null;
  weightG?: number | null;
}): string {
  const existing = String(params.sizeTier || "").trim();
  if (existing) return existing;
  const computed = getAmazonSizeTier(
    params.site,
    Number(params.lengthCm) || 0,
    Number(params.widthCm) || 0,
    Number(params.heightCm) || 0,
    Number(params.weightG) || 0
  );
  return computed?.tierLabel || "";
}
