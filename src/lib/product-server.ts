import type {
  Competitor,
  ComplianceChecklist,
  MarketplaceMapping,
  PackagingBomItem,
  Prisma,
  Product,
  ProductResearch,
} from "@prisma/client";
import { prisma } from "./prisma";
import { build1688SearchUrl } from "./sourcing";
import { serializeResearch } from "./research-serializer";
import {
  analyzeFbaSizeAndThreshold,
  calculate3ScenarioProfitMatrix,
  DEFAULT_PRODUCT_COMPLIANCE_TEMPLATES,
  type RequirementKind,
} from "./erp-rules-engine";
import {
  calculateLogisticsWeights,
  normalizeListingStatus,
  normalizeMarketplace,
  normalizeProductStatus,
  parseComplianceFlags,
  type ComplianceFlag,
  type ComplianceStatus,
  type SerializedComplianceItem,
  type SerializedMapping,
  type SerializedPackagingBomItem,
  type SerializedProduct,
  type SerializedQuantDecisionSummary,
} from "./product-types";

export const PRODUCT_FULL_INCLUDE = {
  mappings: {
    orderBy: [{ marketplace: "asc" }, { createdAt: "asc" }],
  },
  packagingBomItems: {
    orderBy: [{ createdAt: "asc" }],
  },
  complianceChecklists: {
    orderBy: [{ marketplace: "asc" }, { createdAt: "asc" }],
  },
  selection: {
    include: {
      competitors: true,
    },
  },
} satisfies Prisma.ProductInclude;

export type ProductWithRelations = Product & {
  mappings: MarketplaceMapping[];
  packagingBomItems?: PackagingBomItem[];
  complianceChecklists?: ComplianceChecklist[];
  selection?: (ProductResearch & { competitors?: Competitor[] }) | null;
};

function buildSelectionQuantSummary(
  selection: ProductResearch & { competitors?: Competitor[] }
): SerializedQuantDecisionSummary | null {
  try {
    const serialized = serializeResearch({
      ...selection,
      competitors: selection.competitors ?? [],
      product: null,
    });
    const ev = serialized.evaluation;
    const q = ev.quantDecision;
    const primary =
      selection.targetSite === "DE"
        ? q.de
        : selection.targetSite === "UK"
        ? q.uk
        : q.portfolioRecommendation.bestPlanKey === "DE_ONLY"
        ? q.de
        : q.uk;

    const dataConfidencePct =
      selection.targetSite === "DE"
        ? q.de.cleanResult.dataConfidencePct
        : selection.targetSite === "UK"
        ? q.uk.cleanResult.dataConfidencePct
        : Math.max(
            q.uk.cleanResult.dataConfidencePct,
            q.de.cleanResult.dataConfidencePct
          );

    return {
      verdict: q.overallVerdict,
      verdictLabel: q.overallVerdictLabel,
      strategyTrack: q.strategyTrack,
      strategyBadge: ev.strategyBadge,
      ukVerdict: q.uk.verdict,
      deVerdict: q.de.verdict,
      profitProbabilityPct: primary.monteCarlo.profitProbabilityPct,
      annualizedRoicPct: primary.cashflow.annualizedRoicPct,
      peakCashTroughRmb: primary.cashflow.peakCashTroughRmb,
      marginAtAnchorPct: primary.marginAtAnchorPct,
      dataConfidencePct,
    };
  } catch {
    return null;
  }
}

