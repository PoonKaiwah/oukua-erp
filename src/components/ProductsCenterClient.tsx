"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Plus,
  Search,
  Compass,
  Package,
  ExternalLink,
  SlidersHorizontal,
  Loader2,
  X,
  AlertCircle,
  Scale,
  CheckCircle2,
  AlertTriangle,
  Box,
  Layers,
} from "lucide-react";
import {
  calculateLogisticsWeights,
  COMPLIANCE_FLAG_OPTIONS,
  PRODUCT_STATUS_META,
  PRODUCT_STATUS_VALUES,
  type ProductStatus,
  type SerializedMapping,
  type SerializedProduct,
} from "@/lib/product-types";
import {
  STATUS_LABELS,
  TARGET_SITE_LABELS,
  type ResearchStatus,
} from "@/lib/evaluation";
import type { ResearchPrepProject } from "@/lib/product-prep-types";
import {
  ProductThumbnail,
  QUANT_VERDICT_BADGE_META,
  QuantVerdictBadge,
  StatusBadge,
} from "./Badges";
import { CustomSelect } from "./CustomSelect";
import { NumberInput } from "./NumberInput";
import { ProductDetailDrawer } from "./ProductDetailDrawer";
import { ProductPackagingRecommender } from "./ProductPackagingRecommender";

type ProductsCenterTab = "sku" | "packaging";

interface Props {
  initialItems: SerializedProduct[];
  initialResearches: ResearchPrepProject[];
  suggestedNextSku: string;
  initialOpenId?: string | null;
  initialTab?: ProductsCenterTab;
  initialResearchId?: string | null;
}

type MappingCoverageFilter =
  | "ALL"
  | "HAS_UK"
  | "HAS_DE"
  | "HAS_BOTH"
  | "MISSING_ANY"
  | "MISSING_ALL";

const COMPLIANCE_SHORT_LABEL = Object.fromEntries(
  COMPLIANCE_FLAG_OPTIONS.map((o) => [o.key, o.shortLabel])
) as Record<string, string>;

function MarketplaceSummaryBadge({
  site,
  mappings,
}: {
  site: "UK" | "DE";
  mappings: SerializedMapping[];
}) {
  const siteList = mappings.filter((m) => m.marketplace === site);
  if (siteList.length === 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-100/80 px-2.5 py-0.5 text-[11px] font-medium text-gray-500">
        <span className="h-1.5 w-1.5 rounded-full bg-gray-400" />
        <span>{site}: 待绑定</span>
      </span>
    );
  }

  const firstAsin = siteList.find((m) => m.asin)?.asin || "";
  const firstMsku = siteList[0]?.msku || "";
  const idHint = firstAsin || firstMsku;

  return (
    <span
      title={siteList
        .map((m) => `${m.storeName} · ${m.msku}${m.asin ? ` (${m.asin})` : ""}`)
        .join("\n")}
      className="inline-flex items-center gap-1 rounded-full border border-emerald-200/90 bg-emerald-50/80 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 tabular-nums"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
      <span>
        {site}: {siteList.length}个链接
        {idHint ? ` (${idHint})` : ""}
      </span>
    </span>
  );
}

