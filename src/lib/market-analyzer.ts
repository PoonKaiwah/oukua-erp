import { calculateDaysToPeak } from "./seasonality";
import { resolveLaunchDateAndDays } from "./listing-date-utils";
import {
  computePriceDistribution,
  serializeStructuredOffsiteNotes,
} from "./offsite-insights-shared";
import type {
  CompetitorInput,
  ResearchFormInput,
  TrendStatus,
} from "./evaluation";

export type MarketSite = "UK" | "DE";

export type MarketCycleType =
  | "EVERGREEN"
  | "FORWARD_SEASONAL"
  | "OVERDUE_SEASONAL";

export type MarketFunnelKey =
  | "ALL_SCOPE"
  | "DARK_HORSE"
  | "PAIN_POINT"
  | "HIGH_TICKET_LOW_COMP"
  | "COMPLIANCE_VACUUM"
  | "SUBCATEGORY_AGG";

export type MarketColumnKey =
  | "asin"
  | "title"
  | "brand"
  | "imageUrl"
  | "categoryPath"
  | "bigCategory"
  | "subCategory"
  | "monthlySales"
  | "salesGrowthRate"
  | "monthlyRevenue"
  | "price"
  | "reviewsCount"
  | "rating"
  | "fbaFee"
  | "listingDate"
  | "daysListed"
  | "sellersCount"
  | "sellerOrigin"
  | "packageWeight"
  | "packageDimensions"
  | "sizeTier"
  | "acKeyword"
  | "monthlyNewReviews"
  | "variationCount"
  | "sellerType"
  | "listingBadges"
  | "bulletPoints"
  | "techSpecs";

export type MarketColumnMapping = Record<MarketColumnKey, string>;

export interface MarketColumnDef {
  key: MarketColumnKey;
  label: string;
  required?: boolean;
  exactAliases: string[];
  containsAliases: string[];
  excludeSubstrings?: string[];
}

export const MARKET_COLUMN_DEFS: MarketColumnDef[] = [
  {
    key: "asin",
    label: "ASIN",
    required: true,
    exactAliases: ["asin", "商品asin", "子asin"],
    containsAliases: ["asin"],
    excludeSubstrings: ["父asin", "parent"],
  },
  {
    key: "title",
    label: "商品标题",
    required: true,
    exactAliases: ["商品标题", "产品标题", "标题", "title", "product title"],
    containsAliases: ["商品标题", "产品标题", "title"],
  },
  {
    key: "brand",
    label: "品牌",
    exactAliases: ["品牌", "品牌名", "brand"],
    containsAliases: ["品牌", "brand"],
    excludeSubstrings: ["品牌链", "店铺"],
  },
  {
    key: "imageUrl",
    label: "商品主图",
    exactAliases: ["商品主图", "主图", "图片", "商品图片", "image", "image url"],
    containsAliases: ["商品主图", "主图", "image"],
  },
  {
    key: "categoryPath",
    label: "类目路径",
    exactAliases: ["类目路径", "品类路径", "category path", "node path"],
    containsAliases: ["类目路径", "品类路径", "category path"],
  },
  {
    key: "bigCategory",
    label: "大类目",
    exactAliases: ["大类目", "大类", "一级类目", "main category", "大类目名"],
    containsAliases: ["大类目", "大类"],
    excludeSubstrings: ["bsr", "排名", "增长"],
  },
  {
    key: "subCategory",
    label: "小类目",
    exactAliases: ["小类目", "小类", "细分小类目", "末级类目", "sub category", "小类目名"],
    containsAliases: ["小类目", "小类", "末级类目"],
    excludeSubstrings: ["bsr", "排名", "增长"],
  },
  {
    key: "monthlySales",
    label: "月销量",
    exactAliases: ["月销量", "近30天销量", "月销售量", "monthly sales"],
    containsAliases: ["月销量", "近30天销量", "monthly sales"],
    excludeSubstrings: ["增长", "环比", "父", "销售额", "率"],
  },
  {
    key: "salesGrowthRate",
    label: "销量环比增长率",
    exactAliases: [
      "销量环比增长率",
      "月销量增长率",
      "销量增长率",
      "sales growth",
      "mom growth",
    ],
    containsAliases: ["销量环比增长", "月销量增长", "增长率"],
    excludeSubstrings: ["销售额", "评论", "评分"],
  },
  {
    key: "monthlyRevenue",
    label: "月销售额",
    exactAliases: [
      "月销售额(£)",
      "月销售额(€)",
      "月销售额($)",
      "月销售额（£）",
      "月销售额（€）",
      "月销售额",
      "monthly revenue",
    ],
    containsAliases: ["月销售额", "monthly revenue", "销售额"],
    excludeSubstrings: ["增长", "环比", "率", "占比"],
  },
  {
    key: "price",
    label: "售价",
    exactAliases: [
      "价格(£)",
      "价格(€)",
      "价格($)",
      "价格（£）",
      "价格（€）",
      "价格",
      "售价",
      "price",
    ],
    containsAliases: ["价格(", "价格（", "售价", "price"],
    excludeSubstrings: ["原价", "历史", "最低", "最高", "均价", "prime"],
  },
  {
    key: "reviewsCount",
    label: "评分数",
    exactAliases: ["评分数", "评论数", "留评数", "reviews", "review count"],
    containsAliases: ["评分数", "评论数", "留评数", "review"],
    excludeSubstrings: ["增长", "率", "月新增", "留评率"],
  },
  {
    key: "rating",
    label: "评分",
    exactAliases: ["评分", "星级", "rating", "stars"],
    containsAliases: ["评分", "星级", "rating"],
    excludeSubstrings: ["评分数", "增长", "留评", "率", "星级分布"],
  },
  {
    key: "fbaFee",
    label: "FBA 费",
    exactAliases: [
      "fba(£)",
      "fba(€)",
      "fba($)",
      "fba（£）",
      "fba（€）",
      "fba费",
      "fba费用",
      "fba",
      "fba fee",
    ],
    containsAliases: ["fba(", "fba（", "fba费", "fba fee"],
    excludeSubstrings: ["占比", "库存", "卖家"],
  },
  {
    key: "listingDate",
    label: "上架时间",
    exactAliases: ["上架时间", "上架日期", "listing date", "date first available"],
    containsAliases: ["上架时间", "上架日期", "listing date"],
  },
  {
    key: "daysListed",
    label: "上架天数",
    exactAliases: ["上架天数", "days listed", "上架时长"],
    containsAliases: ["上架天数", "days listed"],
  },
  {
    key: "sellersCount",
    label: "卖家数",
    exactAliases: ["卖家数", "跟卖数", "sellers", "seller count"],
    containsAliases: ["卖家数", "跟卖数", "sellers"],
    excludeSubstrings: ["所属", "类型", "fba"],
  },
  {
    key: "sellerOrigin",
    label: "卖家所属地",
    exactAliases: ["卖家所属地", "卖家地区", "seller origin", "发货地"],
    containsAliases: ["卖家所属地", "所属地", "seller origin"],
  },
  {
    key: "packageWeight",
    label: "包装重量（单位换算）",
    exactAliases: [
      "包装重量（单位换算）",
      "包装重量(单位换算)",
      "包装重量",
      "重量",
      "package weight",
    ],
    containsAliases: ["包装重量", "重量（单位换算", "weight"],
    excludeSubstrings: ["商品重量", "净重"],
  },
  {
    key: "packageDimensions",
    label: "包装尺寸（单位换算）",
    exactAliases: [
      "包装尺寸（单位换算）",
      "包装尺寸(单位换算)",
      "包装尺寸",
      "尺寸",
      "package dimensions",
    ],
    containsAliases: ["包装尺寸", "尺寸（单位换算", "dimension"],
    excludeSubstrings: ["分段", "商品尺寸", "tier"],
  },
  {
    key: "sizeTier",
    label: "包装尺寸分段",
    exactAliases: ["包装尺寸分段", "尺寸分段", "size tier", "fba size tier"],
    containsAliases: ["包装尺寸分段", "尺寸分段", "size tier"],
  },
  {
    key: "acKeyword",
    label: "AC 关键词",
    exactAliases: [
      "ac关键词",
      "ac词",
      "amazon's choice关键词",
      "amazon's choice 关键词",
      "amazon choice keyword",
      "ac keyword",
    ],
    containsAliases: ["ac关键词", "ac词", "choice关键词", "ac keyword"],
  },
  {
    key: "monthlyNewReviews",
    label: "月新增评分数",
    exactAliases: [
      "月新增评分数",
      "月新增评论数",
      "近30天新增评论数",
      "近30天新增评分数",
      "月增评",
      "monthly new reviews",
      "new reviews",
    ],
    containsAliases: ["月新增评", "月增评", "新增评论", "new reviews"],
    excludeSubstrings: ["率", "占比"],
  },
  {
    key: "variationCount",
    label: "变体数",
    exactAliases: ["变体数", "子体数", "变体数量", "variations", "variation count"],
    containsAliases: ["变体数", "子体数", "variation"],
  },
  {
    key: "sellerType",
    label: "卖家类型 / 配送",
    exactAliases: [
      "配送方式",
      "卖家类型",
      "buybox类型",
      "buybox卖家",
      "buybox卖家类型",
      "fulfillment",
      "seller type",
    ],
    containsAliases: ["配送方式", "卖家类型", "buybox", "fulfillment"],
    excludeSubstrings: ["数", "所属地", "地区", "费"],
  },
  {
    key: "listingBadges",
    label: "徽章 / 营销标记",
    exactAliases: [
      "徽章",
      "商品徽章",
      "标记",
      "营销标签",
      "产品标签",
      "badges",
      "listing badges",
    ],
    containsAliases: ["徽章", "营销标签", "badges"],
  },
  {
    key: "bulletPoints",
    label: "亮点 / 五点描述",
    exactAliases: ["亮点", "产品亮点", "商品亮点", "五点描述", "卖点", "bullet points", "bullets"],
    containsAliases: ["亮点", "五点", "bullet"],
  },
  {
    key: "techSpecs",
    label: "详细参数",
    exactAliases: [
      "详细参数",
      "产品参数",
      "商品参数",
      "规格参数",
      "技术参数",
      "technical details",
      "specifications",
      "specs",
    ],
    containsAliases: ["详细参数", "产品参数", "商品参数", "规格参数", "spec"],
  },
];

