export interface FbaEstimateResult {
  tierLabel: string;
  tierEn: string;
  billableWeightG: number;
  ukFeeGbp: number;
  deFeeEur: number;
}

/**
 * 参照亚马逊英国站（GBP）与德国站（EUR）标准包裹分段计费规则（2025/2026 欧洲站 FBA 费率区间）
 * 自动按包装长×宽×高（cm）与重量（g）估算尾程配送费参考值。
 */
export function estimateUkDeFbaFees(params: {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightG: number;
}): FbaEstimateResult {
  const dims = [
    Math.max(0, Number(params.lengthCm) || 0),
    Math.max(0, Number(params.widthCm) || 0),
    Math.max(0, Number(params.heightCm) || 0),
  ].sort((a, b) => b - a); // [L, W, H] descending

  const [L, W, H] = dims;
  const actualG = Math.max(0, Number(params.weightG) || 0);
  // 欧洲/英国 FBA 体积重公式：L * W * H / 5000 (kg) -> * 1000 = g
  const dimWeightG = L > 0 && W > 0 && H > 0 ? Math.round((L * W * H) / 5) : 0;

  if (actualG <= 0 && dimWeightG <= 0) {
    return {
      tierLabel: "标准包裹（默认参考）",
      tierEn: "Standard Parcel",
      billableWeightG: 0,
      ukFeeGbp: 3.38,
      deFeeEur: 4.15,
    };
  }

  // 1. 信封件（Envelope: max 33 x 23 x 6 cm & actual <= 960g，按实重计费）
  const isLightEnvelope = L <= 33 && W <= 23 && H <= 2.5 && actualG <= 100;
  const isStdEnvelope = L <= 33 && W <= 23 && H <= 2.5 && actualG <= 460;
  const isLargeEnvelope = L <= 33 && W <= 23 && H <= 4 && actualG <= 960;
  const isExtraLargeEnvelope = L <= 33 && W <= 23 && H <= 6 && actualG <= 960;

  if (isLightEnvelope) {
    return {
      tierLabel: "轻型信封件",
      tierEn: "Light Envelope",
      billableWeightG: actualG,
      ukFeeGbp: 1.83,
      deFeeEur: 2.28,
    };
  }
  if (isStdEnvelope) {
    const uk = actualG <= 210 ? 2.02 : 2.18;
    const de = actualG <= 210 ? 2.52 : 2.75;
    return {
      tierLabel: "标准信封件",
      tierEn: "Standard Envelope",
      billableWeightG: actualG,
      ukFeeGbp: uk,
      deFeeEur: de,
    };
  }
  if (isLargeEnvelope || isExtraLargeEnvelope) {
    const uk = actualG <= 460 ? 2.45 : 2.72;
    const de = actualG <= 460 ? 3.05 : 3.42;
    return {
      tierLabel: isLargeEnvelope ? "大号信封件" : "超大号信封件",
      tierEn: isLargeEnvelope ? "Large Envelope" : "Extra-Large Envelope",
      billableWeightG: actualG,
      ukFeeGbp: uk,
      deFeeEur: de,
    };
  }

  // 包裹类取实重与体积重较大者
  const billableG = Math.max(actualG, dimWeightG);

  // 2. 小号包裹（Small Parcel: <= 35 x 25 x 12 cm & <= 3900g）
  const isSmallParcel = L <= 35 && W <= 25 && H <= 12 && actualG <= 3900;
  if (isSmallParcel) {
    let uk = 3.05;
    let de = 3.75;
    if (billableG <= 150) {
      uk = 2.85;
      de = 3.45;
    } else if (billableG <= 400) {
      uk = 3.05;
      de = 3.75;
    } else if (billableG <= 900) {
      uk = 3.32;
      de = 4.10;
    } else if (billableG <= 1400) {
      uk = 3.55;
      de = 4.45;
    } else if (billableG <= 1900) {
      uk = 3.85;
      de = 4.85;
    } else {
      uk = 4.35;
      de = 5.45;
    }
    return {
      tierLabel: "小号包裹",
      tierEn: "Small Parcel",
      billableWeightG: billableG,
      ukFeeGbp: uk,
      deFeeEur: de,
    };
  }

  // 3. 标准包裹（Standard Parcel: <= 45 x 34 x 26 cm & <= 11900g）
  const isStandardParcel = L <= 45 && W <= 34 && H <= 26 && actualG <= 11900;
  if (isStandardParcel) {
    let uk = 3.65;
    let de = 4.65;
    if (billableG <= 150) {
      uk = 3.05;
      de = 3.85;
    } else if (billableG <= 400) {
      uk = 3.38;
      de = 4.25;
    } else if (billableG <= 900) {
      uk = 3.65;
      de = 4.65;
    } else if (billableG <= 1400) {
      uk = 4.15;
      de = 5.25;
    } else if (billableG <= 1900) {
      uk = 4.55;
      de = 5.75;
    } else if (billableG <= 2900) {
      uk = 5.15;
      de = 6.45;
    } else if (billableG <= 5900) {
      uk = 5.95;
      de = 7.35;
    } else {
      uk = 6.95;
      de = 8.65;
    }
    return {
      tierLabel: "标准包裹",
      tierEn: "Standard Parcel",
      billableWeightG: billableG,
      ukFeeGbp: uk,
      deFeeEur: de,
    };
  }

  // 4. 大件包裹（Oversize）
  const extraKg = Math.max(0, Math.ceil((billableG - 1760) / 1000));
  const uk = Math.round((7.45 + extraKg * 0.55) * 100) / 100;
  const de = Math.round((9.15 + extraKg * 0.65) * 100) / 100;

  return {
    tierLabel: "大件超规件",
    tierEn: "Oversize",
    billableWeightG: billableG,
    ukFeeGbp: uk,
    deFeeEur: de,
  };
}
