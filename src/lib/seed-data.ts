import {
  evaluateResearch,
  type EvaluationResult,
  type ResearchFormInput,
} from "./evaluation";

export function buildEvaluationSummaryDbFields(evaluation: EvaluationResult) {
  return {
    totalScore: evaluation.totalScore,
    grade: evaluation.grade,
    estimatedMarginPct: evaluation.profit.effectiveMarginPct,
    ukMarginPct: evaluation.profit.uk.marginPct,
    deMarginPct: evaluation.profit.de.marginPct,
    ukNetProfitRmb: evaluation.profit.uk.netProfitRmb,
    deNetProfitRmb: evaluation.profit.de.netProfitRmb,
    competitorCount: evaluation.onsite.sampleCount,
    top3MonopolyPct: evaluation.onsite.top3MonopolyPct,
    isVetoed: evaluation.isVetoed,
    vetoReasons: JSON.stringify(evaluation.vetoReasons),
  };
}

function toNonNegativeNumber(val: unknown, fallback: number): number {
  if (val === undefined || val === null || val === "") return fallback;
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, n);
}

function toPositiveNumber(val: unknown, fallback: number): number {
  if (val === undefined || val === null || val === "") return fallback;
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return n;
}

export function prepareResearchPersistenceData(
  input: ResearchFormInput,
  options?: { isDemo?: boolean }
) {
  const normalizedInput: ResearchFormInput = {
    ...input,
    sourcingUrl: (input.sourcingUrl || "").trim(),
    purchasePriceRmb: toNonNegativeNumber(input.purchasePriceRmb, 0),
    packagingCostRmb: toNonNegativeNumber(input.packagingCostRmb, 2.5),
    qcLaborCostRmb: toNonNegativeNumber(input.qcLaborCostRmb, 1.2),
    lengthCm: toNonNegativeNumber(input.lengthCm, 0),
    widthCm: toNonNegativeNumber(input.widthCm, 0),
    heightCm: toNonNegativeNumber(input.heightCm, 0),
    weightG: toNonNegativeNumber(input.weightG, 0),
    shippingRateRmbPerKg: toNonNegativeNumber(input.shippingRateRmbPerKg, 18),
    airFreightRateRmbPerKg: toPositiveNumber(input.airFreightRateRmbPerKg, 48),
    strategyTrack:
      input.strategyTrack === "AIR_FAST_TRACK"
        ? "AIR_FAST_TRACK"
        : "SEA_LONG_TERM",
    airFreightPricePerKg: toPositiveNumber(input.airFreightPricePerKg, 58),
    eventWindowDays: Math.max(
      5,
      Math.round(toPositiveNumber(input.eventWindowDays, 45))
    ),
    packingSecondsPerUnit: Math.max(
      5,
      Math.round(toPositiveNumber(input.packingSecondsPerUnit, 60))
    ),
    ukReturnRatePct: toNonNegativeNumber(input.ukReturnRatePct, 5),
    deReturnRatePct: toNonNegativeNumber(input.deReturnRatePct, 10),
    usValidated: Boolean(input.usValidated),
    usTrendSummary: (input.usTrendSummary || "").trim(),
    trendFiveYearClass:
      input.trendFiveYearClass || input.trendData?.analysis?.fiveYearClass || "",
    complianceVacuumFlag: Boolean(input.complianceVacuumFlag),
    peakSeasonStartDate: (input.peakSeasonStartDate || "").trim(),
    supplierLeadTimeDays: Math.max(
      1,
      Math.round(toPositiveNumber(input.supplierLeadTimeDays, 7))
    ),
    ukTargetPriceGbp: toNonNegativeNumber(input.ukTargetPriceGbp, 0),
    ukExchangeRate: toPositiveNumber(input.ukExchangeRate, 9.2),
    deTargetPriceEur: toNonNegativeNumber(input.deTargetPriceEur, 0),
    deExchangeRate: toPositiveNumber(input.deExchangeRate, 7.8),
    commissionRate: toNonNegativeNumber(input.commissionRate, 15),
    ukFbaFeeGbp: toNonNegativeNumber(input.ukFbaFeeGbp, 0),
    deFbaFeeEur: toNonNegativeNumber(input.deFbaFeeEur, 0),
    fbaFeeAutoSync: Boolean(input.fbaFeeAutoSync),
    adRate: toNonNegativeNumber(input.adRate, 12),
  };

  const evaluation = evaluateResearch(normalizedInput);
  return {
    evaluation,
    dbFields: {
      ...(options?.isDemo !== undefined ? { isDemo: options.isDemo } : {}),
      name: normalizedInput.name.trim(),
      imageUrl: (normalizedInput.imageUrl || "").trim(),
      targetSite: normalizedInput.targetSite,
      status: normalizedInput.status,
      dataOrigin: (normalizedInput.dataOrigin || "手动调研").trim(),
      fbaSizeTier: (normalizedInput.fbaSizeTier || "").trim(),
      ukKeyword: (normalizedInput.ukKeyword || "").trim(),
      deKeyword: (normalizedInput.deKeyword || "").trim(),
      trendStatus: normalizedInput.trendStatus,
      peakMonths: (normalizedInput.peakMonths || "").trim(),
      daysToPeak:
        normalizedInput.daysToPeak === null ||
        normalizedInput.daysToPeak === undefined ||
        Number.isNaN(Number(normalizedInput.daysToPeak))
          ? null
          : Math.round(Number(normalizedInput.daysToPeak)),
      offsiteSources: JSON.stringify(normalizedInput.offsiteSources ?? []),
      offsiteMaxPriceGbp:
        normalizedInput.offsiteMaxPriceGbp === null ||
        normalizedInput.offsiteMaxPriceGbp === undefined ||
        Number.isNaN(Number(normalizedInput.offsiteMaxPriceGbp))
          ? null
          : Number(normalizedInput.offsiteMaxPriceGbp),
      offsiteMaxPriceEur:
        normalizedInput.offsiteMaxPriceEur === null ||
        normalizedInput.offsiteMaxPriceEur === undefined ||
        Number.isNaN(Number(normalizedInput.offsiteMaxPriceEur))
          ? null
          : Number(normalizedInput.offsiteMaxPriceEur),
      offsiteNotes: normalizedInput.offsiteNotes || "",
      trendDataJson: normalizedInput.trendData
        ? JSON.stringify(normalizedInput.trendData)
        : "",
      trendFiveYearClass: normalizedInput.trendFiveYearClass || "",
      ukReturnRatePct: normalizedInput.ukReturnRatePct ?? 5,
      deReturnRatePct: normalizedInput.deReturnRatePct ?? 10,
      usValidated: Boolean(normalizedInput.usValidated),
      usTrendSummary: normalizedInput.usTrendSummary || "",
      complianceVacuumFlag: Boolean(normalizedInput.complianceVacuumFlag),
      painPoints: normalizedInput.painPoints || "",
      vocRawReviewsText: normalizedInput.vocRawReviewsText || "",
      aiMarketSummary: normalizedInput.aiMarketSummary || "",
      aiPackagingAdviceJson: JSON.stringify(
        Array.isArray(normalizedInput.aiPackagingAdvice)
          ? normalizedInput.aiPackagingAdvice
          : []
      ),
      aiCompliancePrecheckJson: JSON.stringify(
        Array.isArray(normalizedInput.aiCompliancePrecheck)
          ? normalizedInput.aiCompliancePrecheck
          : []
      ),
      aiBundleSchemesJson: normalizedInput.aiBundleAnalysis
        ? JSON.stringify(normalizedInput.aiBundleAnalysis)
        : "[]",
      sourcingUrl: normalizedInput.sourcingUrl || "",
      purchasePriceRmb: normalizedInput.purchasePriceRmb,
      packagingCostRmb: normalizedInput.packagingCostRmb,
      qcLaborCostRmb: normalizedInput.qcLaborCostRmb ?? 1.2,
      lengthCm: normalizedInput.lengthCm,
      widthCm: normalizedInput.widthCm,
      heightCm: normalizedInput.heightCm,
      weightG: normalizedInput.weightG,
      shippingRateRmbPerKg: normalizedInput.shippingRateRmbPerKg,
      airFreightRateRmbPerKg: normalizedInput.airFreightRateRmbPerKg ?? 48,
      strategyTrack: normalizedInput.strategyTrack ?? "SEA_LONG_TERM",
      airFreightPricePerKg: normalizedInput.airFreightPricePerKg ?? 58,
      eventWindowDays: normalizedInput.eventWindowDays ?? 45,
      packingSecondsPerUnit: normalizedInput.packingSecondsPerUnit ?? 60,
      peakSeasonStartDate: normalizedInput.peakSeasonStartDate || "",
      supplierLeadTimeDays: normalizedInput.supplierLeadTimeDays ?? 7,
      ukTargetPriceGbp: normalizedInput.ukTargetPriceGbp,
      ukExchangeRate: normalizedInput.ukExchangeRate,
      deTargetPriceEur: normalizedInput.deTargetPriceEur,
      deExchangeRate: normalizedInput.deExchangeRate,
      commissionRate: normalizedInput.commissionRate,
      ukFbaFeeGbp: normalizedInput.ukFbaFeeGbp,
      deFbaFeeEur: normalizedInput.deFbaFeeEur,
      fbaFeeAutoSync: normalizedInput.fbaFeeAutoSync,
      adRate: normalizedInput.adRate,
      attrHasBattery: Boolean(normalizedInput.attrHasBattery),
      attrFoodOrChild: Boolean(normalizedInput.attrFoodOrChild),
      attrHasBrandOrDesign: Boolean(normalizedInput.attrHasBrandOrDesign),
      patentChecked: Boolean(normalizedInput.patentChecked),
      ukcaChecked: Boolean(normalizedInput.ukcaChecked),
      ceEprChecked: Boolean(normalizedInput.ceEprChecked),
      ...buildEvaluationSummaryDbFields(evaluation),
    },
  };
}
