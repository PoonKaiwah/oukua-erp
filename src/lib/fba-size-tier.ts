/**
 * 亚马逊英国站（UK, GBP）与德国站（DE, EUR）统一 FBA 包装尺寸分段与临界点省费判定引擎
 * 严格遵循 oukuo-erp-architect 确定性算账规范：
 * - 体积重 = (长cm × 宽cm × 高cm) / 5000 (kg) -> (L × W × H) / 5 (g)
 * - 计费重 = 信封类取实重，包裹及大件类取 max(实重, 体积重)
 * - 临界点预警：若仅超出上一档更便宜尺寸/重量分段 ≤ 1.5cm 或 ≤ 30g，输出精准省费建议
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
  tierLabel: string; // 如「标准信封」「大号信封」「小号包裹」「标准包裹」「大件超规」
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
  thresholdAlert: SizeTierThresholdAlert | null;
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
    calcFee: (g) => {
      if (g <= 150) return { uk: 2.85, de: 3.45 };
      if (g <= 400) return { uk: 3.05, de: 3.75 };
      if (g <= 900) return { uk: 3.32, de: 4.10 };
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
 * Compute Amazon UK / DE FBA size tier, volumetric weight, estimated fee,
 * and near-threshold compression alert (triggers when exceeding a cheaper tier
 * by <= 1.5 cm on dimensions or <= 30 g on weight).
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
      // If dimensions are missing (weight-only), never classify as Envelope unless <= 100g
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

  // Check if compressing dims by <= 1.5 cm OR weight by <= 30 g drops into a cheaper tier!
  let thresholdAlert: SizeTierThresholdAlert | null = null;
  const MAX_DIM_TRIM_CM = 1.5;
  const MAX_WEIGHT_TRIM_G = 30;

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

    // Estimate fee if trimmed down to fit cheaper tier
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
    const cheaperFee = isDe ? cheaperFees.de : cheaperFees.uk;
    const savings = round2(currentFee - cheaperFee);

    if (savings <= 0.05) continue;

    // Build human-readable compression hint
    const parts: string[] = [];
    let primaryDim: SizeTierThresholdAlert["exceededDimension"] = undefined;
    let maxCm = 0;

    if (overH > 0) {
      parts.push(`厚度/高度超出 ${overH.toFixed(1)}cm（限 ${cheaper.maxH}cm）`);
      if (overH >= maxCm) {
        maxCm = overH;
        primaryDim = "height";
      }
    }
    if (overW > 0) {
      parts.push(`宽度超出 ${overW.toFixed(1)}cm（限 ${cheaper.maxW}cm）`);
      if (overW >= maxCm) {
        maxCm = overW;
        primaryDim = "width";
      }
    }
    if (overL > 0) {
      parts.push(`长度超出 ${overL.toFixed(1)}cm（限 ${cheaper.maxL}cm）`);
      if (overL >= maxCm) {
        maxCm = overL;
        primaryDim = "length";
      }
    }
    if (overG > 0) {
      parts.push(`毛重超出 ${overG}g（限 ${cheaper.maxWeightG}g）`);
      if (!primaryDim) primaryDim = "weight";
    }

    const candidate: SizeTierThresholdAlert = {
      targetTierCode: cheaper.code,
      targetTierLabel: cheaper.label,
      targetFee: cheaperFee,
      savingsAmount: savings,
      currency,
      currencySymbol,
      exceededDimension: primaryDim,
      exceededByCm: maxCm > 0 ? maxCm : undefined,
      exceededByG: overG > 0 ? overG : undefined,
      message: `距离「${cheaper.label}」仅${parts.join("且")}，压缩外包装即可每单省 ${currencySymbol}${savings.toFixed(2)}（FBA 从 ${currencySymbol}${currentFee.toFixed(2)} 降至 ${currencySymbol}${cheaperFee.toFixed(2)}）`,
    };

    // Prefer the highest-savings reachable target tier
    if (
      !thresholdAlert ||
      candidate.savingsAmount > thresholdAlert.savingsAmount
    ) {
      thresholdAlert = candidate;
    }
  }

  // Also check intra-tier weight-bracket compression (<= 30g over weight bracket in Small/Standard Parcel)
  if (!thresholdAlert && matched.usesVolumetric && billableWeightG > 150) {
    const brackets =
      matched.code === "SMALL_PARCEL"
        ? [150, 400, 900, 1400, 1900]
        : matched.code === "STANDARD_PARCEL"
        ? [150, 400, 900, 1400, 1900, 2900, 5900]
        : [];
    for (const limit of brackets) {
      const overG = billableWeightG - limit;
      if (overG > 0 && overG <= MAX_WEIGHT_TRIM_G) {
        const lowerFees = matched.calcFee(limit);
        const lowerFee = isDe ? lowerFees.de : lowerFees.uk;
        const savings = round2(currentFee - lowerFee);
        if (savings > 0.05) {
          thresholdAlert = {
            targetTierCode: matched.code,
            targetTierLabel: `${matched.label} (≤${limit}g 档)`,
            targetFee: lowerFee,
            savingsAmount: savings,
            currency,
            currencySymbol,
            exceededDimension: "weight",
            exceededByG: overG,
            message: `计费重（${billableWeightG}g）仅超出 ${limit}g 阶梯 ${overG}g，减重包材即可每单省 ${currencySymbol}${savings.toFixed(2)}`,
          };
          break;
        }
      }
    }
  }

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
    thresholdAlert,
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