export interface MarketProductRow {
  rowIndex: number;
  site: MarketSite;
  currency: "GBP" | "EUR";
  asin: string;
  title: string;
  brand: string;
  imageUrl: string;
  categoryPath: string;
  bigCategory: string;
  subCategory: string;
  monthlySales: number;
  salesGrowthRatePct: number | null;
  monthlyRevenue: number;
  price: number;
  reviewsCount: number;
  rating: number;
  fbaFee: number;
  listingDate: string;
  daysListed: number | null;
  sellersCount: number;
  sellerOrigin: string;
  packageWeightRaw: string;
  weightG: number;
  packageDimensionsRaw: string;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  sizeTier: string;

  // Extended SellerSprite 67-field enrichment
  acKeyword: string;
  monthlyNewReviews: number;
  variationCount: number;
  sellerType: string;
  isAmazonRetail: boolean;
  listingBadges: string[];
  bulletPoints: string;
  techSpecs: string;

  // Dynamic lifecycle tagging (based on live system Date)
  cycleType: MarketCycleType;
  cycleBadge: string;
  matchedSeasonKeyword: string;
  inferredPeakMonths: string;
  inferredDaysToPeak: number | null;
  inferredPeakStartDate: string;

  // Level-2 Strategy funnel flags (independent of Level-1 cycle so parent-child filtering is exact)
  isDarkHorse: boolean;
  isPainPointOpportunity: boolean;
  isHighTicketLowComp: boolean;
  isComplianceVacuum: boolean;
  complianceVacuumReason: string;
}

export interface SubCategoryOpportunityRow {
  subCategory: string;
  bigCategory: string;
  itemCount: number;
  totalMonthlySales: number;
  totalMonthlyRevenue: number;
  avgPrice: number;
  medianPrice: number;
  avgRating: number;
  newListingCount: number;
  newListingRatioPct: number;
  top10New120dRatioPct: number;
  top10AvgReviews: number;
  top3MonopolyPct: number;
  top3Brands: Array<{ brand: string; sales: number; sharePct: number }>;
  evergreenCount: number;
  forwardCount: number;
  overdueCount: number;
  dominantCycle: MarketCycleType;
  isComplianceVacuum: boolean;
  complianceVacuumReason: string;
  leadItem: MarketProductRow;
}

export interface ParsedMarketSheet {
  fileName: string;
  headers: string[];
  rawRows: string[][];
  detectedSite: MarketSite;
  mapping: MarketColumnMapping;
}

export interface MarketAnalysisResult {
  items: MarketProductRow[];
  skippedRows: number;
  subCategories: SubCategoryOpportunityRow[];
  summary: {
    totalCount: number;
    evergreenCount: number;
    forwardCount: number;
    overdueCount: number;
    darkHorseCount: number;
    painPointCount: number;
    highTicketLowCompCount: number;
    complianceVacuumCount: number;
    complianceVacuumSubCount: number;
    subCategoryCount: number;
    totalMonthlySales: number;
  };
}

