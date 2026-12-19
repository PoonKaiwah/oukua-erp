import type {
  FbaSizeAnalysis,
  ProductProfitStressSummary,
  RequirementKind,
} from "./erp-rules-engine";
import type { QuantVerdict, StrategyTrack } from "./quant-decision-engine";

export type ProductStatus =
  | "PREPARING"
  | "ACTIVE"
  | "CLEARANCE"
  | "DISCONTINUED";

export type MappingMarketplace = "UK" | "DE";

export type ListingStatus = "PENDING" | "ACTIVE" | "INACTIVE";

export type ComplianceFlag =
  | "CE"
  | "UKCA"
  | "DE_PACKAGING_LUCID"
  | "WEEE"
  | "BATTERY"
  | "EU_UK_REP";

export const PRODUCT_STATUS_VALUES: ProductStatus[] = [
  "PREPARING",
  "ACTIVE",
  "CLEARANCE",
  "DISCONTINUED",
];

export const PRODUCT_STATUS_META: Record<
  ProductStatus,
  { label: string; dotClass: string; badgeClass: string }
> = {
  PREPARING: {
    label: "筹备中",
    dotClass: "bg-[#0071E3]",
    badgeClass: "border-[#BFDBFE]/80 bg-[#F0F7FF] text-[#0071E3]",
  },
  ACTIVE: {
    label: "在售",
    dotClass: "bg-emerald-500",
    badgeClass: "border-emerald-200/80 bg-emerald-50/80 text-emerald-700",
  },
  CLEARANCE: {
    label: "清仓",
    dotClass: "bg-amber-500",
    badgeClass: "border-amber-200/80 bg-amber-50/80 text-amber-800",
  },
  DISCONTINUED: {
    label: "停售",
    dotClass: "bg-[#9CA3AF]",
    badgeClass: "border-gray-200 bg-gray-100 text-gray-600",
  },
};

export const LISTING_STATUS_VALUES: ListingStatus[] = [
  "PENDING",
  "ACTIVE",
  "INACTIVE",
];

export const LISTING_STATUS_META: Record<
  ListingStatus,
  { label: string; dotClass: string; badgeClass: string }
> = {
  PENDING: {
    label: "待上架",
    dotClass: "bg-[#0071E3]",
    badgeClass: "border-[#BFDBFE]/80 bg-[#F0F7FF] text-[#0071E3]",
  },
  ACTIVE: {
    label: "在售",
    dotClass: "bg-emerald-500",
    badgeClass: "border-emerald-200/80 bg-emerald-50/80 text-emerald-700",
  },
  INACTIVE: {
    label: "停售",
    dotClass: "bg-[#9CA3AF]",
    badgeClass: "border-gray-200 bg-gray-100 text-gray-600",
  },
};

export const COMPLIANCE_FLAG_OPTIONS: Array<{
  key: ComplianceFlag;
  shortLabel: string;
  fullLabel: string;
  desc: string;
}> = [
  {
    key: "CE",
    shortLabel: "CE",
    fullLabel: "欧盟 CE 认证",
    desc: "德国/欧盟站强制安全合规标识",
  },
  {
    key: "UKCA",
    shortLabel: "UKCA",
    fullLabel: "英国 UKCA 认证",
    desc: "英国站适用产品合规准入标识",
  },
  {
    key: "DE_PACKAGING_LUCID",
    shortLabel: "EPR",
    fullLabel: "德国 EPR 包装法 (LUCID)",
    desc: "德国站全品类包装回收强制注册",
  },
  {
    key: "WEEE",
    shortLabel: "WEEE",
    fullLabel: "德国 WEEE 电子回收",
    desc: "带电/电子电气产品德国站必备",
  },
  {
    key: "BATTERY",
    shortLabel: "BattG",
    fullLabel: "德国电池法 (BattG)",
    desc: "含锂电池/干电池类商品必备",
  },
  {
    key: "EU_UK_REP",
    shortLabel: "欧英代",
    fullLabel: "欧代 / 英代合规标签",
    desc: "GPSR 要求的欧盟/英国负责人信息",
  },
];

const VALID_COMPLIANCE_SET = new Set<string>(
  COMPLIANCE_FLAG_OPTIONS.map((o) => o.key)
);