export function ProductsCenterClient({
  initialItems,
  initialResearches,
  suggestedNextSku,
  initialOpenId,
  initialTab = "sku",
  initialResearchId = null,
}: Props) {
  const [activeTab, setActiveTab] = useState<ProductsCenterTab>(initialTab);
  const [researches, setResearches] =
    useState<ResearchPrepProject[]>(initialResearches);
  const [selectedResearchId, setSelectedResearchId] = useState<string | null>(
    () => {
      if (
        initialResearchId &&
        initialResearches.some((r) => r.id === initialResearchId)
      ) {
        return initialResearchId;
      }
      const firstApproved = initialResearches.find(
        (r) => r.status === "APPROVED"
      );
      return firstApproved?.id ?? initialResearches[0]?.id ?? null;
    }
  );
  const [prepStatusFilter, setPrepStatusFilter] = useState<
    "APPROVED" | "SAMPLED" | "RESEARCHING" | "ALL"
  >(() =>
    initialResearches.some((r) => r.status === "APPROVED") ? "APPROVED" : "ALL"
  );

  const [items, setItems] = useState<SerializedProduct[]>(initialItems);
  const [nextSkuHint, setNextSkuHint] = useState(suggestedNextSku);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | ProductStatus>("ALL");
  const [coverageFilter, setCoverageFilter] =
    useState<MappingCoverageFilter>("ALL");

  const [activeProductId, setActiveProductId] = useState<string | null>(() => {
    if (initialOpenId && initialItems.some((i) => i.id === initialOpenId)) {
      return initialOpenId;
    }
    return null;
  });

  // Create Standalone Local SKU Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [newSku, setNewSku] = useState("");
  const [newNameCn, setNewNameCn] = useState("");
  const [newNameEn, setNewNameEn] = useState("");
  const [newPrice, setNewPrice] = useState<number | null>(null);
  const [newSourcingUrl, setNewSourcingUrl] = useState("");

  const [toast, setToast] = useState<string | null>(null);

  const showToast = (text: string) => {
    setToast(text);
    setTimeout(() => {
      setToast((prev) => (prev === text ? null : prev));
    }, 4500);
  };

  const refreshProducts = useCallback(async () => {
    try {
      const res = await fetch(`/api/products?t=${Date.now()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setItems(data.items ?? []);
        if (data.suggestedNextSku) {
          setNextSkuHint(String(data.suggestedNextSku));
        }
      }
    } catch {
      // Silent background refresh
    }
  }, []);

  useEffect(() => {
    setItems(initialItems);
  }, [initialItems]);

  useEffect(() => {
    setResearches(initialResearches);
  }, [initialResearches]);

  const syncBrowserQuery = useCallback(
    (tab: ProductsCenterTab, resId: string | null) => {
      if (typeof window === "undefined") return;
      const url = new URL(window.location.href);
      if (tab === "sku") {
        url.searchParams.delete("tab");
      } else {
        url.searchParams.set("tab", tab);
      }
      if (resId) {
        url.searchParams.set("researchId", resId);
      }
      window.history.replaceState({}, "", url.toString());
    },
    []
  );

  const openToolForResearch = useCallback(
    (tab: ProductsCenterTab, resId?: string | null) => {
      const nextId = resId ?? selectedResearchId;
      setActiveTab(tab);
      if (resId) setSelectedResearchId(resId);
      syncBrowserQuery(tab, nextId);
    },
    [selectedResearchId, syncBrowserQuery]
  );

  const filteredPrepResearches = useMemo(() => {
    if (prepStatusFilter === "ALL") return researches;
    return researches.filter((r) => r.status === prepStatusFilter);
  }, [researches, prepStatusFilter]);

  const prepStatusCounts = useMemo(
    () => ({
      APPROVED: researches.filter((r) => r.status === "APPROVED").length,
      SAMPLED: researches.filter((r) => r.status === "SAMPLED").length,
      RESEARCHING: researches.filter((r) => r.status === "RESEARCHING").length,
      ALL: researches.length,
    }),
    [researches]
  );

  useEffect(() => {
    const onFocus = () => void refreshProducts();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshProducts]);

  const activeProduct = useMemo(
    () => items.find((i) => i.id === activeProductId) ?? null,
    [items, activeProductId]
  );

  const stats = useMemo(() => {
    const total = items.length;
    const preparing = items.filter((p) => p.status === "PREPARING").length;
    const active = items.filter((p) => p.status === "ACTIVE").length;
    const clearance = items.filter((p) => p.status === "CLEARANCE").length;
    const discontinued = items.filter((p) => p.status === "DISCONTINUED").length;
    const missingMappings = items.filter((p) => p.mappings.length === 0).length;
    const totalMappings = items.reduce((sum, p) => sum + p.mappings.length, 0);
    return {
      total,
      preparing,
      active,
      clearance,
      discontinued,
      missingMappings,
      totalMappings,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== "ALL" && item.status !== statusFilter) {
        return false;
      }

      const hasUk = item.mappings.some((m) => m.marketplace === "UK");
      const hasDe = item.mappings.some((m) => m.marketplace === "DE");

      if (coverageFilter === "HAS_UK" && !hasUk) return false;
      if (coverageFilter === "HAS_DE" && !hasDe) return false;
      if (coverageFilter === "HAS_BOTH" && !(hasUk && hasDe)) return false;
      if (coverageFilter === "MISSING_ANY" && hasUk && hasDe) return false;
      if (coverageFilter === "MISSING_ALL" && item.mappings.length > 0)
        return false;

      if (q) {
        const hay = [
          item.localSku,
          item.nameCn,
          item.nameEn,
          item.keywordsUk,
          item.keywordsDe,
          ...item.mappings.flatMap((m) => [m.msku, m.asin, m.fnsku, m.storeName]),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [items, searchQuery, statusFilter, coverageFilter]);

  const openCreateModal = () => {
    setCreateError(null);
    setNewSku(nextSkuHint || "HOME-001");
    setNewNameCn("");
    setNewNameEn("");
    setNewPrice(null);
    setNewSourcingUrl("");
    setCreateOpen(true);
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNameCn.trim()) {
      setCreateError("请输入商品中文品名");
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          localSku: newSku.trim() || undefined,
          nameCn: newNameCn.trim(),
          nameEn: newNameEn.trim() || undefined,
          defaultPurchasePrice: newPrice,
          sourcingUrl: newSourcingUrl.trim() || undefined,
          status: "PREPARING",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCreateError(data.error || "新建本地 SKU 失败");
        return;
      }
      const created = data.item as SerializedProduct;
      setItems((prev) => [created, ...prev]);
      setCreateOpen(false);
      setActiveProductId(created.id);
      showToast(`已新建本地 SKU「${created.localSku}」，可立即补全包装参数与 UK/DE 映射`);
      void refreshProducts();
    } catch {
      setCreateError("网络异常，创建失败");
    } finally {
      setCreating(false);
    }
  };

  const handleProductUpdated = (next: SerializedProduct) => {
    setItems((prev) => prev.map((p) => (p.id === next.id ? next : p)));
  };

  const handleProductDeleted = (deletedId: string) => {
    setItems((prev) => prev.filter((p) => p.id !== deletedId));
    setActiveProductId(null);
    showToast("已删除该本地 SKU 及其平台映射");
    void refreshProducts();
  };

  return (
    <div className="mx-auto max-w-[1400px] px-6 py-8 lg:px-10 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">
            商品中心
          </h1>
          <p className="mt-1.5 text-sm text-[#6B7280]">
            从选品立项到上架前的全流程准备台：1688 裸品包材与合规 BOM 测算、竞品图库 AI 编号局部改图，以及本地 SKU 与英德平台映射主档
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#374151] transition cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>新建本地 SKU</span>
        </button>
      </div>

      {/* Apple-Style Segmented Workspace Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-1.5">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => openToolForResearch("sku")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-medium transition cursor-pointer ${
              activeTab === "sku"
                ? "bg-[#111827] text-white shadow-xs"
                : "text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
            }`}
          >
            <Layers className="h-4 w-4" />
            <span>SKU 与选品筹备</span>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10.5px] tabular-nums ${
                activeTab === "sku"
                  ? "bg-white/20 text-white"
                  : "bg-[#F3F4F6] text-[#6B7280]"
              }`}
            >
              {items.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => openToolForResearch("packaging")}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-medium transition cursor-pointer ${
              activeTab === "packaging"
                ? "bg-[#111827] text-white shadow-xs"
                : "text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
            }`}
          >
            <Box className="h-4 w-4" />
            <span>智能包装与包材 BOM</span>
          </button>

        </div>

        <span className="hidden xl:inline-flex items-center gap-1.5 pr-3 text-[11.5px] text-[#6B7280]">
          已同步 {researches.length} 个选品课题（已立项 {prepStatusCounts.APPROVED} · 已寄样{" "}
          {prepStatusCounts.SAMPLED}）
        </span>
      </div>

      {/* Toast Notice */}
      {toast && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs font-medium text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            {toast}
          </span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* TAB 2: Tool 1 — 1688 Bare-Item Packaging & Compliant BOM Recommender */}
      {activeTab === "packaging" && (
        <ProductPackagingRecommender
          projects={researches}
          selectedProjectId={selectedResearchId}
          onSelectProject={(id) => {
            setSelectedResearchId(id);
            syncBrowserQuery("packaging", id);
          }}
          onProjectPackagingSaved={(projectId, patch) => {
            setResearches((prev) =>
              prev.map((r) => (r.id === projectId ? { ...r, ...patch } : r))
            );
            void refreshProducts();
          }}
          onToast={showToast}
        />
      )}

      {/* TAB 1: Synced Research Prep Cards + Formal SKU Master */}
      {activeTab === "sku" && (
        <>
          {/* Synced Research Projects Prep Strip (APPROVED default, switchable to SAMPLED / RESEARCHING / ALL) */}
          {researches.length > 0 && (
            <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[#111827]">
                    已同步选品课题筹备池（一键进入包材测算或 AI 主体改图）
                  </h2>
                  <p className="mt-0.5 text-xs text-[#6B7280]">
                    默认展示「已立项」商品，也可切换查看「已寄样测试」或「调研中」课题提前完成包材测算与差异化主图制作。
                  </p>
                </div>

                <div className="inline-flex shrink-0 items-center rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-1 text-xs">
                  {(
                    [
                      ["APPROVED", `已立项 (${prepStatusCounts.APPROVED})`],
                      ["SAMPLED", `已寄样 (${prepStatusCounts.SAMPLED})`],
                      ["RESEARCHING", `调研中 (${prepStatusCounts.RESEARCHING})`],
                      ["ALL", `全部 (${prepStatusCounts.ALL})`],
                    ] as const
                  ).map(([st, label]) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setPrepStatusFilter(st)}
                      className={`rounded-lg px-2.5 py-1.5 font-medium transition cursor-pointer whitespace-nowrap ${
                        prepStatusFilter === st
                          ? "bg-white text-[#111827] shadow-xs"
                          : "text-[#6B7280] hover:text-[#111827]"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredPrepResearches.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] py-6 px-4 text-center text-xs text-[#6B7280]">
                  当前「
                  {prepStatusFilter === "ALL"
                    ? "全部"
                    : STATUS_LABELS[prepStatusFilter as ResearchStatus]}
                  」分组暂无课题，请点击上方切换到「调研中」或「全部」查看。
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {filteredPrepResearches.slice(0, 9).map((proj) => {
                    const compImgCount = proj.competitors.filter(
                      (c) => c.imageUrl
                    ).length;
                    return (
                      <div
                        key={proj.id}
                        className="flex flex-col justify-between rounded-xl border border-[#E5E7EB] bg-[#F9FAFB]/55 p-3.5 hover:border-[#D1D5DB] hover:bg-white transition"
                      >
                        <div className="flex items-start gap-3">
                          <ProductThumbnail
                            src={proj.imageUrl}
                            alt={proj.name}
                            className="h-11 w-11 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <Link
                                href={`/research/${proj.id}`}
                                className="truncate text-xs font-semibold text-[#111827] hover:text-[#0071E3] hover:underline"
                                title={proj.name}
                              >
                                {proj.name}
                              </Link>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#6B7280]">
                              <StatusBadge status={proj.status} />
                              <span className="rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[#374151]">
                                {TARGET_SITE_LABELS[proj.targetSite]}
                              </span>
                              {proj.linkedLocalSku && (
                                <span className="font-mono text-[#111827]">
                                  {proj.linkedLocalSku}
                                </span>
                              )}
                            </div>
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10.5px] text-[#6B7280] tabular-nums">
                              <span>
                                {proj.lengthCm > 0
                                  ? `${proj.lengthCm}×${proj.widthCm}×${proj.heightCm}cm · ${proj.weightG}g`
                                  : "外包装待测算"}
                              </span>
                              <span>·</span>
                              <span>包材 ¥{proj.packagingCostRmb.toFixed(2)}</span>
                              <span>·</span>
                              <span>{compImgCount} 张竞品图</span>
                            </div>
                          </div>
                        </div>

                        <div className="mt-3 flex items-center gap-2 border-t border-[#E5E7EB]/80 pt-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              openToolForResearch("packaging", proj.id)
                            }
                            className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-[#111827] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#374151] transition cursor-pointer"
                          >
                            <Box className="h-3 w-3" />
                            <span>裸品包装测算 &amp; BOM</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4 tabular-nums">
        <div className="rounded-2xl border border-gray-200 bg-white p-5">
          <div className="text-xs font-medium text-[#6B7280]">本地 SKU 总数</div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-semibold text-[#111827]">
              {stats.total}
            </span>
            <span className="text-xs text-[#9CA3AF]">
              含 {stats.totalMappings} 条站点映射
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#6B7280]">
            <span>筹备中</span>
            <span className="h-2 w-2 rounded-full bg-[#0071E3]" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-[#111827]">
            {stats.preparing}
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#6B7280]">
            <span>在售 SKU</span>
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-emerald-700">
            {stats.active}
          </div>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-5">
          <div className="flex items-center justify-between text-xs font-medium text-[#6B7280]">
            <span>待绑定平台映射</span>
            <span className="h-2 w-2 rounded-full bg-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold text-[#111827]">
            {stats.missingMappings}
          </div>
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="rounded-2xl border border-gray-200 bg-white p-4 space-y-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索本地 SKU、中文品名、MSKU 或 ASIN..."
              className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] py-2 pl-10 pr-8 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#9CA3AF] hover:text-[#111827] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Site Coverage Filter (CustomSelect) */}
            <CustomSelect<MappingCoverageFilter>
              ariaLabel="按英德映射覆盖筛选"
              value={coverageFilter}
              onChange={setCoverageFilter}
              unfilteredValue="ALL"
              menuClassName="min-w-[196px]"
              options={[
                { value: "ALL", label: "全部站点覆盖" },
                {
                  value: "HAS_UK",
                  label: "已绑英国站 (UK)",
                  triggerLabel: "已绑 UK",
                  badge: "UK",
                  badgeClassName:
                    "border-emerald-200 bg-emerald-50 text-emerald-700",
                },
                {
                  value: "HAS_DE",
                  label: "已绑德国站 (DE)",
                  triggerLabel: "已绑 DE",
                  badge: "DE",
                  badgeClassName:
                    "border-emerald-200 bg-emerald-50 text-emerald-700",
                },
                {
                  value: "HAS_BOTH",
                  label: "英德双站均已绑定",
                  triggerLabel: "英德已全绑",
                  badge: "UK+DE",
                  badgeClassName:
                    "border-emerald-200 bg-emerald-50 text-emerald-700",
                },
                {
                  value: "MISSING_ANY",
                  label: "缺少英国或德国映射",
                  triggerLabel: "缺少部分映射",
                  dotClassName: "bg-amber-500",
                },
                {
                  value: "MISSING_ALL",
                  label: "尚未绑定任何站点",
                  triggerLabel: "待绑定映射",
                  dotClassName: "bg-gray-400",
                },
              ]}
            />

            <span className="text-xs text-[#6B7280] tabular-nums">
              显示 {filteredItems.length} / {items.length} 条
            </span>
          </div>
        </div>

        {/* Status Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-gray-100 pt-3">
          {(
            [
              { key: "ALL" as const, label: "全部", count: stats.total },
              ...PRODUCT_STATUS_VALUES.map((st) => ({
                key: st,
                label: PRODUCT_STATUS_META[st].label,
                dotClass: PRODUCT_STATUS_META[st].dotClass,
                count:
                  st === "PREPARING"
                    ? stats.preparing
                    : st === "ACTIVE"
                    ? stats.active
                    : st === "CLEARANCE"
                    ? stats.clearance
                    : stats.discontinued,
              })),
            ] as Array<{
              key: "ALL" | ProductStatus;
              label: string;
              dotClass?: string;
              count: number;
            }>
          ).map((pill) => {
            const active = statusFilter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() => setStatusFilter(pill.key)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition cursor-pointer tabular-nums ${
                  active
                    ? "border-[#111827] bg-[#111827] text-white"
                    : "border-gray-200 bg-white text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
                }`}
              >
                {pill.dotClass && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      active ? "bg-white" : pill.dotClass
                    }`}
                  />
                )}
                <span>{pill.label}</span>
                <span
                  className={`text-[11px] ${
                    active ? "text-white/75" : "text-[#9CA3AF]"
                  }`}
                >
                  {pill.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Product & Mapping Table */}
      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        {filteredItems.length === 0 ? (
          <div className="py-16 text-center px-6">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl border border-gray-200 bg-[#F9FAFB] text-[#6B7280]">
              <Package className="h-5 w-5" />
            </div>
            <p className="mt-3 text-sm font-semibold text-[#111827]">
              {items.length === 0
                ? "商品中心暂无本地 SKU"
                : "当前筛选条件下未找到匹配商品"}
            </p>
            <p className="mt-1 text-xs text-[#6B7280]">
              {items.length === 0
                ? "您可在「选品调研与立项」确认立项自动流转至此，或点击右上角「+ 新建本地 SKU」直接录入。"
                : "尝试清空搜索词或切换状态 / 站点覆盖筛选条件。"}
            </p>
            {items.length === 0 && (
              <div className="mt-5 flex items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2 text-xs font-medium text-white hover:bg-[#374151] transition cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>新建本地 SKU</span>
                </button>
                <Link
                  href="/research"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] transition"
                >
                  前往选品调研立项
                </Link>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-[#F9FAFB] text-xs font-medium text-[#6B7280]">
                  <th className="py-3.5 pl-5 pr-3">商品信息</th>
                  <th className="px-3 py-3.5">量化通行证</th>
                  <th className="px-3 py-3.5">包装与 FBA 临界预警</th>
                  <th className="px-3 py-3.5 text-right">落地成本 / BOM</th>
                  <th className="px-3 py-3.5">英德平台映射</th>
                  <th className="px-3 py-3.5">合规核查</th>
                  <th className="py-3.5 pl-3 pr-5 text-right">状态与操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 tabular-nums">
                {filteredItems.map((item) => {
                  const weights = calculateLogisticsWeights({
                    grossWeightG: item.grossWeightG,
                    packageLengthCm: item.packageLengthCm,
                    packageWidthCm: item.packageWidthCm,
                    packageHeightCm: item.packageHeightCm,
                  });
                  const stMeta = PRODUCT_STATUS_META[item.status];

                  return (
                    <tr
                      key={item.id}
                      onClick={() => setActiveProductId(item.id)}
                      className="group hover:bg-[#F9FAFB]/80 transition-colors cursor-pointer"
                    >
                      {/* 1. Product Info */}
                      <td className="py-4 pl-5 pr-3 max-w-[340px]">
                        <div className="flex items-center gap-3">
                          <ProductThumbnail
                            src={item.imageUrl}
                            alt={item.nameCn}
                            className="h-11 w-11"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs font-bold tracking-tight text-[#111827]">
                                {item.localSku}
                              </span>
                              {item.selectionId && (
                                <Link
                                  href={`/research/${item.selectionId}`}
                                  onClick={(e) => e.stopPropagation()}
                                  title="点击跳回关联选品调研详情"
                                  className="inline-flex items-center gap-0.5 rounded-md border border-gray-200 bg-[#F9FAFB] px-1.5 py-0.5 text-[10px] font-medium text-[#4B5563] hover:border-[#111827] hover:text-[#111827] transition"
                                >
                                  <Compass className="h-2.5 w-2.5" />
                                  <span>溯源</span>
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </Link>
                              )}
                            </div>
                            <div
                              className="mt-0.5 truncate text-[13.5px] font-medium text-[#111827]"
                              title={item.nameCn}
                            >
                              {item.nameCn}
                            </div>
                            {item.nameEn && (
                              <div className="truncate text-[11px] text-[#9CA3AF]">
                                {item.nameEn}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 1.5 Quantitative Verdict & Track */}
                      <td className="px-3 py-4 whitespace-nowrap">
                        {item.selection?.quantDecision ? (
                          (() => {
                            const qd = item.selection.quantDecision;
                            const ukV = QUANT_VERDICT_BADGE_META[qd.ukVerdict];
                            const deV = QUANT_VERDICT_BADGE_META[qd.deVerdict];
                            return (
                              <div className="space-y-1">
                                <div className="flex items-center gap-1.5">
                                  <QuantVerdictBadge verdict={qd.verdict} />
                                  <span
                                    title={
                                      qd.strategyTrack === "AIR_FAST_TRACK"
                                        ? "空运快反轨道"
                                        : "海运长线轨道"
                                    }
                                    className="inline-flex items-center rounded-md border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#374151]"
                                  >
                                    {qd.strategyTrack === "AIR_FAST_TRACK"
                                      ? "✈️ 空运"
                                      : "🚢 海运"}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1.5 text-[10.5px] text-[#6B7280]">
                                  <span>
                                    UK{" "}
                                    <strong className="text-[#111827]">
                                      {ukV.shortLabel}
                                    </strong>
                                  </span>
                                  <span className="text-[#D1D5DB]">·</span>
                                  <span>
                                    DE{" "}
                                    <strong className="text-[#111827]">
                                      {deV.shortLabel}
                                    </strong>
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 text-[10.5px] text-[#4B5563]">
                                  <span>
                                    P(&gt;0){" "}
                                    <strong
                                      className={
                                        qd.profitProbabilityPct >= 80
                                          ? "text-emerald-700"
                                          : qd.profitProbabilityPct < 70
                                          ? "text-red-600"
                                          : "text-amber-700"
                                      }
                                    >
                                      {qd.profitProbabilityPct.toFixed(0)}%
                                    </strong>
                                  </span>
                                  <span className="text-[#D1D5DB]">|</span>
                                  <span>
                                    ROIC{" "}
                                    <strong className="text-[#111827]">
                                      {qd.annualizedRoicPct.toFixed(0)}%
                                    </strong>
                                  </span>
                                </div>
                              </div>
                            );
                          })()
                        ) : (
                          <span className="inline-flex items-center rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1 text-[11px] font-medium text-[#6B7280]">
                            手工建档 · 未经选品评估
                          </span>
                        )}
                      </td>

                      {/* 2. Packaging, Real-Time Chargeable Weight (/5000) & FBA Threshold Alert */}
                      <td className="px-3 py-4 whitespace-nowrap">
                        <div className="text-xs text-[#374151]">
                          {weights.hasDimensions
                            ? `${item.packageLengthCm} × ${item.packageWidthCm} × ${item.packageHeightCm} cm`
                            : "待补测包装尺寸"}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-xs">
                          <Scale className="h-3 w-3 text-[#9CA3AF]" />
                          <span className="font-semibold text-[#111827]">
                            {weights.chargeableWeightG > 0
                              ? `计费重 ${weights.chargeableWeightG}g`
                              : "待填毛重"}
                          </span>
                          {weights.isVolumetricDominant && (
                            <span
                              title={`体积重(÷5000) ${weights.volumetricWeightG}g > 毛重 ${weights.grossWeightG}g`}
                              className="rounded bg-amber-50 border border-amber-200/80 px-1.5 py-0.5 text-[10px] font-medium text-amber-800"
                            >
                              抛重
                            </span>
                          )}
                        </div>
                        {item.fbaAnalysis.thresholdAlerts.length > 0 && (
                          <div
                            title={item.fbaAnalysis.thresholdAlerts[0].message}
                            className="mt-1 inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50/90 px-1.5 py-0.5 text-[10px] font-medium text-amber-800"
                          >
                            <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                            <span>
                              压寸可省 £{item.fbaAnalysis.thresholdAlerts[0].ukSavingsGbp.toFixed(2)}
                            </span>
                          </div>
                        )}
                      </td>

                      {/* 3. Landed Cost & BOM Breakdown */}
                      <td className="px-3 py-4 text-right whitespace-nowrap">
                        <div className="text-sm font-semibold text-[#111827]">
                          {item.profitStress.landedCostBreakdownRmb.totalLandedCostRmb > 0
                            ? `¥${item.profitStress.landedCostBreakdownRmb.totalLandedCostRmb.toFixed(2)}`
                            : item.defaultPurchasePrice !== null
                            ? `¥${item.defaultPurchasePrice.toFixed(2)}`
                            : "-"}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#9CA3AF]">
                          BOM {item.packagingBomItems.length}项 (¥{item.packagingBomTotalRmb.toFixed(2)})
                        </div>
                      </td>

                      {/* 4. UK / DE Marketplace Mappings (Core Column) */}
                      <td className="px-3 py-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <MarketplaceSummaryBadge
                            site="UK"
                            mappings={item.mappings}
                          />
                          <MarketplaceSummaryBadge
                            site="DE"
                            mappings={item.mappings}
                          />
                        </div>
                      </td>

                      {/* 5. Structured Compliance Summary & Tags */}
                      <td className="px-3 py-4">
                        {item.complianceChecklists.length > 0 ? (
                          <div className="space-y-1">
                            {(() => {
                              const stat = item.complianceChecklists.filter(
                                (c) =>
                                  c.requirementType === "STATUTORY" &&
                                  c.status !== "NOT_APPLICABLE"
                              );
                              const done = stat.filter(
                                (c) => c.status === "COMPLETED"
                              ).length;
                              return (
                                <span className="inline-flex items-center rounded-full border border-gray-200 bg-[#F9FAFB] px-2 py-0.5 text-[10.5px] font-medium text-[#111827] tabular-nums">
                                  法定 {done}/{stat.length}
                                </span>
                              );
                            })()}
                            {item.complianceFlags.length > 0 && (
                              <div className="flex flex-wrap gap-1 max-w-[160px]">
                                {item.complianceFlags.slice(0, 3).map((flag) => (
                                  <span
                                    key={flag}
                                    className="rounded-md border border-gray-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#4B5563]"
                                  >
                                    {COMPLIANCE_SHORT_LABEL[flag] || flag}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : item.complianceFlags.length > 0 ? (
                          <div className="flex flex-wrap gap-1 max-w-[180px]">
                            {item.complianceFlags.map((flag) => (
                              <span
                                key={flag}
                                className="rounded-md border border-gray-200 bg-[#F9FAFB] px-1.5 py-0.5 text-[10.5px] font-medium text-[#374151]"
                              >
                                {COMPLIANCE_SHORT_LABEL[flag] || flag}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-[#9CA3AF]">待核查</span>
                        )}
                      </td>

                      {/* 6. Status & Edit Detail CTA */}
                      <td className="py-4 pl-3 pr-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${stMeta.badgeClass}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${stMeta.dotClass}`}
                            />
                            {stMeta.label}
                          </span>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveProductId(item.id);
                            }}
                            className="inline-flex items-center gap-1 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:border-[#111827] hover:bg-[#111827] hover:text-white transition cursor-pointer"
                          >
                            <SlidersHorizontal className="h-3 w-3" />
                            <span>编辑详情</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
        </>
      )}

      {/* Create Local SKU Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4 backdrop-blur-[2px]"
          onClick={() => !creating && setCreateOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-gray-200 pb-4">
              <div>
                <h2 className="text-base font-semibold tracking-tight text-[#111827]">
                  新建本地 SKU 主档
                </h2>
                <p className="mt-0.5 text-xs text-[#6B7280]">
                  创建后将自动打开详情抽屉，可继续完善自包装尺寸与 UK/DE 平台映射
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateProduct} className="mt-4 space-y-4">
              {createError && (
                <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{createError}</span>
                </div>
              )}

              <div>
                <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#374151]">
                  <span>本地唯一编码 (Local SKU) *</span>
                  <span className="text-[11px] font-normal text-[#9CA3AF]">
                    创建后不可修改
                  </span>
                </label>
                <input
                  type="text"
                  required
                  value={newSku}
                  onChange={(e) => setNewSku(e.target.value.toUpperCase())}
                  placeholder="例如：HOME-001"
                  className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3.5 py-2.5 font-mono text-sm font-semibold uppercase text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                  中文品名 *
                </label>
                <input
                  type="text"
                  required
                  value={newNameCn}
                  onChange={(e) => setNewNameCn(e.target.value)}
                  placeholder="例如：磁吸加厚门缝隔冷防风密封条（2条装）"
                  className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                    英文内部品名（可选）
                  </label>
                  <input
                    type="text"
                    value={newNameEn}
                    onChange={(e) => setNewNameEn(e.target.value)}
                    placeholder="e.g. Door Draught Excluder 2-Pack"
                    className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                    默认采购单价 (¥ RMB)
                  </label>
                  <NumberInput
                    nullable
                    min={0}
                    value={newPrice}
                    onChange={setNewPrice}
                    placeholder="例如：15.50"
                    className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-xs tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                  1688 采购链接（可选）
                </label>
                <input
                  type="text"
                  value={newSourcingUrl}
                  onChange={(e) => setNewSourcingUrl(e.target.value)}
                  placeholder="https://detail.1688.com/offer/..."
                  className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => setCreateOpen(false)}
                  className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] transition cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2 text-xs font-medium text-white hover:bg-[#374151] transition cursor-pointer disabled:opacity-60"
                >
                  {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{creating ? "创建中..." : "创建并编辑详情"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Product Detail Slide-over Drawer */}
      <ProductDetailDrawer
        product={activeProduct}
        onClose={() => setActiveProductId(null)}
        onUpdated={handleProductUpdated}
        onDeleted={handleProductDeleted}
      />
    </div>
  );
}