export function serializeMapping(row: MarketplaceMapping): SerializedMapping {
  const mp = normalizeMarketplace(row.marketplace) ?? "UK";
  return {
    id: row.id,
    productId: row.productId,
    marketplace: mp,
    storeName: row.storeName || "默认主店铺",
    msku: row.msku,
    fnsku: row.fnsku ?? "",
    asin: row.asin ?? "",
    sellingPrice:
      typeof row.sellingPrice === "number" && Number.isFinite(row.sellingPrice)
        ? row.sellingPrice
        : null,
    listingStatus: normalizeListingStatus(row.listingStatus),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function serializeBomItem(
  row: PackagingBomItem
): SerializedPackagingBomItem {
  const qty = Math.max(0, Number(row.quantityPerUnit) || 0);
  const price = Math.max(0, Number(row.unitPriceRmb) || 0);
  return {
    id: row.id,
    productId: row.productId,
    materialName: row.materialName,
    specNote: row.specNote ?? "",
    quantityPerUnit: qty,
    unitPriceRmb: price,
    subtotalRmb: Math.round(qty * price * 100) / 100,
    supplierNote: row.supplierNote ?? "",
  };
}

function normalizeComplianceStatus(raw: string): ComplianceStatus {
  const s = String(raw || "").toUpperCase();
  if (
    s === "PENDING" ||
    s === "IN_PROGRESS" ||
    s === "COMPLETED" ||
    s === "NOT_APPLICABLE"
  ) {
    return s;
  }
  return "PENDING";
}

export function serializeComplianceItem(
  row: ComplianceChecklist
): SerializedComplianceItem {
  const mp =
    row.marketplace === "UK" || row.marketplace === "DE"
      ? row.marketplace
      : "BOTH";
  const reqType: RequirementKind =
    row.requirementType === "AI_SUGGESTED" ? "AI_SUGGESTED" : "STATUTORY";
  return {
    id: row.id,
    productId: row.productId,
    marketplace: mp,
    itemCode: row.itemCode,
    title: row.title,
    requirementType: reqType,
    status: normalizeComplianceStatus(row.status),
    evidenceNote: row.evidenceNote ?? "",
    evidenceFileUrl: row.evidenceFileUrl ?? "",
  };
}

export function serializeProduct(row: ProductWithRelations): SerializedProduct {
  const mappings = (row.mappings ?? []).map(serializeMapping);
  const packagingBomItems = (row.packagingBomItems ?? []).map(serializeBomItem);
  const packagingBomTotalRmb =
    Math.round(
      packagingBomItems.reduce((sum, i) => sum + i.subtotalRmb, 0) * 100
    ) / 100;
  const complianceChecklists = (row.complianceChecklists ?? []).map(
    serializeComplianceItem
  );

  const fbaAnalysis = analyzeFbaSizeAndThreshold({
    lengthCm: row.packageLengthCm,
    widthCm: row.packageWidthCm,
    heightCm: row.packageHeightCm,
    grossWeightG: row.grossWeightG,
  });

  // Resolve effective UK/DE selling price: prefer explicit mapping sellingPrice, fallback to product target price
  const ukMapPrice =
    mappings.find((m) => m.marketplace === "UK" && (m.sellingPrice ?? 0) > 0)
      ?.sellingPrice ?? null;
  const deMapPrice =
    mappings.find((m) => m.marketplace === "DE" && (m.sellingPrice ?? 0) > 0)
      ?.sellingPrice ?? null;

  const ukSellingPriceGbp = ukMapPrice ?? row.ukSellingPriceGbp ?? null;
  const deSellingPriceEur = deMapPrice ?? row.deSellingPriceEur ?? null;

  // Head freight: use stored estimatedHeadFreight or deterministic estimate from chargeableWeightKg * 18 RMB/kg
  const headFreightRmb =
    row.estimatedHeadFreight !== null && row.estimatedHeadFreight !== undefined
      ? row.estimatedHeadFreight
      : fbaAnalysis.chargeableWeightKg > 0
      ? Math.round(fbaAnalysis.chargeableWeightKg * 18 * 100) / 100
      : 0;

  const profitStress = calculate3ScenarioProfitMatrix({
    purchasePriceRmb: row.defaultPurchasePrice,
    packagingBomRmb: packagingBomTotalRmb,
    qcLaborRmb: row.qcLaborCostRmb ?? 1.2,
    headFreightRmb,
    ukSellingPriceGbp: ukSellingPriceGbp ?? 22.99,
    deSellingPriceEur: deSellingPriceEur ?? 25.99,
    ukFbaFeeGbp: fbaAnalysis.ukFeeGbp,
    deFbaFeeEur: fbaAnalysis.deFeeEur,
  });

  return {
    id: row.id,
    localSku: row.localSku,
    selectionId: row.selectionId ?? null,
    selection: row.selection
      ? {
          id: row.selection.id,
          name: row.selection.name,
          targetSite: row.selection.targetSite,
          status: row.selection.status,
          quantDecision: buildSelectionQuantSummary(row.selection),
        }
      : null,
    nameCn: row.nameCn,
    nameEn: row.nameEn ?? "",
    imageUrl: row.imageUrl ?? "",
    status: normalizeProductStatus(row.status),
    netWeightG: row.netWeightG ?? null,
    packageLengthCm: row.packageLengthCm ?? null,
    packageWidthCm: row.packageWidthCm ?? null,
    packageHeightCm: row.packageHeightCm ?? null,
    grossWeightG: row.grossWeightG ?? null,
    packagingNote: row.packagingNote ?? "",
    fnskuFileUrl: row.fnskuFileUrl ?? "",
    sourcingUrl: row.sourcingUrl ?? "",
    defaultPurchasePrice: row.defaultPurchasePrice ?? null,
    moq: row.moq ?? null,
    estimatedHeadFreight: row.estimatedHeadFreight ?? null,
    qcLaborCostRmb: row.qcLaborCostRmb ?? 1.2,
    supplierLeadTimeDays: row.supplierLeadTimeDays ?? 7,
    peakSeasonStartDate: row.peakSeasonStartDate ?? "",
    ukSellingPriceGbp,
    deSellingPriceEur,
    ukFbaStock: row.ukFbaStock ?? 0,
    deFbaStock: row.deFbaStock ?? 0,
    ukDailySales: row.ukDailySales ?? 0,
    deDailySales: row.deDailySales ?? 0,
    customsNameCn: row.customsNameCn ?? "",
    customsNameEn: row.customsNameEn ?? "",
    hsCode: row.hsCode ?? "",
    declaredValueUsd: row.declaredValueUsd ?? null,
    complianceFlags: parseComplianceFlags(row.complianceFlags),
    keywordsUk: row.keywordsUk ?? "",
    keywordsDe: row.keywordsDe ?? "",
    painPointsNote: row.painPointsNote ?? "",
    mappings,
    packagingBomItems,
    packagingBomTotalRmb,
    complianceChecklists,
    fbaAnalysis,
    profitStress,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function normalizeLocalSkuCode(raw: string): string {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "-")
    .replace(/[^A-Z0-9._-]/g, "");
}

export async function generateNextLocalSku(
  hintTargetSite?: string,
  tx: Prisma.TransactionClient | typeof prisma = prisma
): Promise<string> {
  const prefix =
    hintTargetSite === "UK"
      ? "UK"
      : hintTargetSite === "DE"
      ? "DE"
      : "HOME";

  const count = await tx.product.count();
  let seq = count + 1;
  for (let i = 0; i < 500; i += 1) {
    const candidate = `${prefix}-${String(seq).padStart(3, "0")}`;
    const existing = await tx.product.findUnique({
      where: { localSku: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
    seq += 1;
  }
  return `${prefix}-${Date.now().toString().slice(-5)}`;
}

export function extractComplianceFlagsFromResearch(
  research: Pick<
    ProductResearch,
    "ukcaChecked" | "ceEprChecked" | "attrHasBattery"
  >
): ComplianceFlag[] {
  const flags = new Set<ComplianceFlag>();
  if (research.ukcaChecked) {
    flags.add("UKCA");
  }
  if (research.ceEprChecked) {
    flags.add("CE");
    flags.add("DE_PACKAGING_LUCID");
    flags.add("EU_UK_REP");
  }
  if (research.attrHasBattery) {
    flags.add("BATTERY");
    flags.add("WEEE");
  }
  return Array.from(flags);
}

/**
 * Initialize default statutory UK/DE ComplianceChecklist entries for a product (idempotent).
 */
export async function ensureDefaultComplianceChecklists(
  productId: string,
  precheckedFlags: ComplianceFlag[] = []
): Promise<void> {
  const existingCount = await prisma.complianceChecklist.count({
    where: { productId },
  });
  if (existingCount > 0) return;

  const flagSet = new Set(precheckedFlags);
  await prisma.$transaction(
    DEFAULT_PRODUCT_COMPLIANCE_TEMPLATES.map((tpl) => {
      const completed =
        (tpl.itemCode === "UKCA" && flagSet.has("UKCA")) ||
        (tpl.itemCode === "DE_CE" && flagSet.has("CE")) ||
        (tpl.itemCode === "DE_VERPACKG" && flagSet.has("DE_PACKAGING_LUCID")) ||
        (tpl.itemCode === "DE_WEEE" && flagSet.has("WEEE")) ||
        ((tpl.itemCode === "EU_REP" || tpl.itemCode === "UK_REP") &&
          flagSet.has("EU_UK_REP"));

      return prisma.complianceChecklist.upsert({
        where: {
          productId_marketplace_itemCode: {
            productId,
            marketplace: tpl.marketplace,
            itemCode: tpl.itemCode,
          },
        },
        create: {
          productId,
          marketplace: tpl.marketplace,
          itemCode: tpl.itemCode,
          title: tpl.title,
          requirementType: tpl.requirementType,
          status: completed ? "COMPLETED" : "PENDING",
        },
        update: {},
      });
    })
  );
}

/**
 * Build initial Product create payload inheriting ALL structured data from a ProductResearch record:
 * dimensions/weight, 1688 sourcing link, peak season deadline & lead time (for Sea Freight tab),
 * initial PackagingBomItem matching estimated packaging cost, AI packaging micro-innovations,
 * and structured UK/DE ComplianceChecklist strictly separating STATUTORY vs AI_SUGGESTED.
 */
export function buildProductPayloadFromResearch(
  research: ProductResearch,
  localSku: string
): Prisma.ProductCreateInput {
  const weights = calculateLogisticsWeights({
    grossWeightG: research.weightG,
    packageLengthCm: research.lengthCm,
    packageWidthCm: research.widthCm,
    packageHeightCm: research.heightCm,
  });
  const shippingRate = Math.max(0, Number(research.shippingRateRmbPerKg) || 18);
  const estimatedHeadFreight =
    weights.chargeableWeightG > 0
      ? Math.round((weights.chargeableWeightG / 1000) * shippingRate * 100) / 100
      : null;

  const complianceFlags = extractComplianceFlagsFromResearch(research);
  const flagSet = new Set(complianceFlags);
  const posFloat = (n: number | null | undefined) =>
    typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;

  // Parse AI packaging micro-innovations saved during selection research
  let aiPackagingList: Array<{
    title?: string;
    action?: string;
    bomSuggestion?: string;
  }> = [];
  try {
    const parsed = JSON.parse(research.aiPackagingAdviceJson || "[]");
    if (Array.isArray(parsed)) aiPackagingList = parsed;
  } catch {
    aiPackagingList = [];
  }

  // Parse AI + Statutory compliance precheck saved during selection research
  let precheckItems: Array<{
    itemCode?: string;
    marketplace?: string;
    title?: string;
    reason?: string;
    requirementType?: string;
  }> = [];
  try {
    const parsed = JSON.parse(research.aiCompliancePrecheckJson || "[]");
    if (Array.isArray(parsed)) precheckItems = parsed;
  } catch {
    precheckItems = [];
  }

  const packagingNoteLines: string[] = [];
  if (research.packagingCostRmb > 0) {
    packagingNoteLines.push(
      `【选品包材预算】¥${research.packagingCostRmb.toFixed(2)}/件（已自动生成初始包材 BOM 项，可在商品中心拆细）`
    );
  }
  if (aiPackagingList.length > 0) {
    packagingNoteLines.push("【选品期国内自包装微创新建议（AI_SUGGESTED）】");
    aiPackagingList.forEach((item, idx) => {
      if (!item?.title) return;
      packagingNoteLines.push(
        `${idx + 1}. ${item.title}：${item.action || ""}${
          item.bomSuggestion ? `（推荐包材：${item.bomSuggestion}）` : ""
        }`
      );
    });
  }

  const painPointsParts: string[] = [];
  if (research.aiMarketSummary?.trim()) {
    painPointsParts.push(`【选品市场与 VOC 评估】${research.aiMarketSummary.trim()}`);
  }
  if (research.painPoints?.trim()) {
    painPointsParts.push(research.painPoints.trim());
  }

  // Merge default statutory UK/DE compliance templates + selection precheck items (deduped by marketplace:itemCode)
  const checklistMap = new Map<
    string,
    {
      marketplace: string;
      itemCode: string;
      title: string;
      requirementType: string;
      status: string;
      evidenceNote: string | null;
    }
  >();

  for (const tpl of DEFAULT_PRODUCT_COMPLIANCE_TEMPLATES) {
    const completed =
      (tpl.itemCode === "UKCA" && flagSet.has("UKCA")) ||
      (tpl.itemCode === "DE_CE" && flagSet.has("CE")) ||
      (tpl.itemCode === "DE_VERPACKG" && flagSet.has("DE_PACKAGING_LUCID")) ||
      (tpl.itemCode === "DE_WEEE" && flagSet.has("WEEE")) ||
      ((tpl.itemCode === "EU_REP" || tpl.itemCode === "UK_REP") &&
        flagSet.has("EU_UK_REP"));
    checklistMap.set(`${tpl.marketplace}:${tpl.itemCode}`, {
      marketplace: tpl.marketplace,
      itemCode: tpl.itemCode,
      title: tpl.title,
      requirementType: tpl.requirementType,
      status: completed ? "COMPLETED" : "PENDING",
      evidenceNote: completed ? "选品阶段区块 D 已完成初筛确认" : null,
    });
  }

  for (const item of precheckItems) {
    const title = String(item?.title || "").trim();
    if (!title) continue;
    const mp =
      item.marketplace === "UK" || item.marketplace === "DE"
        ? item.marketplace
        : "BOTH";
    const code = String(item.itemCode || `PRE_${checklistMap.size + 1}`)
      .trim()
      .toUpperCase()
      .slice(0, 40);
    const reqType =
      item.requirementType === "AI_SUGGESTED" ? "AI_SUGGESTED" : "STATUTORY";
    const key = `${mp}:${code}`;
    const existing = checklistMap.get(key);
    if (existing) {
      if (!existing.evidenceNote && item.reason) {
        existing.evidenceNote = `选品初筛说明：${String(item.reason).trim()}`;
      }
    } else {
      checklistMap.set(key, {
        marketplace: mp,
        itemCode: code,
        title,
        requirementType: reqType,
        status: "PENDING",
        evidenceNote: item.reason
          ? `选品初筛说明：${String(item.reason).trim()}`
          : null,
      });
    }
  }

  const initialBomItems =
    research.packagingCostRmb > 0
      ? [
          {
            materialName: "选品预估自包装耗材包（彩盒/OPP袋/标签）",
            specNote:
              aiPackagingList[0]?.bomSuggestion ||
              "由选品与立项自动继承，可在商品与包材中心按实际耗材拆分",
            quantityPerUnit: 1,
            unitPriceRmb: Math.round(research.packagingCostRmb * 100) / 100,
            supplierNote: "继承自选品测算",
          },
        ]
      : [];

  return {
    localSku,
    selection: { connect: { id: research.id } },
    nameCn: research.name,
    nameEn: research.ukKeyword ? research.ukKeyword.slice(0, 120) : null,
    imageUrl: research.imageUrl || null,
    status: "PREPARING",
    netWeightG: posFloat(research.weightG),
    grossWeightG: posFloat(research.weightG),
    packageLengthCm: posFloat(research.lengthCm),
    packageWidthCm: posFloat(research.widthCm),
    packageHeightCm: posFloat(research.heightCm),
    packagingNote:
      packagingNoteLines.length > 0 ? packagingNoteLines.join("\n") : null,
    sourcingUrl:
      (research.sourcingUrl || "").trim() || build1688SearchUrl(research.name),
    defaultPurchasePrice: posFloat(research.purchasePriceRmb),
    estimatedHeadFreight: posFloat(estimatedHeadFreight),
    qcLaborCostRmb:
      Number.isFinite(Number(research.qcLaborCostRmb)) &&
      Number(research.qcLaborCostRmb) >= 0
        ? Number(research.qcLaborCostRmb)
        : 1.2,
    supplierLeadTimeDays: Math.max(
      1,
      Math.round(Number(research.supplierLeadTimeDays) || 7)
    ),
    peakSeasonStartDate: (research.peakSeasonStartDate || "").trim() || null,
    ukSellingPriceGbp: posFloat(research.ukTargetPriceGbp),
    deSellingPriceEur: posFloat(research.deTargetPriceEur),
    complianceFlags: JSON.stringify(complianceFlags),
    keywordsUk: research.ukKeyword || null,
    keywordsDe: research.deKeyword || null,
    painPointsNote:
      painPointsParts.length > 0 ? painPointsParts.join("\n\n") : null,
    ...(initialBomItems.length > 0
      ? { packagingBomItems: { create: initialBomItems } }
      : {}),
    complianceChecklists: {
      create: Array.from(checklistMap.values()),
    },
  };
}