export function normalizeProductStatus(raw: unknown): ProductStatus {
  const s = String(raw || "").trim().toUpperCase();
  if (
    s === "PREPARING" ||
    s === "ACTIVE" ||
    s === "CLEARANCE" ||
    s === "DISCONTINUED"
  ) {
    return s;
  }
  return "PREPARING";
}

export function normalizeMarketplace(raw: unknown): MappingMarketplace | null {
  const s = String(raw || "").trim().toUpperCase();
  if (s === "UK" || s === "DE") return s;
  return null;
}

export function normalizeListingStatus(raw: unknown): ListingStatus {
  const s = String(raw || "").trim().toUpperCase();
  if (s === "PENDING" || s === "ACTIVE" || s === "INACTIVE") return s;
  return "PENDING";
}

export function parseComplianceFlags(raw: unknown): ComplianceFlag[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((v) => String(v || "").trim().toUpperCase())
          .filter((v): v is ComplianceFlag => VALID_COMPLIANCE_SET.has(v))
      )
    );
  }
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parseComplianceFlags(parsed);
      }
    } catch {
      return [];
    }
  }
  return [];
}

export type ComplianceStatus =
  | "PENDING"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "NOT_APPLICABLE";

export const COMPLIANCE_STATUS_META: Record<
  ComplianceStatus,
  { label: string; dotClass: string; badgeClass: string }
> = {
  PENDING: {
    label: "待办",
    dotClass: "bg-gray-400",
    badgeClass: "border-gray-200 bg-gray-50 text-gray-600",
  },
  IN_PROGRESS: {
    label: "办理中",
    dotClass: "bg-amber-500",
    badgeClass: "border-amber-200/80 bg-amber-50/80 text-amber-800",
  },
  COMPLETED: {
    label: "已完成",
    dotClass: "bg-emerald-500",
    badgeClass: "border-emerald-200/80 bg-emerald-50/80 text-emerald-700",
  },
  NOT_APPLICABLE: {
    label: "不适用",
    dotClass: "bg-gray-300",
    badgeClass: "border-gray-200 bg-white text-gray-400",
  },
};

export interface SerializedPackagingBomItem {
  id: string;
  productId: string;
  materialName: string;
  specNote: string;
  quantityPerUnit: number;
  unitPriceRmb: number;
  subtotalRmb: number;
  supplierNote: string;
}

export interface SerializedComplianceItem {
  id: string;
  productId: string;
  marketplace: "UK" | "DE" | "BOTH";
  itemCode: string;
  title: string;
  requirementType: RequirementKind;
  status: ComplianceStatus;
  evidenceNote: string;
  evidenceFileUrl: string;
}

export interface SerializedMapping {
  id: string;
  productId: string;
  marketplace: MappingMarketplace;
  storeName: string;
  msku: string;
  fnsku: string;
  asin: string;
  sellingPrice: number | null;
  listingStatus: ListingStatus;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedQuantDecisionSummary {
  verdict: QuantVerdict;
  verdictLabel: string;
  strategyTrack: StrategyTrack;
  strategyBadge: string;
  ukVerdict: QuantVerdict;
  deVerdict: QuantVerdict;
  profitProbabilityPct: number;
  annualizedRoicPct: number;
  peakCashTroughRmb: number;
  marginAtAnchorPct: number | null;
  dataConfidencePct: number;
}

export interface SerializedProductSelectionRef {
  id: string;
  name: string;
  targetSite: string;
  status: string;
  quantDecision: SerializedQuantDecisionSummary | null;
  /** @deprecated Legacy compatibility only; UI must render quantDecision */
  grade?: string;
  /** @deprecated Legacy compatibility only; UI must render quantDecision */
  totalScore?: number;
}

export interface SerializedProduct {
  id: string;
  localSku: string;
  selectionId: string | null;
  selection: SerializedProductSelectionRef | null;
  nameCn: string;
  nameEn: string;
  imageUrl: string;
  status: ProductStatus;

  // Packaging & logistics
  netWeightG: number | null;
  packageLengthCm: number | null;
  packageWidthCm: number | null;
  packageHeightCm: number | null;
  grossWeightG: number | null;
  packagingNote: string;
  fnskuFileUrl: string;

