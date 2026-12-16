"use client";

import { useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import Papa from "papaparse";
import {
  AlertTriangle,
  ArrowDown,
  BarChart3,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ExternalLink,
  FileSpreadsheet,
  Flame,
  Gem,
  Layers,
  Loader2,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Wrench,
  X,
} from "lucide-react";
import {
  analyzeMarketRows,
  autoMapMarketColumns,
  buildResearchDraftFromMarketItem,
  computeLevel2Stats,
  detectHeaderRowIndex,
  detectSiteFromHeadersAndName,
  MARKET_COLUMN_DEFS,
  type MarketAiDirection,
  type MarketColumnKey,
  type MarketCycleType,
  type MarketFunnelKey,
  type MarketProductRow,
  type MarketSite,
  type ParsedMarketSheet,
  type SubCategoryOpportunityRow,
} from "@/lib/market-analyzer";
import { build1688SearchUrl } from "@/lib/sourcing";
import { lookupCrossBorderDictionary } from "@/lib/translation-dict";
import type { SerializedResearch } from "@/lib/research-serializer";
import { CustomSelect } from "./CustomSelect";
import {
  BilingualText,
  useBilingualTranslations,
  useTranslationContext,
} from "./TranslationProvider";
import {
  UnifiedProductTable,
  type UnifiedProductRow,
  type UnifiedSortDir,
  type UnifiedSortField,
} from "./UnifiedProductTable";

interface Props {
  onAdopted: (created: SerializedResearch, detailMsg: string) => void;
  existingAsins?: Set<string>;
}

type SortKey =
  | "sales_desc"
  | "growth_desc"
  | "rating_asc"
  | "days_asc"
  | "price_desc"
  | "reviews_asc";

const PAGE_SIZE = 25;

const LEVEL1_LABELS: Record<"ALL" | MarketCycleType, string> = {
  ALL: "全部大盘样本",
  EVERGREEN: "全年常青（随时发海运）",
  FORWARD_SEASONAL: "前瞻季节（海运黄金期）",
  OVERDUE_SEASONAL: "过季/临期预警（慎发海运）",
};

const LEVEL2_FUNNEL_TABS: Array<{
  key: MarketFunnelKey;
  emoji: string;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    key: "ALL_SCOPE",
    emoji: "",
    label: "全部当前范围",
    desc: "显示所选周期范围内的全部单品",
    icon: Layers,
  },
  {
    key: "DARK_HORSE",
    emoji: "🔥",
    label: "黑马新爆品",
    desc: "≤180天 · 月销≥300 · 评≤150 · 达标客单价",
    icon: Flame,
  },
  {
    key: "PAIN_POINT",
    emoji: "🛠️",
    label: "痛点微创新",
    desc: "月销≥300 且 评分<4.1★",
    icon: Wrench,
  },
  {
    key: "HIGH_TICKET_LOW_COMP",
    emoji: "💎",
    label: "高客单防跟卖",
    desc: "£15–£45 / €18–€50 · ≤2卖家 · 非自营",
    icon: Gem,
  },
  {
    key: "COMPLIANCE_VACUUM",
    emoji: "🛡️",
    label: "合规洗牌真空",
    desc: "高月销 · 头部多≤120天新品/低评 · 低垄断",
    icon: ShieldCheck,
  },
  {
    key: "SUBCATEGORY_AGG",
    emoji: "📊",
    label: "小类目聚合视图",
    desc: "按小类目聚合垄断度与新品占比",
    icon: BarChart3,
  },
];

async function decodeCsvTextSmart(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const utf8Text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
  const replacementCount = (utf8Text.match(/\uFFFD/g) || []).length;
  if (replacementCount > 4) {
    try {
      return new TextDecoder("gbk", { fatal: false }).decode(buf);
    } catch {
      return utf8Text;
    }
  }
  return utf8Text;
}

async function parseSpreadsheetFile(file: File): Promise<ParsedMarketSheet> {
  const lowerName = file.name.toLowerCase();
  let matrix: string[][] = [];

  if (lowerName.endsWith(".csv") || file.type === "text/csv") {
    const csvText = await decodeCsvTextSmart(file);
    const parsed = Papa.parse<string[]>(csvText, {
      header: false,
      skipEmptyLines: "greedy",
    });
    matrix = (parsed.data || []).map((row) =>
      Array.isArray(row) ? row.map((cell) => String(cell ?? "").trim()) : []
    );
  } else {
    const buf = await file.arrayBuffer();
    const workbook = XLSX.read(buf, { type: "array", cellDates: false });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error("未在表格文件中检测到工作表（Sheet）");
    }
    const sheet = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: "",
      raw: false,
    });
    matrix = rows.map((row) =>
      Array.isArray(row) ? row.map((cell) => String(cell ?? "").trim()) : []
    );
  }

  if (matrix.length < 2) {
    throw new Error("表格内容为空或行数不足，请确认导入的是卖家精灵产品导出表");
  }

  const headerIdx = detectHeaderRowIndex(matrix);
  const headers = (matrix[headerIdx] || []).map((h, i) => {
    const cleaned = String(h || "")
      .replace(/^\uFEFF/, "")
      .replace(/[\r\n]+/g, " ")
      .trim();
    return cleaned || `未命名列_${i + 1}`;
  });
  const rawRows = matrix.slice(headerIdx + 1);
  const detectedSite = detectSiteFromHeadersAndName(headers, file.name);
  const mapping = autoMapMarketColumns(headers);

  return {
    fileName: file.name,
    headers,
    rawRows,
    detectedSite,
    mapping,
  };
}