function normHeader(raw: string): string {
  return String(raw || "")
    .replace(/^\uFEFF/, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function detectHeaderRowIndex(matrix: string[][]): number {
  const maxScan = Math.min(matrix.length, 6);
  let bestIdx = 0;
  let bestScore = -1;

  for (let i = 0; i < maxScan; i += 1) {
    const row = matrix[i] || [];
    let score = 0;
    for (const cell of row) {
      const n = normHeader(cell);
      if (!n) continue;
      if (n === "asin") score += 5;
      else if (n.includes("商品标题") || n === "title") score += 4;
      else if (n.includes("月销量") || n.includes("monthly sales")) score += 4;
      else if (n.includes("价格") || n.includes("price")) score += 3;
      else if (n.includes("评分") || n.includes("fba") || n.includes("类目")) {
        score += 2;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function detectSiteFromHeadersAndName(
  headers: string[],
  fileName: string
): MarketSite {
  const joinedHeaders = headers.join(" ");
  const hasGbp = /£|gbp/i.test(joinedHeaders);
  const hasEur = /€|eur/i.test(joinedHeaders);
  if (hasGbp && !hasEur) return "UK";
  if (hasEur && !hasGbp) return "DE";
  if (/(^|[-_\s.])de([-_\s.]|$)|germany|deutsch/i.test(fileName)) return "DE";
  return "UK";
}

export function autoMapMarketColumns(headers: string[]): MarketColumnMapping {
  const mapping = {} as MarketColumnMapping;
  const usedHeaders = new Set<string>();
  const normalizedPairs = headers
    .map((h) => ({ raw: String(h || "").trim(), norm: normHeader(h) }))
    .filter((p) => p.raw.length > 0);

  for (const def of MARKET_COLUMN_DEFS) {
    let matched = "";

    // Pass 1: exact alias match
    for (const alias of def.exactAliases) {
      const target = alias.toLowerCase();
      const found = normalizedPairs.find(
        (p) => !usedHeaders.has(p.raw) && p.norm === target
      );
      if (found) {
        matched = found.raw;
        break;
      }
    }

    // Pass 2: contains alias match respecting excludeSubstrings
    if (!matched) {
      for (const alias of def.containsAliases) {
        const target = alias.toLowerCase();
        const found = normalizedPairs.find((p) => {
          if (usedHeaders.has(p.raw)) return false;
          if (!p.norm.includes(target)) return false;
          if (
            def.excludeSubstrings?.some((ex) =>
              p.norm.includes(ex.toLowerCase())
            )
          ) {
            return false;
          }
          return true;
        });
        if (found) {
          matched = found.raw;
          break;
        }
      }
    }

    mapping[def.key] = matched;
    if (matched) usedHeaders.add(matched);
  }

  return mapping;
}

export function parseLocalizedNumber(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  let s = String(raw || "").trim();
  if (!s || /^(-+|n\/a|null|undefined|无)$/i.test(s)) return 0;

  // Strip currency symbols, spaces, and trailing text
  s = s.replace(/[£€$¥\s]/g, "");
  // Handle German decimal comma like "29,99" or "1.250,50"
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (/^\d+,\d{1,2}$/.test(s)) {
    s = s.replace(",", ".");
  } else {
    s = s.replace(/,/g, "");
  }

  const m = s.match(/-?\d+(?:\.\d+)?/);
  if (!m) return 0;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : 0;
}

export function parseGrowthRatePct(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s || /^(-+|n\/a|null|无)$/i.test(s)) return null;
  const hasPct = s.includes("%");
  const num = parseLocalizedNumber(s);
  if (!Number.isFinite(num)) return null;
  // Excel percentage cells exported raw as decimals (e.g. 0.45 -> 45%)
  if (!hasPct && Math.abs(num) > 0 && Math.abs(num) <= 3 && /\.\d+/.test(s)) {
    return Math.round(num * 1000) / 10;
  }
  return Math.round(num * 10) / 10;
}

/**
 * Parse SellerSprite listing date (ISO string, slash date, or Excel serial date) -> YYYY-MM-DD
 */
export function parseListingDate(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const s = String(raw).trim();
  if (!s || /^(-+|n\/a|无)$/i.test(s)) return "";

  const ymd = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (ymd) {
    return `${ymd[1]}-${String(Number(ymd[2])).padStart(2, "0")}-${String(
      Number(ymd[3])
    ).padStart(2, "0")}`;
  }

  // Excel serial date (e.g. 45200 -> ~2023-10-01)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial > 30000 && serial < 70000) {
      const utcMs = Math.round((serial - 25569) * 86_400_000);
      const d = new Date(utcMs);
      if (!Number.isNaN(d.getTime())) {
        return d.toISOString().slice(0, 10);
      }
    }
  }

  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 2000) {
    return parsed.toISOString().slice(0, 10);
  }
  return "";
}

/**
 * Parse SellerSprite 「包装重量（单位换算）」 -> grams (g).
 * Prioritizes metric units (kg / g / 千克 / 克) when dual units exist, falls back to lb / oz.
 */
export function parsePackageWeightToGrams(raw: unknown): number {
  const s = String(raw || "").trim();
  if (!s || /^(-+|n\/a|无)$/i.test(s)) return 0;

  // 1. Explicit kg
  const kgMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:kg|kgs|kilograms?|千克|公斤)\b/i);
  if (kgMatch) {
    const kg = Number(kgMatch[1].replace(",", "."));
    if (Number.isFinite(kg) && kg > 0) return Math.round(kg * 1000);
  }

  // 2. Explicit g (avoid matching kg)
  const gMatch = s.match(/(?:^|[^k])(\d+(?:[.,]\d+)?)\s*(?:g|grams?|克)(?:\b|[^a-z]|$)/i);
  if (gMatch) {
    const g = Number(gMatch[1].replace(",", "."));
    if (Number.isFinite(g) && g > 0) return Math.round(g);
  }

  // 3. Imperial pounds (lb / lbs)
  const lbMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:lbs?|pounds?|磅)/i);
  if (lbMatch) {
    const lb = Number(lbMatch[1].replace(",", "."));
    if (Number.isFinite(lb) && lb > 0) return Math.round(lb * 453.592);
  }

  // 4. Imperial ounces (oz)
  const ozMatch = s.match(/(\d+(?:[.,]\d+)?)\s*(?:oz|ounces?|盎司)/i);
  if (ozMatch) {
    const oz = Number(ozMatch[1].replace(",", "."));
    if (Number.isFinite(oz) && oz > 0) return Math.round(oz * 28.3495);
  }

  // 5. Bare number fallback: decimals < 25 usually kg, >= 25 usually grams
  const bare = parseLocalizedNumber(s);
  if (bare <= 0) return 0;
  if (bare < 25 && /\./.test(s)) return Math.round(bare * 1000);
  return Math.round(bare);
}

/**
 * Parse SellerSprite 「包装尺寸（单位换算）」 -> { lengthCm, widthCm, heightCm }.
 * Prioritizes metric cm/mm triplets before inches.
 */
