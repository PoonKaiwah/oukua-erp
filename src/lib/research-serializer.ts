import type {
  Competitor,
  CompetitorSnapshot,
  Product,
  ProductResearch,
} from "@prisma/client";
import {
  evaluateResearch,
  type AiPackagingAdviceItem,
  type BundleAnalysisPayload,
  type CalibrationPrior,
  type CompetitorInput,
  type CompliancePrecheckItem,
  type EvaluationResult,
  type ResearchFormInput,
  type ResearchStatus,
  type StrategyTrack,
  type TargetSite,
  type TrendStatus,
} from "./evaluation";
import { safeParseTrendDataset, type FiveYearCycleClass } from "./trends";
import { resolveLaunchDateAndDays } from "./listing-date-utils";

export type ResearchWithRelations = ProductResearch & {
  competitors: Competitor[];
  product: Product | null;
  snapshots?: CompetitorSnapshot[];
};

export interface SerializedResearch extends ResearchFormInput {
  id: string;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  evaluation: EvaluationResult;
  product: {
    id: string;
    sku: string;
    localSku: string;
    status: string;
    createdAt: string;
  } | null;
}

export function safeJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function safeJsonTypedArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function serializeResearch(
  record: ResearchWithRelations
): SerializedResearch {
  return serializeResearchWithPriors(record);
}