  // Supply chain & scheduling
  sourcingUrl: string;
  defaultPurchasePrice: number | null;
  moq: number | null;
  estimatedHeadFreight: number | null;
  qcLaborCostRmb: number;
  supplierLeadTimeDays: number;
  peakSeasonStartDate: string;
  ukSellingPriceGbp: number | null;
  deSellingPriceEur: number | null;
  ukFbaStock: number;
  deFbaStock: number;
  ukDailySales: number;
  deDailySales: number;

  // Customs & compliance
  customsNameCn: string;
  customsNameEn: string;
  hsCode: string;
  declaredValueUsd: number | null;
  complianceFlags: ComplianceFlag[];

  // Inherited operations assets
  keywordsUk: string;
  keywordsDe: string;
  painPointsNote: string;

  mappings: SerializedMapping[];
  packagingBomItems: SerializedPackagingBomItem[];
  packagingBomTotalRmb: number;
  complianceChecklists: SerializedComplianceItem[];
  fbaAnalysis: FbaSizeAnalysis;
  profitStress: ProductProfitStressSummary;

  createdAt: string;
  updatedAt: string;
}

export interface ChargeableWeightResult {
  volumetricWeightG: number;
  grossWeightG: number;
  chargeableWeightG: number;
  isVolumetricDominant: boolean;
  hasDimensions: boolean;
}

/**
 * Volumetric Weight (g) = (L * W * H / 5000) * 1000 (SKILL.md §2.2 UK/DE standard divisor)
 * Chargeable Weight (g) = max(grossWeightG, volumetricWeightG)
 */
export function calculateLogisticsWeights(params: {
  grossWeightG?: number | null;
  packageLengthCm?: number | null;
  packageWidthCm?: number | null;
  packageHeightCm?: number | null;
}): ChargeableWeightResult {
  const l = Number(params.packageLengthCm) || 0;
  const w = Number(params.packageWidthCm) || 0;
  const h = Number(params.packageHeightCm) || 0;
  const gross = Math.max(0, Number(params.grossWeightG) || 0);
  const hasDimensions = l > 0 && w > 0 && h > 0;
  const volumetricWeightG = hasDimensions
    ? Math.round(((l * w * h) / 5000) * 1000)
    : 0;
  const chargeableWeightG = Math.round(Math.max(gross, volumetricWeightG));
  const isVolumetricDominant =
    hasDimensions && volumetricWeightG > gross && volumetricWeightG > 0;

  return {
    volumetricWeightG,
    grossWeightG: Math.round(gross),
    chargeableWeightG,
    isVolumetricDominant,
    hasDimensions,
  };
}

/**
 * Check if a PREPARING local SKU is ready to publish to ACTIVE:
 * Requires measured packaging dimensions + weight AND at least 1 UK or DE mapping.
 */
export function checkProductPublishReadiness(product: {
  packageLengthCm?: number | null;
  packageWidthCm?: number | null;
  packageHeightCm?: number | null;
  grossWeightG?: number | null;
  mappings: Array<{ marketplace: MappingMarketplace }>;
}): { ready: boolean; missingReasons: string[] } {
  const missingReasons: string[] = [];
  const hasDims =
    (Number(product.packageLengthCm) || 0) > 0 &&
    (Number(product.packageWidthCm) || 0) > 0 &&
    (Number(product.packageHeightCm) || 0) > 0;
  const hasGross = (Number(product.grossWeightG) || 0) > 0;
  const hasMapping = product.mappings.some(
    (m) => m.marketplace === "UK" || m.marketplace === "DE"
  );

  if (!hasDims) missingReasons.push("补全含包装长×宽×高");
  if (!hasGross) missingReasons.push("填写含包装毛重");
  if (!hasMapping) missingReasons.push("至少绑定 1 条 UK 或 DE 平台映射");

  return {
    ready: missingReasons.length === 0,
    missingReasons,
  };
}

export function buildAmazonDpUrl(
  marketplace: MappingMarketplace,
  asin: string
): string {
  const clean = asin.trim().toUpperCase();
  const host = marketplace === "DE" ? "www.amazon.de" : "www.amazon.co.uk";
  return `https://${host}/dp/${encodeURIComponent(clean)}`;
}
