import { getAmazonSizeTier } from "./fba-size-tier";

export interface FbaEstimateResult {
  tierLabel: string;
  tierEn: string;
  billableWeightG: number;
  ukFeeGbp: number;
  deFeeEur: number;
}

/**
 * 薄封装转发至单一真源 `getAmazonSizeTier`（src/lib/fba-size-tier.ts），
 * 保持历史调用签名兼容并确保全站 FBA 分段与运费估算 100% 一致。
 */
export function estimateUkDeFbaFees(params: {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightG: number;
}): FbaEstimateResult {
  const tier = getAmazonSizeTier(
    "UK",
    Number(params.lengthCm) || 0,
    Number(params.widthCm) || 0,
    Number(params.heightCm) || 0,
    Number(params.weightG) || 0
  );

  if (!tier) {
    return {
      tierLabel: "标准包裹（默认参考）",
      tierEn: "Standard Parcel",
      billableWeightG: 0,
      ukFeeGbp: 3.38,
      deFeeEur: 4.25,
    };
  }

  return {
    tierLabel: tier.tierLabel,
    tierEn: tier.tierEn,
    billableWeightG: tier.billableWeightG,
    ukFeeGbp: tier.ukFeeGbp,
    deFeeEur: tier.deFeeEur,
  };
}