export function serializeResearchWithPriors(
  record: ResearchWithRelations,
  options?: {
    calibrationPriors?: {
      uk?: CalibrationPrior | null;
      de?: CalibrationPrior | null;
    };
  }
): SerializedResearch {
  const competitors: CompetitorInput[] = record.competitors.map((c) => {
    const dateInfo = resolveLaunchDateAndDays({
      listingDate: c.listingDate,
      daysSinceLaunch: c.daysSinceLaunch,
    });
    return {
      id: c.id,
      site: c.site,
      asin: c.asin,
      brand: c.brand,
      title: c.title,
      imageUrl: c.imageUrl || "",
      price: c.price,
      currency: c.currency,
      monthlySales: c.monthlySales,
      reviewsCount: c.reviewsCount,
      rating: c.rating,
      sellersCount: Math.max(1, c.sellersCount ?? 1),
      fbaFee: c.fbaFee,
      weightG: c.weightG,
      lengthCm: c.lengthCm,
      widthCm: c.widthCm,
      heightCm: c.heightCm,
      listingDate: dateInfo.listingDate,
      daysSinceLaunch: dateInfo.daysSinceLaunch,
      subCategory: c.subCategory || "",
      bsrRank: c.bsrRank ?? null,
      salesGrowthRatePct: c.salesGrowthRatePct ?? null,
      sizeTier: c.sizeTier || "",
      cycleType: c.cycleType || "",
      cycleBadge: c.cycleBadge || "",
      monthlyNewReviews: c.monthlyNewReviews ?? 0,
      variationCount: c.variationCount ?? 1,
      sellerOrigin: c.sellerOrigin || "",
      listingBadges: safeJsonArray(c.listingBadges || "[]"),
      bulletPoints: c.bulletPoints || "",
      techSpecs: c.techSpecs || "",
      criticalReviews: safeJsonArray(c.criticalReviewsJson || "[]"),
    };
  });

  const formInput: ResearchFormInput = {
    id: record.id,
    name: record.name,
    imageUrl: record.imageUrl,
    targetSite: (record.targetSite as TargetSite) || "UK_DE",
    status: (record.status as ResearchStatus) || "RESEARCHING",
    dataOrigin: record.dataOrigin || "手动调研",
    fbaSizeTier: record.fbaSizeTier || "",
    ukKeyword: record.ukKeyword,
    deKeyword: record.deKeyword,
    trendStatus: (record.trendStatus as TrendStatus) || "STEADY",
    peakMonths: record.peakMonths,
    daysToPeak: record.daysToPeak,
    offsiteSources: safeJsonArray(record.offsiteSources),
    offsiteMaxPriceGbp: record.offsiteMaxPriceGbp,
    offsiteMaxPriceEur: record.offsiteMaxPriceEur,
    offsiteNotes: record.offsiteNotes,
    trendData: safeParseTrendDataset(record.trendDataJson),
    trendFiveYearClass: (record.trendFiveYearClass as FiveYearCycleClass) || "",
    ukReturnRatePct: record.ukReturnRatePct ?? 5,
    deReturnRatePct: record.deReturnRatePct ?? 10,
    usValidated: Boolean(record.usValidated),
    usTrendSummary: record.usTrendSummary || "",
    complianceVacuumFlag: Boolean(record.complianceVacuumFlag),
    painPoints: record.painPoints,
    vocRawReviewsText: record.vocRawReviewsText || "",
    aiMarketSummary: record.aiMarketSummary || "",
    aiPackagingAdvice: safeJsonTypedArray<AiPackagingAdviceItem>(
      record.aiPackagingAdviceJson
    ),
    aiCompliancePrecheck: safeJsonTypedArray<CompliancePrecheckItem>(
      record.aiCompliancePrecheckJson
    ),
    aiBundleAnalysis: (() => {
      try {
        const parsed = JSON.parse(record.aiBundleSchemesJson || "null");
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          return parsed as BundleAnalysisPayload;
        }
      } catch {}
      return null;
    })(),
    competitors,
    sourcingUrl: record.sourcingUrl || "",
    purchasePriceRmb: record.purchasePriceRmb,
    packagingCostRmb: record.packagingCostRmb,
    qcLaborCostRmb: record.qcLaborCostRmb ?? 1.2,
    lengthCm: record.lengthCm,
    widthCm: record.widthCm,
    heightCm: record.heightCm,
    weightG: record.weightG,
    shippingRateRmbPerKg: record.shippingRateRmbPerKg,
    airFreightRateRmbPerKg: record.airFreightRateRmbPerKg ?? 48,
    strategyTrack:
      record.strategyTrack === "AIR_FAST_TRACK"
        ? ("AIR_FAST_TRACK" as StrategyTrack)
        : ("SEA_LONG_TERM" as StrategyTrack),
    airFreightPricePerKg: record.airFreightPricePerKg ?? 58,
    eventWindowDays: record.eventWindowDays ?? 45,
    packingSecondsPerUnit: record.packingSecondsPerUnit ?? 60,
    snapshots: Array.isArray(record.snapshots)
      ? record.snapshots.map((s) => ({
          id: s.id,
          site: s.site,
          cleanCount: s.cleanCount,
          medianPrice: s.medianPrice,
          p25Price: s.p25Price,
          medianReviews: s.medianReviews,
          recent90dCount: s.recent90dCount,
          cnSellerRatioPct: s.cnSellerRatioPct,
          avgMonthlyNewReviews: s.avgMonthlyNewReviews,
          createdAt: s.createdAt.toISOString(),
        }))
      : undefined,
    calibrationPriors: options?.calibrationPriors,
    peakSeasonStartDate: record.peakSeasonStartDate || "",
    supplierLeadTimeDays: record.supplierLeadTimeDays ?? 7,
    ukTargetPriceGbp: record.ukTargetPriceGbp,
    ukExchangeRate: record.ukExchangeRate,
    deTargetPriceEur: record.deTargetPriceEur,
    deExchangeRate: record.deExchangeRate,
    commissionRate: record.commissionRate,
    ukFbaFeeGbp: record.ukFbaFeeGbp,
    deFbaFeeEur: record.deFbaFeeEur,
    fbaFeeAutoSync: record.fbaFeeAutoSync,
    adRate: record.adRate,
    attrHasBattery: record.attrHasBattery,
    attrFoodOrChild: record.attrFoodOrChild,
    attrHasBrandOrDesign: record.attrHasBrandOrDesign,
    patentChecked: record.patentChecked,
    ukcaChecked: record.ukcaChecked,
    ceEprChecked: record.ceEprChecked,
  };

  const evaluation = evaluateResearch(formInput);

  return {
    ...formInput,
    id: record.id,
    isDemo: record.isDemo,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    evaluation,
    product: record.product
      ? {
          id: record.product.id,
          sku: record.product.localSku,
          localSku: record.product.localSku,
          status: record.product.status,
          createdAt: record.product.createdAt.toISOString(),
        }
      : null,
  };
}