export function parsePackageDimensionsToCm(raw: unknown): {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
} {
  const s = String(raw || "").trim();
  if (!s || /^(-+|n\/a|无)$/i.test(s)) {
    return { lengthCm: 0, widthCm: 0, heightCm: 0 };
  }

  const round1 = (n: number) => Math.round(n * 10) / 10;

  // 1. Metric cm triplet (e.g. "26.5 x 18.2 x 8.0 cm" or "26.5*18.2*8厘米")
  const cmMatch = s.match(
    /(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(?:cm|厘米)/i
  );
  if (cmMatch) {
    const dims = [cmMatch[1], cmMatch[2], cmMatch[3]]
      .map((v) => Number(v.replace(",", ".")))
      .sort((a, b) => b - a);
    return {
      lengthCm: round1(dims[0]),
      widthCm: round1(dims[1]),
      heightCm: round1(dims[2]),
    };
  }

  // 2. Metric mm triplet
  const mmMatch = s.match(
    /(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(?:mm|毫米)/i
  );
  if (mmMatch) {
    const dims = [mmMatch[1], mmMatch[2], mmMatch[3]]
      .map((v) => Number(v.replace(",", ".")) / 10)
      .sort((a, b) => b - a);
    return {
      lengthCm: round1(dims[0]),
      widthCm: round1(dims[1]),
      heightCm: round1(dims[2]),
    };
  }

  // 3. Imperial inches triplet
  const inMatch = s.match(
    /(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(?:in|inch|inches|英寸|")/i
  );
  if (inMatch) {
    const dims = [inMatch[1], inMatch[2], inMatch[3]]
      .map((v) => Number(v.replace(",", ".")) * 2.54)
      .sort((a, b) => b - a);
    return {
      lengthCm: round1(dims[0]),
      widthCm: round1(dims[1]),
      heightCm: round1(dims[2]),
    };
  }

  // 4. Bare triplet (default cm)
  const bareMatch = s.match(
    /(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)/
  );
  if (bareMatch) {
    const dims = [bareMatch[1], bareMatch[2], bareMatch[3]]
      .map((v) => Number(v.replace(",", ".")))
      .sort((a, b) => b - a);
    return {
      lengthCm: round1(dims[0]),
      widthCm: round1(dims[1]),
      heightCm: round1(dims[2]),
    };
  }

  return { lengthCm: 0, widthCm: 0, heightCm: 0 };
}

interface SeasonalClusterDef {
  id: string;
  peakMonths: string;
  startMonth: number;
  endMonth: number;
  regex: RegExp;
}

const SEASONAL_CLUSTERS: SeasonalClusterDef[] = [
  {
    id: "christmas_q4",
    peakMonths: "10-12月",
    startMonth: 10,
    endMonth: 12,
    regex:
      /\b(christmas|xmas|advent|santa|reindeer|snowman|snow\s*globe|snow|bauble|tinsel|stocking|christmas\s*wreath|festive|nativity|weihnacht\w*|adventskalender|nikolaus|christbaum|silvester)\b|圣诞|雪花|倒数日历/i,
  },
  {
    id: "halloween",
    peakMonths: "9-10月",
    startMonth: 9,
    endMonth: 10,
    regex:
      /\b(halloween|pumpkin|spooky|skeleton|witch|ghost\s*decor|kürbis|herbstdeko)\b|万圣节|南瓜灯/i,
  },
  {
    id: "winter_cold",
    peakMonths: "10-2月",
    startMonth: 10,
    endMonth: 2,
    regex:
      /\b(winter|heated\s*blanket|electric\s*blanket|space\s*heater|hand\s*warmer|hot\s*water\s*bottle|draught\s*excluder|draft\s*stopper|ice\s*scraper|de-?icer|snow\s*shovel|thermal\s*gloves|heizdecke|heizlüfter|zugluftstopper|wärmflasche|eiskratzer|frostschutz)\b|冬季|电热毯|暖手宝|门缝防风|除霜/i,
  },
  {
    id: "spring_holiday",
    peakMonths: "2-4月",
    startMonth: 2,
    endMonth: 4,
    regex:
      /\b(easter|easter\s*egg|bunny\s*decor|mother'?s?\s*day|valentine'?s?\s*day|ostern|osterdeko|muttertag|valentinstag|frühlingsdeko)\b|复活节|母亲节|情人节/i,
  },
  {
    id: "spring_summer_garden_outdoor",
    peakMonths: "4-8月",
    startMonth: 4,
    endMonth: 8,
    regex:
      /\b(garden|gardening|patio|lawn|weed|pest\s*repeller|ultrasonic\s*repeller|mole\s*repeller|bird\s*feeder|solar\s*garden|hose\s*pipe|sprinkler|bbq|barbecue|grill|picnic|camping|hammock|outdoor\s*furniture|parasol|gazebo|planter|greenhouse|garten|rasen|unkraut|grillzubehör|picknick|sonnenschirm|terrasse|blumenkasten)\b|园艺|花园|驱虫|驱鼠|烧烤|露营|野餐|庭院|户外/i,
  },
  {
    id: "summer_cooling",
    peakMonths: "6-8月",
    startMonth: 6,
    endMonth: 8,
    regex:
      /\b(cooling|air\s*cooler|neck\s*fan|desk\s*fan|tower\s*fan|portable\s*fan|sunshade|sun\s*screen|beach\s*towel|inflatable\s*pool|swimming|mosquito|fly\s*trap|insect\s*killer|ventilator|klimagerät|strand|schwimm|mückenschutz|fliegenfänger|sommer)\b|降温|风扇|防晒|泳池|沙滩|驱蚊|灭蚊/i,
  },
  {
    id: "back_to_school",
    peakMonths: "8-9月",
    startMonth: 8,
    endMonth: 9,
    regex:
      /\b(back\s*to\s*school|school\s*bag|pencil\s*case|schulranzen|einschulung|federmäppchen)\b|返校|书包|笔袋/i,
  },
];

function computeNextPeakStartIso(startMonth: number, now: Date): string {
  const curMonth = now.getMonth() + 1;
  const year =
    startMonth > curMonth ? now.getFullYear() : now.getFullYear() + 1;
  return `${year}-${String(startMonth).padStart(2, "0")}-01`;
}

/**
 * Dynamic lifecycle classification driven strictly by live runtime Date (new Date()):
 * - OVERDUE_SEASONAL (Red): Peak is active right now, <45 days away, or just ended within the past 3 months.
 * - FORWARD_SEASONAL (Blue): Peak falls in the upcoming +3 to +6 month ocean-freight golden window (~45..215 days out).
 * - EVERGREEN (Green): No seasonal/holiday triggers — year-round staple ready for sea freight anytime.
 */
export function classifyMarketItemCycle(
  title: string,
  categoryPath: string,
  subCategory: string,
  now: Date = new Date()
): {
  cycleType: MarketCycleType;
  cycleBadge: string;
  matchedSeasonKeyword: string;
  inferredPeakMonths: string;
  inferredDaysToPeak: number | null;
  inferredPeakStartDate: string;
} {
  const corpus = `${title} ${categoryPath} ${subCategory}`;
  const currentMonth = now.getMonth() + 1;

  for (const cluster of SEASONAL_CLUSTERS) {
    const m = corpus.match(cluster.regex);
    if (!m) continue;

    const daysCalc = calculateDaysToPeak(cluster.peakMonths, now);
    const daysToPeak = daysCalc.daysToPeak;
    const monthsSinceEnd = (currentMonth - cluster.endMonth + 12) % 12;

    // Active peak right now, imminent (< 45d -> missed sea freight), or just ended (<= 3 months ago)
    const isOverdueOrImminent =
      daysCalc.inPeakNow ||
      (daysToPeak !== null && daysToPeak < 45) ||
      (monthsSinceEnd >= 1 && monthsSinceEnd <= 3 && (daysToPeak ?? 999) > 210);

    if (isOverdueOrImminent) {
      return {
        cycleType: "OVERDUE_SEASONAL",
        cycleBadge: "过季/临期季节品（慎发海运）",
        matchedSeasonKeyword: m[0],
        inferredPeakMonths: cluster.peakMonths,
        inferredDaysToPeak: daysToPeak,
        inferredPeakStartDate: computeNextPeakStartIso(cluster.startMonth, now),
      };
    }

    // Upcoming 3-6 month window (45..215 days) -> golden sea freight preparation window!
    if (daysToPeak !== null && daysToPeak >= 45 && daysToPeak <= 215) {
      return {
        cycleType: "FORWARD_SEASONAL",
        cycleBadge: "前瞻季节品（当前海运黄金期）",
        matchedSeasonKeyword: m[0],
        inferredPeakMonths: cluster.peakMonths,
        inferredDaysToPeak: daysToPeak,
        inferredPeakStartDate: computeNextPeakStartIso(cluster.startMonth, now),
      };
    }

    // Seasonal outside window (> 215d) -> mark overdue/off-cycle caution
    return {
      cycleType: "OVERDUE_SEASONAL",
      cycleBadge: "过季/临期季节品（慎发海运）",
      matchedSeasonKeyword: m[0],
      inferredPeakMonths: cluster.peakMonths,
      inferredDaysToPeak: daysToPeak,
      inferredPeakStartDate: computeNextPeakStartIso(cluster.startMonth, now),
    };
  }

  return {
    cycleType: "EVERGREEN",
    cycleBadge: "全年常青（随时可发海运）",
    matchedSeasonKeyword: "",
    inferredPeakMonths: "全年平稳",
    inferredDaysToPeak: null,
    inferredPeakStartDate: "",
  };
}

function isSummaryOrInvalidAsin(asinRaw: string, titleRaw: string): boolean {
  const a = asinRaw.trim();
  const t = titleRaw.trim();
  if (!a) return true;
  if (/^(汇总|总计|合计|平均|均值|统计|小计|total|average|summary|sum|count|mean)/i.test(a)) {
    return true;
  }
  if (/^(汇总|总计|合计|平均|total|summary)/i.test(t)) {
    return true;
  }
  // Standard Amazon ASIN is 10 alphanumeric chars (allow 8-12 to tolerate ISBN/variants)
  if (!/^[A-Z0-9]{8,12}$/i.test(a)) {
    return true;
  }
  return false;
}

export function extractSubCategoryFallback(
  subCategoryRaw: string,
  categoryPathRaw: string,
  bigCategoryRaw: string
): string {
  const s = subCategoryRaw.trim();
  if (s && s !== "-" && s !== "--") return s;
  const path = categoryPathRaw.trim();
  if (path) {
    const parts = path
      .split(/\s*[>›»/→|]\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }
  const big = bigCategoryRaw.trim();
  if (big && big !== "-" && big !== "--") return big;
  return "未分类小类目";
}

function medianOf(values: number[]): number {
  const clean = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
  if (clean.length === 0) return 0;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 === 1
    ? clean[mid]
    : Math.round(((clean[mid - 1] + clean[mid]) / 2) * 100) / 100;
}

function isTruthyBadgeCell(raw: string): boolean {
  const s = raw.trim().toLowerCase();
  if (!s || /^(-+|0|no|false|否|无|n\/a|none)$/i.test(s)) return false;
  return true;
}

function parseCombinedListingBadges(raw: string): string[] {
  const s = raw.trim();
  if (!s || /^(-+|无|none|n\/a)$/i.test(s)) return [];
  const badges = new Set<string>();
  if (/best\s*seller|畅销榜|bsr/i.test(s)) badges.add("Best Seller");
  if (/amazon'?s\s*choice|\bac\b|亚马逊精选/i.test(s))
    badges.add("Amazon's Choice");
  if (/new\s*release|新品榜/i.test(s)) badges.add("New Release");
  if (/\ba\+|\bebc\b/i.test(s)) badges.add("A+");
  if (/video|视频/i.test(s)) badges.add("Video");
  if (/\bsp\b|sp广告|sponsored|广告/i.test(s)) badges.add("SP广告");
  return Array.from(badges);
}

function detectAmazonRetail(sellerType: string, brand: string): boolean {
  const st = sellerType.trim();
  const br = brand.trim();
  if (/^(amz|amazon|amazon\s+retail|亚马逊自营|自营)$/i.test(st)) return true;
  if (/\bamazon(\s+uk|\s+eu|\s+de|\s+retail)?\b|亚马逊自营/i.test(st)) {
    // Distinguish "Amazon" fulfillment/seller from "FBA" third-party
    if (!/^fba$/i.test(st)) return true;
  }
  if (/^amazon(\s+basics|\s+essentials|\s+commercial)?$/i.test(br)) return true;
  return false;
}

/**
 * Pure reusable aggregator: computes SubCategory opportunities strictly from ANY active subset
 * (e.g. Level-1 cycle subset in the 2-level parent-child Market Data Analyzer).
 */
export function aggregateSubCategories(
  subset: MarketProductRow[]
): SubCategoryOpportunityRow[] {
  const subMap = new Map<string, MarketProductRow[]>();
  for (const it of subset) {
    const list = subMap.get(it.subCategory) ?? [];
    list.push(it);
    subMap.set(it.subCategory, list);
  }

  return Array.from(subMap.entries())
    .map(([subCategory, list]) => {
      const totalMonthlySales = list.reduce((s, x) => s + x.monthlySales, 0);
      const totalMonthlyRevenue =
        Math.round(list.reduce((s, x) => s + x.monthlyRevenue, 0) * 100) / 100;
      const priced = list.filter((x) => x.price > 0);
      const avgPrice =
        priced.length > 0
          ? Math.round(
              (priced.reduce((s, x) => s + x.price, 0) / priced.length) * 100
            ) / 100
          : 0;
      const medianPrice = medianOf(priced.map((x) => x.price));
      const rated = list.filter((x) => x.rating > 0);
      const avgRating =
        rated.length > 0
          ? Math.round(
              (rated.reduce((s, x) => s + x.rating, 0) / rated.length) * 100
            ) / 100
          : 0;
      const newListingCount = list.filter(
        (x) => x.daysListed !== null && x.daysListed <= 180
      ).length;
      const newListingRatioPct =
        list.length > 0
          ? Math.round((newListingCount / list.length) * 1000) / 10
          : 0;

      // Top 3 Brand Monopoly
      const brandSales = new Map<string, { display: string; sales: number }>();
      for (const x of list) {
        const key = (x.brand || "未知品牌").trim().toLowerCase();
        const prev = brandSales.get(key);
        if (prev) prev.sales += x.monthlySales;
        else
          brandSales.set(key, {
            display: x.brand || "未知品牌",
            sales: x.monthlySales,
          });
      }
      const sortedBrands = Array.from(brandSales.values()).sort(
        (a, b) => b.sales - a.sales
      );
      const top3Brands = sortedBrands.slice(0, 3).map((b) => ({
        brand: b.display,
        sales: b.sales,
        sharePct:
          totalMonthlySales > 0
            ? Math.round((b.sales / totalMonthlySales) * 1000) / 10
            : 0,
      }));
      const top3Sum = sortedBrands
        .slice(0, 3)
        .reduce((acc, b) => acc + b.sales, 0);
      const top3MonopolyPct =
        totalMonthlySales > 0
          ? Math.round((top3Sum / totalMonthlySales) * 1000) / 10
          : 0;

      const evergreenCount = list.filter(
        (x) => x.cycleType === "EVERGREEN"
      ).length;
      const forwardCount = list.filter(
        (x) => x.cycleType === "FORWARD_SEASONAL"
      ).length;
      const overdueCount = list.filter(
        (x) => x.cycleType === "OVERDUE_SEASONAL"
      ).length;

      const dominantCycle: MarketCycleType =
        forwardCount >= evergreenCount && forwardCount >= overdueCount
          ? "FORWARD_SEASONAL"
          : overdueCount > evergreenCount
          ? "OVERDUE_SEASONAL"
          : "EVERGREEN";

      const sortedByLead = [...list].sort((a, b) => {
        if (a.isDarkHorse !== b.isDarkHorse) return a.isDarkHorse ? -1 : 1;
        return b.monthlySales - a.monthlySales;
      });

      // Compliance Washout Vacuum Arbitrage (GPSR / PPWR / EPR old-listing delisting window)
      const top10Hot = [...list]
        .sort((a, b) => b.monthlySales - a.monthlySales)
        .slice(0, 10);
      const top10New120dCount = top10Hot.filter(
        (x) => x.daysListed !== null && x.daysListed <= 120
      ).length;
      const top10New120dRatioPct =
        top10Hot.length > 0
          ? Math.round((top10New120dCount / top10Hot.length) * 1000) / 10
          : 0;
      const top10AvgReviews =
        top10Hot.length > 0
          ? Math.round(
              top10Hot.reduce((sum, x) => sum + x.reviewsCount, 0) /
                top10Hot.length
            )
          : 0;

      const isComplianceVacuum =
        totalMonthlySales >= 1500 &&
        top3MonopolyPct < 55 &&
        (top10New120dRatioPct > 50 ||
          (top10Hot.length >= 2 && top10AvgReviews < 80));

      const vacuumReasons: string[] = [];
      if (isComplianceVacuum) {
        vacuumReasons.push(`月销 ${totalMonthlySales.toLocaleString()}`);
        if (top10New120dRatioPct > 50) {
          vacuumReasons.push(
            `Top10 中 ${top10New120dRatioPct.toFixed(0)}% 为 ≤120 天新链接`
          );
        }
        if (top10AvgReviews < 80) {
          vacuumReasons.push(`头部均评仅 ${top10AvgReviews} 条`);
        }
        vacuumReasons.push(`Top3 垄断仅 ${top3MonopolyPct.toFixed(1)}%`);
      }

      return {
        subCategory,
        bigCategory: list[0]?.bigCategory || "全站大盘",
        itemCount: list.length,
        totalMonthlySales,
        totalMonthlyRevenue,
        avgPrice,
        medianPrice,
        avgRating,
        newListingCount,
        newListingRatioPct,
        top10New120dRatioPct,
        top10AvgReviews,
        top3MonopolyPct,
        top3Brands,
        evergreenCount,
        forwardCount,
        overdueCount,
        dominantCycle,
        isComplianceVacuum,
        complianceVacuumReason: vacuumReasons.join(" · "),
        leadItem: sortedByLead[0],
      };
    })
    .sort((a, b) => b.totalMonthlySales - a.totalMonthlySales);
}

/**
 * Compute all Level-2 strategy funnel counts & subcategory aggregation strictly from
 * the currently selected Level-1 cycle subset.
 */
export function computeLevel2Stats(level1Subset: MarketProductRow[]) {
  const subCategories = aggregateSubCategories(level1Subset);
  const vacuumSubMap = new Map(
    subCategories
      .filter((s) => s.isComplianceVacuum)
      .map((s) => [s.subCategory, s.complianceVacuumReason])
  );
  const complianceVacuumCount = level1Subset.filter(
    (i) => i.isComplianceVacuum || vacuumSubMap.has(i.subCategory)
  ).length;
  return {
    allScopeCount: level1Subset.length,
    darkHorseCount: level1Subset.filter((i) => i.isDarkHorse).length,
    painPointCount: level1Subset.filter((i) => i.isPainPointOpportunity).length,
    highTicketLowCompCount: level1Subset.filter((i) => i.isHighTicketLowComp)
      .length,
    complianceVacuumCount,
    complianceVacuumSubCount: vacuumSubMap.size,
    subCategoryCount: subCategories.length,
    subCategories,
  };
}

export function analyzeMarketRows(params: {
  headers: string[];
  rawRows: string[][];
  mapping: MarketColumnMapping;
  site: MarketSite;
  now?: Date;
}): MarketAnalysisResult {
  const { headers, rawRows, mapping, site } = params;
  const now = params.now ?? new Date();

  const headerIndexMap = new Map<string, number>();
  headers.forEach((h, idx) => {
    const key = String(h || "").trim();
    if (key && !headerIndexMap.has(key)) headerIndexMap.set(key, idx);
  });

  // Detect optional per-badge individual columns in SellerSprite 67-field exports
  const individualBadgeCols: Array<{ idx: number; badge: string }> = [];
  headers.forEach((h, idx) => {
    const n = normHeader(h);
    if (!n) return;
    if (/best\s*seller|bsr标|畅销标/.test(n) && !/排名|rank/.test(n)) {
      individualBadgeCols.push({ idx, badge: "Best Seller" });
    } else if (/amazon'?s?\s*choice|ac标/.test(n) && !/关键词|keyword/.test(n)) {
      individualBadgeCols.push({ idx, badge: "Amazon's Choice" });
    } else if (/new\s*release|新品标/.test(n) && !/排名|rank/.test(n)) {
      individualBadgeCols.push({ idx, badge: "New Release" });
    } else if (/^(a\+|a\+页面|a\+描述|是否a\+|ebc)$/.test(n) || n.includes("a+页面")) {
      individualBadgeCols.push({ idx, badge: "A+" });
    } else if (/^(视频|video|主图视频|是否有视频)$/.test(n) || n.includes("主图视频")) {
      individualBadgeCols.push({ idx, badge: "Video" });
    } else if (/^(sp广告|sponsored|是否sp广告|广告标)$/.test(n)) {
      individualBadgeCols.push({ idx, badge: "SP广告" });
    }
  });

  const getCell = (row: string[], field: MarketColumnKey): string => {
    const colName = mapping[field];
    if (!colName) return "";
    const idx = headerIndexMap.get(colName);
    if (idx === undefined) return "";
    return String(row[idx] ?? "").trim();
  };

  const seenAsins = new Set<string>();
  const items: MarketProductRow[] = [];
  let skippedRows = 0;

  const minDarkHorsePrice = site === "DE" ? 12 : 10;
  const minHighTicket = site === "DE" ? 18 : 15;
  const maxHighTicket = site === "DE" ? 50 : 45;

  rawRows.forEach((row, idx) => {
    const nonEmptyCount = row.filter((c) => String(c ?? "").trim() !== "").length;
    if (nonEmptyCount === 0) {
      skippedRows += 1;
      return;
    }

    const asinRaw = getCell(row, "asin").toUpperCase();
    const title = getCell(row, "title");
    if (isSummaryOrInvalidAsin(asinRaw, title)) {
      skippedRows += 1;
      return;
    }
    if (seenAsins.has(asinRaw)) {
      skippedRows += 1;
      return;
    }
    seenAsins.add(asinRaw);

    const brand = getCell(row, "brand") || "未知品牌";
    const imageUrl = getCell(row, "imageUrl");
    const categoryPath = getCell(row, "categoryPath");
    const bigCategory = getCell(row, "bigCategory") || "全站大盘";
    const subCategory = extractSubCategoryFallback(
      getCell(row, "subCategory"),
      categoryPath,
      bigCategory
    );

    const monthlySales = Math.max(
      0,
      Math.round(parseLocalizedNumber(getCell(row, "monthlySales")))
    );
    const salesGrowthRatePct = parseGrowthRatePct(
      getCell(row, "salesGrowthRate")
    );
    const price = Math.max(
      0,
      Math.round(parseLocalizedNumber(getCell(row, "price")) * 100) / 100
    );
    const rawRevenue = parseLocalizedNumber(getCell(row, "monthlyRevenue"));
    const monthlyRevenue =
      rawRevenue > 0
        ? Math.round(rawRevenue * 100) / 100
        : Math.round(monthlySales * price * 100) / 100;
    const reviewsCount = Math.max(
      0,
      Math.round(parseLocalizedNumber(getCell(row, "reviewsCount")))
    );
    const ratingRaw = parseLocalizedNumber(getCell(row, "rating"));
    const rating =
      ratingRaw > 0 && ratingRaw <= 5 ? Math.round(ratingRaw * 10) / 10 : 0;
    const fbaFee = Math.max(
      0,
      Math.round(parseLocalizedNumber(getCell(row, "fbaFee")) * 100) / 100
    );

    const rawListingDate = parseListingDate(getCell(row, "listingDate"));
    const rawDaysStr = getCell(row, "daysListed");
    const parsedDays = rawDaysStr
      ? Math.max(0, Math.round(parseLocalizedNumber(rawDaysStr)))
      : null;
    const reconciledDate = resolveLaunchDateAndDays({
      listingDate: rawListingDate,
      daysSinceLaunch: parsedDays,
      now,
    });
    const listingDate = reconciledDate.listingDate;
    const daysListed = reconciledDate.daysSinceLaunch;

    const sellersCount = Math.max(
      1,
      Math.round(parseLocalizedNumber(getCell(row, "sellersCount")) || 1)
    );
    const sellerOrigin = getCell(row, "sellerOrigin").toUpperCase();
    const packageWeightRaw = getCell(row, "packageWeight");
    const weightG = parsePackageWeightToGrams(packageWeightRaw);
    const packageDimensionsRaw = getCell(row, "packageDimensions");
    const dims = parsePackageDimensionsToCm(packageDimensionsRaw);
    const sizeTier = getCell(row, "sizeTier");

    // Extended SellerSprite 67-field extraction
    const acKeyword = getCell(row, "acKeyword");
    const monthlyNewReviews = Math.max(
      0,
      Math.round(parseLocalizedNumber(getCell(row, "monthlyNewReviews")))
    );
    const variationCount = Math.max(
      1,
      Math.round(parseLocalizedNumber(getCell(row, "variationCount")) || 1)
    );
    const sellerType = getCell(row, "sellerType");
    const isAmazonRetail = detectAmazonRetail(sellerType, brand);

    const badgeSet = new Set<string>(
      parseCombinedListingBadges(getCell(row, "listingBadges"))
    );
    if (acKeyword) badgeSet.add("Amazon's Choice");
    for (const col of individualBadgeCols) {
      const val = String(row[col.idx] ?? "").trim();
      if (isTruthyBadgeCell(val)) {
        badgeSet.add(col.badge);
      }
    }
    const listingBadges = Array.from(badgeSet);

    const bulletPoints = getCell(row, "bulletPoints");
    const techSpecs = getCell(row, "techSpecs");

    const cycle = classifyMarketItemCycle(title, categoryPath, subCategory, now);

    // Level-2 Strategy 1: 🔥 黑马新爆品 (daysListed <= 180 && sales >= 300 && reviews <= 150 && price >= £10 / €12)
    const isDarkHorse =
      daysListed !== null &&
      daysListed <= 180 &&
      monthlySales >= 300 &&
      reviewsCount <= 150 &&
      price >= minDarkHorsePrice;

    // Level-2 Strategy 2: 🛠️ 痛点微创新 (sales >= 300 && rating < 4.1)
    const isPainPointOpportunity =
      monthlySales >= 300 && rating > 0 && rating < 4.1;

    // Level-2 Strategy 3: 💎 高客单防跟卖 (price £15–£45 / €18–€50 && sellers <= 2 && !Amazon retail)
    const isHighTicketLowComp =
      !isAmazonRetail &&
      sellersCount <= 2 &&
      price >= minHighTicket &&
      price <= maxHighTicket;

    items.push({
      rowIndex: idx + 1,
      site,
      currency: site === "DE" ? "EUR" : "GBP",
      asin: asinRaw,
      title: title || `${brand} ${asinRaw}`,
      brand,
      imageUrl,
      categoryPath,
      bigCategory,
      subCategory,
      monthlySales,
      salesGrowthRatePct,
      monthlyRevenue,
      price,
      reviewsCount,
      rating,
      fbaFee,
      listingDate,
      daysListed,
      sellersCount,
      sellerOrigin,
      packageWeightRaw,
      weightG,
      packageDimensionsRaw,
      lengthCm: dims.lengthCm,
      widthCm: dims.widthCm,
      heightCm: dims.heightCm,
      sizeTier,
      acKeyword,
      monthlyNewReviews,
      variationCount,
      sellerType,
      isAmazonRetail,
      listingBadges,
      bulletPoints,
      techSpecs,
      ...cycle,
      isDarkHorse,
      isPainPointOpportunity,
      isHighTicketLowComp,
      isComplianceVacuum: false,
      complianceVacuumReason: "",
    });
  });

  const subCategories = aggregateSubCategories(items);
  const vacuumSubMap = new Map(
    subCategories
      .filter((s) => s.isComplianceVacuum)
      .map((s) => [s.subCategory, s.complianceVacuumReason])
  );
  for (const item of items) {
    const reason = vacuumSubMap.get(item.subCategory);
    if (reason !== undefined) {
      item.isComplianceVacuum = true;
      item.complianceVacuumReason = reason;
    }
  }

  const summary = {
    totalCount: items.length,
    evergreenCount: items.filter((i) => i.cycleType === "EVERGREEN").length,
    forwardCount: items.filter((i) => i.cycleType === "FORWARD_SEASONAL").length,
    overdueCount: items.filter((i) => i.cycleType === "OVERDUE_SEASONAL").length,
    darkHorseCount: items.filter((i) => i.isDarkHorse).length,
    painPointCount: items.filter((i) => i.isPainPointOpportunity).length,
    highTicketLowCompCount: items.filter((i) => i.isHighTicketLowComp).length,
    complianceVacuumCount: items.filter((i) => i.isComplianceVacuum).length,
    complianceVacuumSubCount: vacuumSubMap.size,
    subCategoryCount: subCategories.length,
    totalMonthlySales: items.reduce((s, i) => s + i.monthlySales, 0),
  };

  return { items, skippedRows, subCategories, summary };
}

/**
 * Cleanly extract a core search keyword from an Amazon listing title (stripping leading brand & noise).
 */
export function extractCoreKeywordFromTitle(
  title: string,
  brand?: string
): string {
  let clean = String(title || "").trim();
  if (brand && brand !== "未知品牌" && brand.length >= 2) {
    const escaped = brand.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    clean = clean.replace(new RegExp(`^${escaped}\\s*[-–:|,]?\\s*`, "i"), "");
  }
  // Cut at common title separators (- , | () 【】) and take top 5–6 meaningful words
  const primarySegment = clean.split(/\s*[,|–—/()【】\[\]]\s*/)[0] || clean;
  const words = primarySegment
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^\d+(pack|pcs|set|er|st|cm|mm|ml|g)$/i.test(w));
  return words.slice(0, 6).join(" ").trim() || title.slice(0, 48).trim();
}

export interface MarketAiDirection {
  directionTitle: string;
  ukKeyword: string;
  deKeyword: string;
  subCategory: string;
  cycleType: "EVERGREEN" | "SEASONAL";
  peakMonths: string;
  opportunityLogic: string;
  differentiationTips: string;
  sourcing1688Tips: string;
  sourcing1688Keyword: string;
  referenceAsins: string[];
  ukPriceRange?: string;
  dePriceRange?: string;
}

/**
 * Build a complete ResearchFormInput payload unifying Basic Info + Blocks A, B, and C
 * identically to off-site radar adoption (zero fragmentation, zero manual re-entry).
 */
export function buildResearchDraftFromMarketItem(params: {
  targetItem: MarketProductRow;
  allItems: MarketProductRow[];
  fileName?: string;
  customName?: string;
  translatedNameCn?: string;
  translatedSubCategoryCn?: string;
  aiDirection?: MarketAiDirection | null;
  now?: Date;
}): ResearchFormInput {
  const {
    targetItem,
    allItems,
    fileName,
    customName,
    translatedNameCn,
    translatedSubCategoryCn,
    aiDirection,
  } = params;
  const now = params.now ?? new Date();
  const site = targetItem.site;
  const currSymbol = site === "DE" ? "€" : "£";

  // Step 3 (Block B): Batch-import ALL sample ASINs belonging to the EXACT same subCategory with full extended fields!
  const sameSubItems = allItems
    .filter((x) => x.subCategory === targetItem.subCategory)
    .sort((a, b) => b.monthlySales - a.monthlySales)
    .slice(0, 150);

  const competitors: CompetitorInput[] = sameSubItems.map((c) => ({
    site: c.site,
    asin: c.asin,
    brand: c.brand || "未知品牌",
    title: c.title,
    imageUrl: c.imageUrl || "",
    price: c.price,
    currency: c.currency,
    monthlySales: c.monthlySales,
    reviewsCount: c.reviewsCount,
    rating: c.rating,
    sellersCount: Math.max(1, c.sellersCount || 1),
    fbaFee: c.fbaFee,
    weightG: c.weightG,
    lengthCm: c.lengthCm,
    widthCm: c.widthCm,
    heightCm: c.heightCm,
    listingDate: c.listingDate || "",
    daysSinceLaunch: c.daysListed,
    subCategory: c.subCategory || "",
    bsrRank: null,
    salesGrowthRatePct: c.salesGrowthRatePct,
    sizeTier: c.sizeTier || "",
    cycleType: c.cycleType,
    cycleBadge: c.cycleBadge,
    monthlyNewReviews: c.monthlyNewReviews,
    variationCount: c.variationCount,
    sellerOrigin: c.sellerOrigin || "",
    listingBadges: c.listingBadges || [],
    bulletPoints: c.bulletPoints || "",
    techSpecs: c.techSpecs || "",
  }));

  // Step 1 (Basic Archive): Prefer AC keyword or clean extracted keyword
  const extractedKw =
    targetItem.acKeyword?.trim() ||
    extractCoreKeywordFromTitle(targetItem.title, targetItem.brand);
  const ukKeyword =
    aiDirection?.ukKeyword?.trim() ||
    (site === "UK" ? extractedKw : extractedKw);
  const deKeyword =
    aiDirection?.deKeyword?.trim() || (site === "DE" ? extractedKw : "");

  // Step 2 (Block A): Trend type, peak months, live daysToPeak, and same-subcategory price distribution (Median + Average)
  const isSeasonal =
    aiDirection?.cycleType === "SEASONAL" ||
    targetItem.cycleType === "FORWARD_SEASONAL" ||
    targetItem.cycleType === "OVERDUE_SEASONAL";

  const trendStatus: TrendStatus = isSeasonal
    ? "SEASONAL"
    : (targetItem.salesGrowthRatePct ?? 0) >= 20
    ? "RISING"
    : "STEADY";

  const peakMonths =
    aiDirection?.peakMonths?.trim() ||
    targetItem.inferredPeakMonths ||
    "全年平稳";
  const daysCalc = calculateDaysToPeak(peakMonths, now);

  const subPriceStats = computePriceDistribution(
    sameSubItems.map((x) => x.price),
    { minPrice: 3, maxPrice: 10000 }
  );
  const subMedianPrice =
    subPriceStats?.median ?? medianOf(sameSubItems.map((x) => x.price));
  const subAvgPrice = subPriceStats?.average ?? subMedianPrice;
  const targetPrice = targetItem.price > 0 ? targetItem.price : subMedianPrice;

  const subTotalSales = sameSubItems.reduce((s, x) => s + x.monthlySales, 0);
  const cnSellers = sameSubItems.filter(
    (x) =>
      x.sellerOrigin.toUpperCase() === "CN" ||
      x.sellerOrigin.includes("中国") ||
      x.sellerOrigin.toUpperCase() === "HK"
  ).length;
  const cnRatioStr =
    sameSubItems.length > 0
      ? `CN 卖家占比 ${Math.round((cnSellers / sameSubItems.length) * 100)}%（${cnSellers}/${sameSubItems.length}）`
      : "";

  const displaySubName = translatedSubCategoryCn?.trim()
    ? `${translatedSubCategoryCn.trim()} (${targetItem.subCategory})`
    : targetItem.subCategory;

  const priceSourceLabel = `大盘同小类目实测（${sameSubItems.length} 款，中位 ${currSymbol}${subMedianPrice.toFixed(
    2
  )} / 均价 ${currSymbol}${subAvgPrice.toFixed(2)}）`;

  // Format canonical structured Block A notes so BlockOffSite renders identical cards + median/avg price distribution!
  const canonicalOffsiteNotes = serializeStructuredOffsiteNotes({
    searchStrength: `【大盘导入】来源：${fileName || "卖家精灵大盘导出"} · 小类目「${displaySubName}」共 ${sameSubItems.length} 款竞品，月总销 ${subTotalSales.toLocaleString()} 件；标杆 ASIN ${targetItem.asin} 月销 ${targetItem.monthlySales.toLocaleString()} 件${
      targetItem.salesGrowthRatePct !== null
        ? `（环比 ${targetItem.salesGrowthRatePct >= 0 ? "+" : ""}${targetItem.salesGrowthRatePct.toFixed(1)}%）`
        : ""
    }。`,
    conversionLogic:
      aiDirection?.opportunityLogic ||
      `目标单品售价 ${currSymbol}${targetItem.price.toFixed(2)}（评分 ${
        targetItem.rating || "-"
      }★ · ${targetItem.reviewsCount} 评 · 上架 ${
        targetItem.daysListed ?? "-"
      } 天），${targetItem.acKeyword ? `AC 核心词「${targetItem.acKeyword}」带动自然流量，` : ""}已同步导入同小类目全部 ${competitors.length} 款样本供深度对比。`,
    marketContext: `${targetItem.cycleBadge}${
      targetItem.matchedSeasonKeyword
        ? `（命中特征词：${targetItem.matchedSeasonKeyword}）`
        : ""
    }；小类目实测零售中位数 ${currSymbol}${subMedianPrice.toFixed(
      2
    )}、均价 ${currSymbol}${subAvgPrice.toFixed(2)}${
      cnRatioStr ? `；${cnRatioStr}` : ""
    }${
      targetItem.sizeTier ? `；官方尺寸分段：${targetItem.sizeTier}` : ""
    }。`,
    sellingPoint:
      aiDirection?.differentiationTips ||
      (targetItem.bulletPoints
        ? `参考头部竞品核心卖点并针对低分差评微创新（已在区块 B 自动提炼高频材质与参数特征）。`
        : `建议聚焦差异化包装、材质升级与组合套装，优先控制尺寸在「${
            targetItem.sizeTier || "标准包裹"
          }」档位内降低 FBA 尾程费。`),
    gbpPriceSource:
      site === "UK" ? priceSourceLabel : "暂无英国大盘参考（可点击自动检测站外信号）",
    eurPriceSource:
      site === "DE" ? priceSourceLabel : "暂无德国大盘参考（可点击自动检测站外信号）",
    gbpPriceStats: site === "UK" ? subPriceStats : null,
    eurPriceStats: site === "DE" ? subPriceStats : null,
    checkedAt: now.toISOString().slice(0, 16).replace("T", " "),
  });

  // Step 4 (Block C): Direct real FBA fee, dimensions (cm), weight (g), sizeTier, and target price
  const fx = site === "DE" ? 7.8 : 9.2;
  const roughPurchaseEstimate =
    targetPrice > 0
      ? Math.max(8, Math.round(targetPrice * fx * 0.22 * 10) / 10)
      : 20;

  const cleanZhName =
    customName?.trim() ||
    aiDirection?.directionTitle?.trim() ||
    translatedNameCn?.trim() ||
    `${translatedSubCategoryCn?.trim() || targetItem.subCategory} · ${extractedKw}`;

  return {
    name: cleanZhName.slice(0, 80),
    imageUrl: targetItem.imageUrl || "",
    targetSite: site,
    status: "RESEARCHING",
    dataOrigin: "大盘导入",
    fbaSizeTier: targetItem.sizeTier || "",
    ukKeyword,
    deKeyword,
    trendStatus,
    peakMonths,
    daysToPeak: daysCalc.daysToPeak,
    offsiteSources: ["Google Shopping"],
    offsiteMaxPriceGbp:
      site === "UK" && subMedianPrice > 0 ? subMedianPrice : null,
    offsiteMaxPriceEur:
      site === "DE" && subMedianPrice > 0 ? subMedianPrice : null,
    offsiteNotes: canonicalOffsiteNotes,
    trendData: null,
    complianceVacuumFlag: Boolean(targetItem.isComplianceVacuum),
    ukReturnRatePct: 5,
    deReturnRatePct: 10,
    painPoints: aiDirection?.differentiationTips || "",
    vocRawReviewsText: "",
    aiMarketSummary: aiDirection?.opportunityLogic || "",
    aiPackagingAdvice: aiDirection?.differentiationTips
      ? [
          {
            title: "大盘 AI 差异化微创新建议",
            action: aiDirection.differentiationTips,
            bomSuggestion: targetItem.sizeTier
              ? `控制包装在「${targetItem.sizeTier}」档位内`
              : "按目标 FBA 尺寸分段控制自包装尺寸",
            requirementType: "AI_SUGGESTED",
          },
        ]
      : [],
    aiCompliancePrecheck: [],
    competitors,
    sourcingUrl: "",
    purchasePriceRmb: roughPurchaseEstimate,
    packagingCostRmb: 2.5,
    qcLaborCostRmb: 1.2,
    lengthCm: targetItem.lengthCm > 0 ? targetItem.lengthCm : 20,
    widthCm: targetItem.widthCm > 0 ? targetItem.widthCm : 12,
    heightCm: targetItem.heightCm > 0 ? targetItem.heightCm : 6,
    weightG: targetItem.weightG > 0 ? targetItem.weightG : 300,
    shippingRateRmbPerKg: 18,
    peakSeasonStartDate:
      targetItem.cycleType === "FORWARD_SEASONAL"
        ? targetItem.inferredPeakStartDate
        : "",
    supplierLeadTimeDays: 7,
    ukTargetPriceGbp: site === "UK" ? targetPrice : 0,
    ukExchangeRate: 9.2,
    deTargetPriceEur: site === "DE" ? targetPrice : 0,
    deExchangeRate: 7.8,
    commissionRate: 15,
    ukFbaFeeGbp: site === "UK" ? targetItem.fbaFee : 0,
    deFbaFeeEur: site === "DE" ? targetItem.fbaFee : 0,
    fbaFeeAutoSync: false, // Preserve exact SellerSprite FBA fee in Block C!
    adRate: 12,
    attrHasBattery: false,
    attrFoodOrChild: false,
    attrHasBrandOrDesign: false,
    patentChecked: false,
    ukcaChecked: false,
    ceEprChecked: false,
  };
}