export function MarketDataAnalyzer({ onAdopted, existingAsins }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { bilingualEnabled, translateImmediate, getTranslation, translating } =
    useTranslationContext();

  const [expanded, setExpanded] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  const [sheet, setSheet] = useState<ParsedMarketSheet | null>(null);
  const [site, setSite] = useState<MarketSite>("UK");
  const [showMappingBar, setShowMappingBar] = useState(false);

  // Strict 2-Level Parent-Child Filtering:
  // Level 1 (Cycle Scope): ALL / EVERGREEN / FORWARD_SEASONAL / OVERDUE_SEASONAL
  // Level 2 (Strategy Funnel): ALL_SCOPE / DARK_HORSE / PAIN_POINT / HIGH_TICKET_LOW_COMP / SUBCATEGORY_AGG
  const [cycleFilter, setCycleFilter] = useState<"ALL" | MarketCycleType>(
    "ALL"
  );
  const [activeFunnel, setActiveFunnel] =
    useState<MarketFunnelKey>("ALL_SCOPE");
  const [subCategoryFilter, setSubCategoryFilter] = useState<string>("ALL");
  const [vacuumSubOnly, setVacuumSubOnly] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("sales_desc");
  const [tableSort, setTableSort] = useState<{
    field: UnifiedSortField;
    dir: UnifiedSortDir;
    active: boolean;
  }>({ field: "monthlySales", dir: "desc", active: false });
  const [page, setPage] = useState(1);

  // AI Report state
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiReport, setAiReport] = useState<{
    modelUsed: string;
    analyzedCount: number;
    poolSaved: { addedCount: number; updatedCount: number };
    directions: MarketAiDirection[];
  } | null>(null);

  // Adopt state
  const [adoptingKey, setAdoptingKey] = useState<string | null>(null);
  const [adoptedKeys, setAdoptedKeys] = useState<Set<string>>(new Set());

  const handleSelectLevel1Cycle = (next: "ALL" | MarketCycleType) => {
    setCycleFilter((prev) => (next !== "ALL" && prev === next ? "ALL" : next));
    setSubCategoryFilter("ALL");
    setPage(1);
  };

  const handleFile = async (file: File) => {
    setParsing(true);
    setParseError(null);
    setAiReport(null);
    setAiError(null);
    try {
      const parsed = await parseSpreadsheetFile(file);
      setSheet(parsed);
      setSite(parsed.detectedSite);
      setCycleFilter("ALL");
      setSubCategoryFilter("ALL");
      setSearchQuery("");
      setPage(1);
      setExpanded(true);

      // Default to Dark Horse if matches exist in ALL scope, otherwise ALL_SCOPE
      const preview = analyzeMarketRows({
        headers: parsed.headers,
        rawRows: parsed.rawRows,
        mapping: parsed.mapping,
        site: parsed.detectedSite,
      });
      if (preview.summary.darkHorseCount > 0) {
        setActiveFunnel("DARK_HORSE");
      } else if (preview.summary.painPointCount > 0) {
        setActiveFunnel("PAIN_POINT");
      } else {
        setActiveFunnel("ALL_SCOPE");
      }
    } catch (err) {
      setParseError(
        err instanceof Error ? err.message : "解析文件失败，请确认文件格式为 .xlsx / .xls / .csv"
      );
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const analysis = useMemo(() => {
    if (!sheet) return null;
    return analyzeMarketRows({
      headers: sheet.headers,
      rawRows: sheet.rawRows,
      mapping: sheet.mapping,
      site,
    });
  }, [sheet, site]);

  const mappedColumnsCount = useMemo(() => {
    if (!sheet) return 0;
    return Object.values(sheet.mapping).filter(Boolean).length;
  }, [sheet]);

  // Level-1 Subset (strict parent filter for ALL Level-2 tabs, dropdowns & table rows)
  const level1Subset = useMemo(() => {
    if (!analysis) return [];
    if (cycleFilter === "ALL") return analysis.items;
    return analysis.items.filter((item) => item.cycleType === cycleFilter);
  }, [analysis, cycleFilter]);

  // Level-2 Dynamic Counts & Subcategory Aggregations strictly computed from level1Subset
  const level2Stats = useMemo(
    () => computeLevel2Stats(level1Subset),
    [level1Subset]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const list = level1Subset.filter((item) => {
      if (activeFunnel === "DARK_HORSE" && !item.isDarkHorse) return false;
      if (activeFunnel === "PAIN_POINT" && !item.isPainPointOpportunity)
        return false;
      if (
        activeFunnel === "HIGH_TICKET_LOW_COMP" &&
        !item.isHighTicketLowComp
      ) {
        return false;
      }
      if (activeFunnel === "COMPLIANCE_VACUUM" && !item.isComplianceVacuum) {
        return false;
      }
      if (
        subCategoryFilter !== "ALL" &&
        item.subCategory !== subCategoryFilter
      ) {
        return false;
      }
      if (q) {
        const zhTitle = getTranslation(item.title) || "";
        const zhSub = getTranslation(item.subCategory) || "";
        const hay =
          `${item.asin} ${item.title} ${zhTitle} ${item.brand} ${item.subCategory} ${zhSub} ${item.bigCategory} ${item.acKeyword}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (tableSort.active) {
        const dir = tableSort.dir === "asc" ? 1 : -1;
        let diff = 0;
        switch (tableSort.field) {
          case "price":
            diff = a.price - b.price;
            break;
          case "monthlySales":
            diff = a.monthlySales - b.monthlySales;
            break;
          case "rating":
            diff = (a.rating || 0) - (b.rating || 0);
            break;
          case "reviewsCount":
            diff = a.reviewsCount - b.reviewsCount;
            break;
          case "daysSinceLaunch":
            diff = (a.daysListed ?? 99999) - (b.daysListed ?? 99999);
            break;
          case "sellersCount":
            diff = a.sellersCount - b.sellersCount;
            break;
        }
        if (diff !== 0) return diff * dir;
        return b.monthlySales - a.monthlySales;
      }

      switch (sortBy) {
        case "growth_desc":
          return (b.salesGrowthRatePct ?? -9999) - (a.salesGrowthRatePct ?? -9999);
        case "rating_asc":
          return (a.rating || 99) - (b.rating || 99);
        case "days_asc":
          return (a.daysListed ?? 99999) - (b.daysListed ?? 99999);
        case "price_desc":
          return b.price - a.price;
        case "reviews_asc":
          return a.reviewsCount - b.reviewsCount;
        case "sales_desc":
        default:
          return b.monthlySales - a.monthlySales;
      }
    });
  }, [
    level1Subset,
    activeFunnel,
    subCategoryFilter,
    searchQuery,
    sortBy,
    tableSort,
    getTranslation,
  ]);

  const filteredSubCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return level2Stats.subCategories.filter((sub) => {
      if (vacuumSubOnly && !sub.isComplianceVacuum) return false;
      if (q) {
        const zhSub = getTranslation(sub.subCategory) || "";
        const hay = `${sub.subCategory} ${zhSub} ${sub.bigCategory} ${sub.top3Brands
          .map((b) => b.brand)
          .join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [level2Stats.subCategories, vacuumSubOnly, searchQuery, getTranslation]);

  const totalRows =
    activeFunnel === "SUBCATEGORY_AGG"
      ? filteredSubCategories.length
      : filteredProducts.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  const pagedProducts = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredProducts.slice(start, start + PAGE_SIZE);
  }, [filteredProducts, safePage]);

  const pagedSubCategories = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredSubCategories.slice(start, start + PAGE_SIZE);
  }, [filteredSubCategories, safePage]);

  // Immediate Auto-Translation on Import & Page Turn:
  // Priority 1: Current page's 25 product titles, subcategories & size tiers
  // Priority 2: ALL visible subcategories in the dropdown (top 80) & Subcategory Aggregation view
  const visibleTranslatableTexts = useMemo(() => {
    const texts: string[] = [];
    for (const p of pagedProducts) {
      if (p.title) texts.push(p.title);
      if (p.subCategory) texts.push(p.subCategory);
      if (p.sizeTier) texts.push(p.sizeTier);
    }
    for (const s of pagedSubCategories) {
      if (s.subCategory) texts.push(s.subCategory);
      if (s.bigCategory) texts.push(s.bigCategory);
    }
    for (const s of level2Stats.subCategories.slice(0, 80)) {
      if (s.subCategory) texts.push(s.subCategory);
      if (s.bigCategory) texts.push(s.bigCategory);
    }
    return texts;
  }, [pagedProducts, pagedSubCategories, level2Stats.subCategories]);

  useBilingualTranslations(
    visibleTranslatableTexts,
    site === "DE" ? "de" : "en"
  );

  // Build unified rows + fast lookup map for Market mode
  const marketItemByRowKey = useMemo(() => {
    const map = new Map<string, MarketProductRow>();
    for (const item of pagedProducts) {
      map.set(`prod-${item.asin}`, item);
    }
    return map;
  }, [pagedProducts]);

  const sameSubCountMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!analysis) return map;
    for (const it of analysis.items) {
      map.set(it.subCategory, (map.get(it.subCategory) ?? 0) + 1);
    }
    return map;
  }, [analysis]);

  const unifiedMarketRows: UnifiedProductRow[] = useMemo(
    () =>
      pagedProducts.map((item) => ({
        rowKey: `prod-${item.asin}`,
        site: item.site,
        currency: item.currency,
        asin: item.asin,
        brand: item.brand,
        title: item.title,
        imageUrl: item.imageUrl,
        subCategory: item.subCategory,
        sellerOrigin: item.sellerOrigin,
        isAmazonRetail: item.isAmazonRetail,
        listingBadges: item.listingBadges,
        cycleType: item.cycleType,
        cycleBadge: item.cycleBadge,
        matchedSeasonKeyword: item.matchedSeasonKeyword,
        isComplianceVacuum: item.isComplianceVacuum,
        complianceVacuumReason: item.complianceVacuumReason,
        price: item.price,
        fbaFee: item.fbaFee,
        monthlySales: item.monthlySales,
        salesGrowthRatePct: item.salesGrowthRatePct,
        monthlyNewReviews: item.monthlyNewReviews,
        rating: item.rating,
        reviewsCount: item.reviewsCount,
        listingDate: item.listingDate,
        daysSinceLaunch: item.daysListed,
        weightG: item.weightG,
        lengthCm: item.lengthCm,
        widthCm: item.widthCm,
        heightCm: item.heightCm,
        sizeTier: item.sizeTier,
        sellersCount: item.sellersCount,
      })),
    [pagedProducts]
  );

  const handleToggleUnifiedSort = (field: UnifiedSortField) => {
    setTableSort((prev) => {
      if (prev.active && prev.field === field) {
        return { field, dir: prev.dir === "desc" ? "asc" : "desc", active: true };
      }
      const defaultDir: UnifiedSortDir =
        field === "daysSinceLaunch" || field === "reviewsCount" ? "asc" : "desc";
      return { field, dir: defaultDir, active: true };
    });
    setPage(1);
  };

  const activeUnifiedSortField: UnifiedSortField = tableSort.active
    ? tableSort.field
    : sortBy === "rating_asc"
    ? "rating"
    : sortBy === "days_asc"
    ? "daysSinceLaunch"
    : sortBy === "price_desc"
    ? "price"
    : sortBy === "reviews_asc"
    ? "reviewsCount"
    : "monthlySales";

  const activeUnifiedSortDir: UnifiedSortDir = tableSort.active
    ? tableSort.dir
    : sortBy === "rating_asc" || sortBy === "days_asc" || sortBy === "reviews_asc"
    ? "asc"
    : "desc";

  const updateColumnMapping = (key: MarketColumnKey, headerVal: string) => {
    setSheet((prev) =>
      prev ? { ...prev, mapping: { ...prev.mapping, [key]: headerVal } } : prev
    );
    setPage(1);
  };

  const handleRunAiReport = async () => {
    if (!analysis) return;
    const sourcePool =
      activeFunnel === "SUBCATEGORY_AGG"
        ? filteredSubCategories.map((s) => s.leadItem)
        : filteredProducts;
    const top25 = sourcePool.slice(0, 25);

    if (top25.length === 0) {
      setAiError("当前筛选条件下暂无样本可供 AI 提炼，请切换漏斗或清空过滤词");
      return;
    }

    setAiLoading(true);
    setAiError(null);
    try {
      const funnelMeta = LEVEL2_FUNNEL_TABS.find((t) => t.key === activeFunnel);
      const res = await fetch("/api/market-analyze/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          site,
          funnelLabel: `${LEVEL1_LABELS[cycleFilter]} · ${funnelMeta?.label || "大盘挖掘"}`,
          fileName: sheet?.fileName || "",
          topItems: top25.map((it) => ({
            asin: it.asin,
            title: it.title,
            brand: it.brand,
            subCategory: it.subCategory,
            price: it.price,
            monthlySales: it.monthlySales,
            rating: it.rating,
            reviewsCount: it.reviewsCount,
            daysListed: it.daysListed,
            cycleType: it.cycleType,
            fbaFee: it.fbaFee,
            sizeTier: it.sizeTier,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAiError(data.error || "AI 提炼报告失败");
        return;
      }
      setAiReport({
        modelUsed: data.modelUsed || "AI 引擎",
        analyzedCount: data.analyzedCount || top25.length,
        poolSaved: data.poolSaved || { addedCount: 0, updatedCount: 0 },
        directions: data.directions || [],
      });
      window.dispatchEvent(new Event("erp-ai-usage-updated"));
    } catch {
      setAiError("网络异常，调用 AI 提炼报告失败");
    } finally {
      setAiLoading(false);
    }
  };

  const handleAdoptToResearch = async (params: {
    key: string;
    targetItem: MarketProductRow;
    customName?: string;
    aiDirection?: MarketAiDirection | null;
  }) => {
    if (!analysis) return;
    setAdoptingKey(params.key);
    try {
      // Translate product title & subCategory to Chinese first (instant if already cached in SQLite)
      let translatedNameCn = "";
      let translatedSubCategoryCn = "";
      try {
        const toTranslate = [
          params.targetItem.title,
          params.targetItem.subCategory,
        ].filter(Boolean);
        if (toTranslate.length > 0) {
          const translatedMap = await translateImmediate(
            toTranslate,
            site === "DE" ? "de" : "en"
          );
          translatedNameCn = translatedMap[params.targetItem.title] || "";
          translatedSubCategoryCn =
            translatedMap[params.targetItem.subCategory] || "";
        }
      } catch {
        // Non-blocking fallback
      }

      const draft = buildResearchDraftFromMarketItem({
        targetItem: params.targetItem,
        allItems: analysis.items,
        fileName: sheet?.fileName,
        customName: params.customName,
        translatedNameCn,
        translatedSubCategoryCn,
        aiDirection: params.aiDirection,
      });

      const res = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data = await res.json();
      if (!res.ok || !data.item) {
        setParseError(data.error || "纳入调研失败，请稍后重试");
        return;
      }
      const created = data.item as SerializedResearch;
      setAdoptedKeys((prev) => new Set(prev).add(params.key));
      const curr = site === "DE" ? "€" : "£";
      onAdopted(
        created,
        `「${created.name}」已纳入调研（大盘导入）：区块 A 已回填同小类目价格中位数与周期，区块 B 已批量导入 ${draft.competitors.length} 条竞品 ASIN，区块 C 已回填实测 FBA ${curr}${params.targetItem.fbaFee.toFixed(
          2
        )} 与尺寸重量。`
      );
    } catch {
      setParseError("网络异常，纳入选品调研失败");
    } finally {
      setAdoptingKey(null);
    }
  };

  const currSymbol = site === "DE" ? "€" : "£";

  // Subcategory filter options strictly follow Level-1 subset!
  const subCategoryOptions = useMemo(() => {
    if (!analysis) return [{ value: "ALL", label: "全部小类目" }];
    return [
      {
        value: "ALL",
        label: `全部小类目 (${level2Stats.subCategories.length})`,
      },
      ...level2Stats.subCategories.slice(0, 60).map((s) => {
        const zh =
          bilingualEnabled
            ? getTranslation(s.subCategory) ||
              lookupCrossBorderDictionary(s.subCategory)
            : null;
        const displayName =
          zh && zh !== s.subCategory ? `${zh} · ${s.subCategory}` : s.subCategory;
        return {
          value: s.subCategory,
          label: `${displayName} (${s.itemCount}款 · 月销${s.totalMonthlySales.toLocaleString()})`,
          triggerLabel: zh || s.subCategory,
        };
      }),
    ];
  }, [analysis, level2Stats.subCategories, bilingualEnabled, getTranslation]);

  return (
    <section className="rounded-2xl border border-[#E5E7EB] bg-white overflow-hidden">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-[#E5E7EB]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] text-[#111827]">
            <FileSpreadsheet className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-[#111827]">
                全市场大盘导入与爆品挖掘
              </h2>
              <span className="rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 text-[10.5px] font-medium text-[#6B7280]">
                适配卖家精灵 67 字段 .xlsx / .csv · 零 API 消耗
              </span>
              {sheet && analysis && (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700 tabular-nums">
                  已载入 {analysis.summary.totalCount} 款（过滤 {analysis.skippedRows} 行空/汇总）
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[#6B7280] truncate">
              上传英德大盘产品销售表，自动区分常青刚需与过季/前瞻季节品，四维爆品漏斗筛选并一键打通工作台区块 A / B / C
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Site Switcher */}
          <div className="inline-flex rounded-xl border border-[#E5E7EB] bg-[#F3F4F6] p-0.5">
            {(["UK", "DE"] as MarketSite[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => {
                  setSite(s);
                  setPage(1);
                }}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                  site === s
                    ? "bg-white text-[#111827] shadow-xs"
                    : "text-[#6B7280] hover:text-[#111827]"
                }`}
              >
                {s === "UK" ? "英国 UK (£)" : "德国 DE (€)"}
              </button>
            ))}
          </div>

          {sheet && (
            <>
              <button
                type="button"
                onClick={() => setShowMappingBar((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  showMappingBar
                    ? "border-[#111827] bg-[#111827] text-white"
                    : "border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F3F4F6]"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>
                  列映射 ({mappedColumnsCount}/{MARKET_COLUMN_DEFS.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] transition cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>更换文件</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1.5 text-xs font-medium text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
          >
            <span>{expanded ? "收起" : "展开"}</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Hidden File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
        }}
        className="hidden"
      />

      {expanded && (
        <div className="p-6 space-y-5">
          {parseError && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
              <span className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {parseError}
              </span>
              <button
                type="button"
                onClick={() => setParseError(null)}
                className="cursor-pointer opacity-70 hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Drag & Drop Upload Zone when no file loaded */}
          {!sheet ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handleFile(f);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition cursor-pointer ${
                dragging
                  ? "border-[#0071E3] bg-[#F0F7FF]/60"
                  : "border-[#D1D5DB] bg-[#F9FAFB] hover:border-[#111827] hover:bg-[#F3F4F6]/60"
              }`}
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-[#E5E7EB] bg-white text-[#111827]">
                {parsing ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <Upload className="h-5 w-5" />
                )}
              </div>
              <p className="mt-3 text-sm font-semibold text-[#111827]">
                {parsing
                  ? "正在解析多字段大盘数据表..."
                  : "拖拽或点击上传卖家精灵大盘导出表（.xlsx / .xls / .csv）"}
              </p>
              <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-[#6B7280]">
                自动识别 <code>Product-UK-Last-30-days</code> 等 67 字段表格，跳过末尾空行与汇总行，自动换算包装重量(g)与尺寸(cm)，本地 0 额度消耗完成周期分类与四大爆品漏斗筛选。
              </p>
            </div>
          ) : (
            analysis && (
              <>
                {/* Expandable 21-Column Smart Mapping Strip (CustomSelect only) */}
                {showMappingBar && (
                  <div className="rounded-2xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-[#111827]">
                          智能列映射微调（来源：{sheet.fileName}，共检测到 {sheet.headers.length} 列）
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#6B7280]">
                          已内置卖家精灵 {MARKET_COLUMN_DEFS.length} 项核心与扩展字段（含 AC 词、月增评、变体、徽章、亮点与参数）自动匹配，下方数据即时重算
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowMappingBar(false)}
                        className="text-xs text-[#6B7280] hover:text-[#111827] cursor-pointer"
                      >
                        收起映射条
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                      {MARKET_COLUMN_DEFS.map((def) => {
                        const headerOpts = [
                          { value: "", label: "（未映射 / 忽略）" },
                          ...sheet.headers.map((h) => ({
                            value: h,
                            label: h,
                          })),
                        ];
                        return (
                          <div key={def.key}>
                            <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-[#374151]">
                              <span>
                                {def.label}
                                {def.required ? " *" : ""}
                              </span>
                              {sheet.mapping[def.key] ? (
                                <span className="text-[10px] text-emerald-700">
                                  已匹配
                                </span>
                              ) : (
                                <span className="text-[10px] text-[#9CA3AF]">
                                  未匹配
                                </span>
                              )}
                            </label>
                            <CustomSelect
                              ariaLabel={`映射${def.label}`}
                              size="sm"
                              fullWidth
                              value={sheet.mapping[def.key] || ""}
                              onChange={(val) =>
                                updateColumnMapping(def.key, val)
                              }
                              options={headerOpts}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Level 1: 4 Mutually Exclusive Cycle Scope Cards (Sum of 3 cycles === Total Valid Samples) */}
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 tabular-nums">
                    <button
                      type="button"
                      onClick={() => handleSelectLevel1Cycle("ALL")}
                      className={`rounded-xl border p-3.5 text-left transition cursor-pointer ${
                        cycleFilter === "ALL"
                          ? "border-[#111827] bg-[#F9FAFB] ring-1 ring-[#111827]/15"
                          : "border-[#E5E7EB] bg-white hover:bg-[#F9FAFB]"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-medium text-[#6B7280]">
                        <span>全部大盘样本（{site}）</span>
                        <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#374151]">
                          一级总览
                        </span>
                      </div>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-xl font-semibold text-[#111827]">
                          {analysis.summary.totalCount.toLocaleString()}
                        </span>
                        <span className="text-[11px] text-[#9CA3AF]">
                          总月销{" "}
                          {analysis.summary.totalMonthlySales.toLocaleString()}
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectLevel1Cycle("EVERGREEN")}
                      className={`rounded-xl border p-3.5 text-left transition cursor-pointer ${
                        cycleFilter === "EVERGREEN"
                          ? "border-emerald-500 bg-emerald-50/60 ring-1 ring-emerald-500/20"
                          : "border-[#E5E7EB] bg-white hover:bg-[#F9FAFB]"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-medium text-emerald-700">
                        <span>全年常青（随时发海运）</span>
                        <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      </div>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-xl font-semibold text-emerald-700">
                          {analysis.summary.evergreenCount.toLocaleString()}
                        </span>
                        <span className="text-[11px] text-emerald-700/70">
                          {analysis.summary.totalCount > 0
                            ? `${Math.round(
                                (analysis.summary.evergreenCount /
                                  analysis.summary.totalCount) *
                                  100
                              )}%`
                            : "0%"}
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectLevel1Cycle("FORWARD_SEASONAL")}
                      className={`rounded-xl border p-3.5 text-left transition cursor-pointer ${
                        cycleFilter === "FORWARD_SEASONAL"
                          ? "border-[#0071E3] bg-[#F0F7FF]/80 ring-1 ring-[#0071E3]/20"
                          : "border-[#E5E7EB] bg-white hover:bg-[#F9FAFB]"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-medium text-[#0071E3]">
                        <span>前瞻季节（海运黄金期）</span>
                        <span className="h-2 w-2 rounded-full bg-[#0071E3]" />
                      </div>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-xl font-semibold text-[#0071E3]">
                          {analysis.summary.forwardCount.toLocaleString()}
                        </span>
                        <span className="text-[11px] text-[#0071E3]/70">
                          {analysis.summary.totalCount > 0
                            ? `${Math.round(
                                (analysis.summary.forwardCount /
                                  analysis.summary.totalCount) *
                                  100
                              )}%`
                            : "0%"}
                        </span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectLevel1Cycle("OVERDUE_SEASONAL")}
                      className={`rounded-xl border p-3.5 text-left transition cursor-pointer ${
                        cycleFilter === "OVERDUE_SEASONAL"
                          ? "border-red-400 bg-red-50/75 ring-1 ring-red-400/20"
                          : "border-[#E5E7EB] bg-white hover:bg-[#F9FAFB]"
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-medium text-red-700">
                        <span>过季/临期预警（慎发海运）</span>
                        <span className="h-2 w-2 rounded-full bg-red-500" />
                      </div>
                      <div className="mt-1 flex items-baseline gap-2">
                        <span className="text-xl font-semibold text-red-700">
                          {analysis.summary.overdueCount.toLocaleString()}
                        </span>
                        <span className="text-[11px] text-red-600/75">
                          {analysis.summary.totalCount > 0
                            ? `${Math.round(
                                (analysis.summary.overdueCount /
                                  analysis.summary.totalCount) *
                                  100
                              )}%`
                            : "0%"}
                        </span>
                      </div>
                    </button>
                  </div>

                  {/* Parent -> Child Guiding Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2 text-xs tabular-nums">
                    <div className="flex flex-wrap items-center gap-1.5 text-[#374151]">
                      <span className="font-medium text-[#6B7280]">
                        当前筛选范围：
                      </span>
                      <span className="font-semibold text-[#111827]">
                        {LEVEL1_LABELS[cycleFilter]}（
                        {level1Subset.length.toLocaleString()} 款）
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium text-[#0071E3]">
                        <ArrowDown className="h-3.5 w-3.5" />
                        <span>按选品策略细分</span>
                      </span>
                    </div>
                    {cycleFilter !== "ALL" && (
                      <button
                        type="button"
                        onClick={() => handleSelectLevel1Cycle("ALL")}
                        className="text-[11px] font-medium text-[#6B7280] hover:text-[#111827] cursor-pointer"
                      >
                        重置为全部大盘
                      </button>
                    )}
                  </div>

                  {/* Level 2: 6 Strategy Funnel Tabs (100% Recalculated from Active Level-1 Subset) */}
                  <div className="grid grid-cols-1 gap-2 rounded-2xl border border-[#E5E7EB] bg-[#F3F4F6] p-1.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                    {LEVEL2_FUNNEL_TABS.map((tab) => {
                      const Icon = tab.icon;
                      const active = activeFunnel === tab.key;
                      const count =
                        tab.key === "ALL_SCOPE"
                          ? level2Stats.allScopeCount
                          : tab.key === "DARK_HORSE"
                          ? level2Stats.darkHorseCount
                          : tab.key === "PAIN_POINT"
                          ? level2Stats.painPointCount
                          : tab.key === "HIGH_TICKET_LOW_COMP"
                          ? level2Stats.highTicketLowCompCount
                          : tab.key === "COMPLIANCE_VACUUM"
                          ? level2Stats.complianceVacuumCount
                          : level2Stats.subCategoryCount;

                      return (
                        <button
                          key={tab.key}
                          type="button"
                          onClick={() => {
                            setActiveFunnel(tab.key);
                            setPage(1);
                          }}
                          className={`flex items-start gap-2 rounded-xl px-3 py-2.5 text-left transition cursor-pointer ${
                            active
                              ? "border border-gray-200/80 bg-white text-[#111827] shadow-xs"
                              : "border border-transparent text-[#4B5563] hover:text-[#111827]"
                          }`}
                        >
                          <Icon
                            className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${
                              active ? "text-[#111827]" : "text-[#9CA3AF]"
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate text-xs font-semibold">
                                {tab.emoji ? `${tab.emoji} ${tab.label}` : tab.label}
                              </span>
                              <span className="shrink-0 rounded-full bg-[#F3F4F6] px-1.5 py-0.5 text-[10px] font-semibold text-[#111827] tabular-nums">
                                {count.toLocaleString()}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate text-[10.5px] text-[#6B7280]">
                              {tab.desc}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Combination Filter Toolbar + AI Report CTA */}
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[200px]">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          setPage(1);
                        }}
                        placeholder="搜索 ASIN、标题、品牌或小类目..."
                        className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] py-1.5 pl-8.5 pr-3 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                      />
                    </div>

                    {activeFunnel === "SUBCATEGORY_AGG" && (
                      <button
                        type="button"
                        onClick={() => {
                          setVacuumSubOnly((v) => !v);
                          setPage(1);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                          vacuumSubOnly
                            ? "border-indigo-300 bg-indigo-50 text-indigo-800"
                            : "border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F9FAFB]"
                        }`}
                      >
                        <span>🛡️ 仅看合规洗牌真空小类目</span>
                        <span className="rounded-full bg-white/80 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                          {level2Stats.complianceVacuumSubCount}
                        </span>
                      </button>
                    )}

                    {activeFunnel !== "SUBCATEGORY_AGG" && (
                      <>
                        <CustomSelect
                          ariaLabel="按小类目筛选"
                          size="sm"
                          value={subCategoryFilter}
                          onChange={(val) => {
                            setSubCategoryFilter(val);
                            setPage(1);
                          }}
                          unfilteredValue="ALL"
                          menuClassName="min-w-[260px]"
                          options={subCategoryOptions}
                        />

                        <CustomSelect<SortKey>
                          ariaLabel="排序方式"
                          size="sm"
                          value={sortBy}
                          onChange={(val) => {
                            setSortBy(val);
                            setTableSort((prev) => ({ ...prev, active: false }));
                            setPage(1);
                          }}
                          menuClassName="min-w-[172px]"
                          options={[
                            { value: "sales_desc", label: "按月销量从高到低" },
                            { value: "growth_desc", label: "按环比增长率最高" },
                            { value: "rating_asc", label: "按评分从低到高 (找痛点)" },
                            { value: "days_asc", label: "按上架天数最新 (找新品)" },
                            { value: "reviews_asc", label: "按评论数最少 (低门槛)" },
                            { value: "price_desc", label: "按售价从高到低" },
                          ]}
                        />
                        {bilingualEnabled && translating && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#BFDBFE] bg-[#F0F7FF] px-2.5 py-1 text-[10.5px] font-medium text-[#0071E3]">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            <span>自动翻译本页标题与小类目中...</span>
                          </span>
                        )}
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={aiLoading || totalRows === 0}
                    onClick={() => void handleRunAiReport()}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2 text-xs font-medium text-white hover:bg-[#374151] transition cursor-pointer disabled:opacity-50"
                  >
                    {aiLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {aiLoading
                        ? "AI 正在提炼 Top 25 潜力爆品..."
                        : "✨ 消耗 AI 分析 · 提炼爆品密码 (精简 Top 15)"}
                    </span>
                  </button>
                </div>

                {/* AI Attribution & Innovation Report Cards */}
                {aiError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
                    {aiError}
                  </div>
                )}

                {aiReport && aiReport.directions.length > 0 && (
                  <div className="rounded-2xl border border-[#E5E7EB] bg-[#F9FAFB] p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] pb-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Sparkles className="h-4 w-4 text-[#0071E3]" />
                        <h3 className="text-xs font-semibold text-[#111827]">
                          AI 爆品切入方向与微创新报告（基于当前视图 Top {aiReport.analyzedCount} 样本）
                        </h3>
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700 tabular-nums">
                          已自动去重沉淀灵感池：+{aiReport.poolSaved.addedCount} 新 /{" "}
                          {aiReport.poolSaved.updatedCount} 更新
                        </span>
                      </div>
                      <span className="text-[11px] text-[#6B7280]">
                        引擎：{aiReport.modelUsed}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                      {aiReport.directions.map((dir, idx) => {
                        const dirKey = `ai-${idx}-${dir.directionTitle}`;
                        // Match lead product from referenceAsins or subCategory
                        const matchedLead =
                          analysis.items.find((x) =>
                            dir.referenceAsins.includes(x.asin)
                          ) ||
                          analysis.items.find(
                            (x) => x.subCategory === dir.subCategory
                          ) ||
                          filteredProducts[0] ||
                          analysis.items[0];
                        const sameSubCount = matchedLead
                          ? analysis.items.filter(
                              (x) => x.subCategory === matchedLead.subCategory
                            ).length
                          : 0;
                        const isAdopted = adoptedKeys.has(dirKey);

                        return (
                          <div
                            key={dirKey}
                            className="flex flex-col justify-between rounded-2xl border border-[#E5E7EB] bg-white p-4"
                          >
                            <div className="space-y-2.5 w-full">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="rounded-md bg-[#111827] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                    方向 {idx + 1}
                                  </span>
                                  <span className="rounded-md border border-gray-200 bg-[#F9FAFB] px-2 py-0.5 text-[10.5px] font-medium text-[#374151]">
                                    {dir.subCategory}
                                  </span>
                                  <span className="rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10.5px] text-[#6B7280]">
                                    {dir.cycleType === "SEASONAL"
                                      ? `季节 · ${dir.peakMonths}`
                                      : "全年常青"}
                                  </span>
                                </div>
                              </div>

                              <h4 className="text-sm font-semibold text-[#111827]">
                                {dir.directionTitle}
                              </h4>

                              <div className="flex flex-wrap gap-2 text-[11px] text-[#6B7280]">
                                <span>
                                  UK 词：<strong className="text-[#111827]">{dir.ukKeyword}</strong>
                                </span>
                                {dir.deKeyword && dir.deKeyword !== dir.ukKeyword && (
                                  <span>
                                    DE 词：<strong className="text-[#111827]">{dir.deKeyword}</strong>
                                  </span>
                                )}
                              </div>

                              <div className="space-y-1.5 text-xs leading-relaxed text-[#4B5563]">
                                <p>
                                  <strong className="text-[#111827]">机会归因：</strong>
                                  {dir.opportunityLogic}
                                </p>
                                <p>
                                  <strong className="text-[#111827]">差异化微创新：</strong>
                                  {dir.differentiationTips}
                                </p>
                                <p>
                                  <strong className="text-[#111827]">1688 选款建议：</strong>
                                  {dir.sourcing1688Tips}
                                </p>
                              </div>

                              {dir.referenceAsins.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                  <span className="text-[10.5px] text-[#9CA3AF]">
                                    关联标杆 ASIN：
                                  </span>
                                  {dir.referenceAsins.map((a) => (
                                    <span
                                      key={a}
                                      className="rounded border border-gray-200 bg-[#F9FAFB] px-1.5 py-0.5 font-mono text-[10px] text-[#374151]"
                                    >
                                      {a}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Bottom Aligned Action Bar */}
                            <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                              <a
                                href={build1688SearchUrl(
                                  dir.sourcing1688Keyword || dir.directionTitle
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#374151] hover:border-[#111827] hover:text-[#111827] transition"
                              >
                                <span>1688 搜货源</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>

                              {matchedLead && (
                                <button
                                  type="button"
                                  disabled={adoptingKey === dirKey}
                                  onClick={() =>
                                    void handleAdoptToResearch({
                                      key: dirKey,
                                      targetItem: matchedLead,
                                      customName: dir.directionTitle,
                                      aiDirection: dir,
                                    })
                                  }
                                  title={`自动导入同小类目 ${sameSubCount} 条竞品 ASIN 至区块 B，并填入真实 FBA 与尺寸重量至区块 C`}
                                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                                    isAdopted
                                      ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                                      : "bg-[#111827] text-white hover:bg-[#374151]"
                                  }`}
                                >
                                  {adoptingKey === dirKey ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : isAdopted ? (
                                    <Check className="h-3.5 w-3.5" />
                                  ) : (
                                    <Plus className="h-3.5 w-3.5" />
                                  )}
                                  <span>
                                    {isAdopted
                                      ? "已纳入调研"
                                      : `纳入调研 (${sameSubCount}款竞品)`}
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Main Data Table: SubCategory Aggregation View vs Product Funnel View */}
                {activeFunnel === "SUBCATEGORY_AGG" ? (
                  <div className="overflow-hidden rounded-2xl border border-[#E5E7EB]">
                    {pagedSubCategories.length === 0 ? (
                      <div className="py-12 text-center text-xs text-[#9CA3AF]">
                        当前筛选条件下无匹配小类目。
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full border-collapse text-left text-xs tabular-nums">
                          <thead>
                            <tr className="border-b border-[#E5E7EB] bg-[#F9FAFB] text-[11px] font-medium text-[#6B7280]">
                              <th className="py-3 pl-4 pr-3">小类目 / 赛道</th>
                              <th className="px-2.5 py-3 text-right">样本数</th>
                              <th className="px-2.5 py-3 text-right">小类总月销</th>
                              <th className="px-2.5 py-3 text-right">均价 / 中位数</th>
                              <th className="px-2.5 py-3 text-right">平均评分</th>
                              <th className="px-2.5 py-3 text-right">近180天新品占比</th>
                              <th className="px-2.5 py-3 text-right">Top3 品牌垄断度</th>
                              <th className="px-2.5 py-3">周期结构</th>
                              <th className="py-3 pl-2.5 pr-4 text-right">一键联动</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {pagedSubCategories.map((sub: SubCategoryOpportunityRow) => {
                              const subKey = `sub-${sub.subCategory}`;
                              const isAdopted = adoptedKeys.has(subKey);
                              return (
                                <tr
                                  key={sub.subCategory}
                                  className="hover:bg-[#F9FAFB]/80"
                                >
                                  <td className="py-3 pl-4 pr-3 max-w-[280px]">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSubCategoryFilter(sub.subCategory);
                                        setActiveFunnel("ALL_SCOPE");
                                        setPage(1);
                                      }}
                                      className="text-left hover:text-[#0071E3] transition cursor-pointer w-full"
                                      title="点击下钻查看该小类目全部单品"
                                    >
                                      <BilingualText
                                        text={sub.subCategory}
                                        lang={site === "DE" ? "de" : "en"}
                                        primaryClassName="font-semibold text-[#111827] hover:text-[#0071E3] line-clamp-1"
                                        originalClassName="mt-0.5 text-[10px] text-[#9CA3AF] truncate"
                                      />
                                    </button>
                                    <div className="mt-0.5 truncate text-[10.5px] text-[#9CA3AF]">
                                      {(bilingualEnabled &&
                                        (getTranslation(sub.bigCategory) ||
                                          lookupCrossBorderDictionary(sub.bigCategory))) ||
                                        sub.bigCategory}{" "}
                                      · 头部：
                                      {sub.top3Brands
                                        .slice(0, 2)
                                        .map((b) => b.brand)
                                        .join(" / ")}
                                    </div>
                                    {sub.isComplianceVacuum && (
                                      <div
                                        title={sub.complianceVacuumReason}
                                        className="mt-1 inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700"
                                      >
                                        <span>🛡️ 合规洗牌真空（适合快速补位）</span>
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-2.5 py-3 text-right font-medium text-[#111827]">
                                    {sub.itemCount} 款
                                  </td>
                                  <td className="px-2.5 py-3 text-right font-semibold text-[#111827]">
                                    {sub.totalMonthlySales.toLocaleString()}
                                  </td>
                                  <td className="px-2.5 py-3 text-right text-[#374151]">
                                    {currSymbol}
                                    {sub.avgPrice.toFixed(2)}
                                    <div className="text-[10px] text-[#9CA3AF]">
                                      中位 {currSymbol}
                                      {sub.medianPrice.toFixed(2)}
                                    </div>
                                  </td>
                                  <td className="px-2.5 py-3 text-right">
                                    <span
                                      className={`font-medium ${
                                        sub.avgRating > 0 && sub.avgRating < 4.2
                                          ? "text-amber-700"
                                          : "text-[#111827]"
                                      }`}
                                    >
                                      {sub.avgRating > 0
                                        ? `${sub.avgRating.toFixed(2)}★`
                                        : "-"}
                                    </span>
                                  </td>
                                  <td className="px-2.5 py-3 text-right">
                                    <span
                                      className={`font-semibold ${
                                        sub.newListingRatioPct >= 25
                                          ? "text-emerald-700"
                                          : "text-[#374151]"
                                      }`}
                                    >
                                      {sub.newListingRatioPct.toFixed(1)}%
                                    </span>
                                    <span className="ml-1 text-[10px] text-[#9CA3AF]">
                                      ({sub.newListingCount})
                                    </span>
                                  </td>
                                  <td className="px-2.5 py-3 text-right">
                                    <span
                                      className={`inline-flex rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                                        sub.top3MonopolyPct > 60
                                          ? "border-amber-200 bg-amber-50 text-amber-800"
                                          : sub.top3MonopolyPct < 40
                                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                                          : "border-gray-200 bg-[#F9FAFB] text-[#374151]"
                                      }`}
                                    >
                                      {sub.top3MonopolyPct.toFixed(1)}%
                                    </span>
                                  </td>
                                  <td className="px-2.5 py-3 whitespace-nowrap text-[10.5px]">
                                    <span className="text-emerald-700">
                                      常青 {sub.evergreenCount}
                                    </span>
                                    {sub.forwardCount > 0 && (
                                      <span className="ml-1.5 text-[#0071E3]">
                                        前瞻 {sub.forwardCount}
                                      </span>
                                    )}
                                    {sub.overdueCount > 0 && (
                                      <span className="ml-1.5 text-red-600">
                                        过季 {sub.overdueCount}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-3 pl-2.5 pr-4 text-right whitespace-nowrap">
                                    <button
                                      type="button"
                                      disabled={adoptingKey === subKey}
                                      onClick={() =>
                                        void handleAdoptToResearch({
                                          key: subKey,
                                          targetItem: sub.leadItem,
                                          customName: `${
                                            getTranslation(sub.subCategory) ||
                                            lookupCrossBorderDictionary(sub.subCategory) ||
                                            sub.subCategory
                                          } 细分赛道选品`,
                                        })
                                      }
                                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-medium transition cursor-pointer ${
                                        isAdopted
                                          ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                                          : "bg-[#111827] text-white hover:bg-[#374151]"
                                      }`}
                                    >
                                      {adoptingKey === subKey ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : isAdopted ? (
                                        <Check className="h-3 w-3" />
                                      ) : (
                                        <Plus className="h-3 w-3" />
                                      )}
                                      <span>
                                        {isAdopted
                                          ? "已纳入"
                                          : `纳入调研 (${sub.itemCount}款)`}
                                      </span>
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                ) : (
                  <UnifiedProductTable
                    mode="market"
                    rows={unifiedMarketRows}
                    sortField={activeUnifiedSortField}
                    sortDir={activeUnifiedSortDir}
                    onToggleSort={handleToggleUnifiedSort}
                    emptyTitle="当前范围与策略漏斗下暂无命中单品"
                    emptyDescription="可切换上方一级周期卡片或点击「全部当前范围」查看全部导入样本。"
                    adoptingKey={adoptingKey}
                    adoptedKeys={adoptedKeys}
                    existingAsinsOrNames={existingAsins}
                    sameSubCountMap={sameSubCountMap}
                    onAdoptRow={(row) => {
                      const target = marketItemByRowKey.get(row.rowKey);
                      if (target) {
                        void handleAdoptToResearch({
                          key: row.rowKey,
                          targetItem: target,
                        });
                      }
                    }}
                  />
                )}

                {/* Pagination Bar */}
                {totalRows > PAGE_SIZE && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280] tabular-nums">
                    <div>
                      当前视图共 <strong className="text-[#111827]">{totalRows}</strong> 条 · 第{" "}
                      {safePage} / {totalPages} 页（每页 {PAGE_SIZE} 条）
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        上一页
                      </button>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() =>
                          setPage((p) => Math.min(totalPages, p + 1))
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-40 cursor-pointer"
                      >
                        下一页
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </>
            )
          )}
        </div>
      )}
    </section>
  );
}
