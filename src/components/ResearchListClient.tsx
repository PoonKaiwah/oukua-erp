"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus,
  Database,
  Eraser,
  Search,
  LayoutGrid,
  Table2,
  Trash2,
  ArrowUpRight,
  Loader2,
  ExternalLink,
} from "lucide-react";
import type { SerializedResearch } from "@/lib/research-serializer";
import {
  STATUS_LABELS,
  TREND_LABELS,
  type EvaluationGrade,
  type QuantVerdict,
  type ResearchStatus,
  type TargetSite,
} from "@/lib/evaluation";
import { build1688SearchUrl } from "@/lib/sourcing";
import {
  GradeBadge,
  ProductThumbnail,
  SiteBadge,
  StatusBadge,
} from "./Badges";
import { CustomSelect } from "./CustomSelect";
import { TrendingIdeasRadar } from "./TrendingIdeasRadar";
import { MarketDataAnalyzer } from "./MarketDataAnalyzer";
import { PortfolioCashflowModal } from "./PortfolioCashflowModal";
import { CalibrationManagerModal } from "./CalibrationManagerModal";

function verdictBadgeMeta(v: QuantVerdict) {
  switch (v) {
    case "GO":
      return {
        label: "🟢 通行",
        className: "border-emerald-200 bg-emerald-50 text-emerald-700",
      };
    case "CONDITIONAL":
      return {
        label: "🟡 条件",
        className: "border-amber-200 bg-amber-50 text-amber-800",
      };
    case "REJECT":
      return {
        label: "🔴 拦截",
        className: "border-red-200 bg-red-50 text-red-700",
      };
    default:
      return {
        label: "⚪ 待补",
        className: "border-slate-200 bg-slate-50 text-slate-600",
      };
  }
}

interface Props {
  initialItems: SerializedResearch[];
}

export function ResearchListClient({ initialItems }: Props) {
  const router = useRouter();
  const [items, setItems] = useState<SerializedResearch[]>(initialItems);
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [gradeFilter, setGradeFilter] = useState<string>("ALL");
  const [siteFilter, setSiteFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");

  const [seeding, setSeeding] = useState(false);
  const [clearingDemo, setClearingDemo] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [portfolioModalOpen, setPortfolioModalOpen] = useState(false);
  const [calibrationModalOpen, setCalibrationModalOpen] = useState(false);
  const [toast, setToast] = useState<{
    type: "success" | "info" | "error";
    text: string;
    actionHref?: string;
    actionLabel?: string;
  } | null>(null);

  const showToast = (
    type: "success" | "info" | "error",
    text: string,
    action?: { href: string; label: string }
  ) => {
    setToast({
      type,
      text,
      actionHref: action?.href,
      actionLabel: action?.label,
    });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 6500);
  };

  const handleRadarAdopted = async (created: SerializedResearch) => {
    setItems((prev) => [created, ...prev.filter((i) => i.id !== created.id)]);
    router.refresh();
    showToast(
      "success",
      `「${created.name}」已加入选品池，可点击进入工作台导入竞品 CSV`,
      { href: `/research/${created.id}`, label: "进入工作台" }
    );
  };

  const handleMarketAdopted = (
    created: SerializedResearch,
    detailMsg: string
  ) => {
    setItems((prev) => [created, ...prev.filter((i) => i.id !== created.id)]);
    router.refresh();
    showToast("success", detailMsg, {
      href: `/research/${created.id}`,
      label: "进入工作台核验",
    });
  };

  const refreshList = useCallback(async () => {
    try {
      const res = await fetch(`/api/research?t=${Date.now()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setItems(data.items ?? []);
      }
    } catch {
      // Silent background refresh
    }
  }, []);

  // Keep client state synced when Next.js Server Component delivers refreshed initialItems
  useEffect(() => {
    setItems(initialItems);
  }, [initialItems]);

  // Always fetch fresh non-cached data on mount, browser back/pageshow, tab return, or window focus
  useEffect(() => {
    void refreshList();

    const onFocus = () => {
      void refreshList();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refreshList();
      }
    };
    const onPageShow = () => {
      void refreshList();
    };

    window.addEventListener("focus", onFocus);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [refreshList]);

  const handleLoadDemoData = async () => {
    setSeeding(true);
    try {
      const res = await fetch("/api/seed", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "加载测试数据失败");
        return;
      }
      await refreshList();
      router.refresh();
      showToast(data.createdCount > 0 ? "success" : "info", data.message);
    } catch {
      showToast("error", "网络异常，加载英德测试数据失败");
    } finally {
      setSeeding(false);
    }
  };

  const handleClearDemoData = async () => {
    if (
      !window.confirm(
        "确定清空内置的演示测试数据吗？此操作仅清理演示案例，不会影响您自建的真实选品记录。"
      )
    ) {
      return;
    }
    setClearingDemo(true);
    try {
      const res = await fetch("/api/seed", { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        showToast("error", data.error || "清空演示数据失败");
        return;
      }
      await refreshList();
      router.refresh();
      showToast(data.deletedCount > 0 ? "success" : "info", data.message);
    } catch {
      showToast("error", "网络异常，清空演示数据失败");
    } finally {
      setClearingDemo(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (
      !window.confirm(
        `确定删除选品调研「${name}」及其关联竞品数据吗？此操作将从 SQLite 数据库永久删除。`
      )
    ) {
      return;
    }
    setDeletingId(id);
    try {
      const res = await fetch(`/api/research/${id}`, { method: "DELETE" });
      if (!res.ok) {
        showToast("error", "删除失败，请重试");
        return;
      }
      setItems((prev) => prev.filter((i) => i.id !== id));
      router.refresh();
      showToast("success", `已从数据库删除「${name}」`);
    } catch {
      showToast("error", "网络异常，删除失败");
    } finally {
      setDeletingId(null);
    }
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items
      .filter((item) => {
        if (statusFilter !== "ALL" && item.status !== statusFilter) return false;
        if (gradeFilter !== "ALL" && item.evaluation.grade !== gradeFilter)
          return false;
        if (siteFilter !== "ALL" && item.targetSite !== siteFilter) return false;
        if (
          q &&
          !item.name.toLowerCase().includes(q) &&
          !item.ukKeyword.toLowerCase().includes(q) &&
          !item.deKeyword.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          (b.evaluation.sortPriorityKey ?? 0) -
          (a.evaluation.sortPriorityKey ?? 0)
      );
  }, [items, statusFilter, gradeFilter, siteFilter, searchQuery]);

  const existingNames = useMemo(
    () => new Set(items.map((i) => i.name)),
    [items]
  );

  // Track ASINs that have already been adopted as primary benchmark projects into the research pool
  const existingTargetAsins = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      const m = String(item.offsiteNotes || "").match(
        /标杆\s*ASIN\s*[：:\s]*([A-Z0-9]{10})/i
      );
      if (m?.[1]) set.add(m[1].toUpperCase());
    }
    return set;
  }, [items]);

  const stats = useMemo(() => {
    const total = items.length;
    const highGrade = items.filter(
      (i) => i.evaluation.grade === "S" || i.evaluation.grade === "A"
    ).length;
    const approved = items.filter((i) => i.status === "APPROVED").length;
    const avgMargin =
      total > 0
        ? items.reduce(
            (sum, i) => sum + i.evaluation.profit.effectiveMarginPct,
            0
          ) / total
        : 0;
    return { total, highGrade, approved, avgMargin };
  }, [items]);

  return (
    <div className="mx-auto max-w-[1400px] px-6 py-8 lg:px-10 space-y-7">
      {/* Header */}
      <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">
            选品与立项
          </h1>
          <p className="mt-1.5 text-sm text-[#6B7280]">
            统一对齐确定性算账口径：体积重 (÷5000) 与 FBA 临界预警、三档压力测试与最大 ACOS 红线、海运倒推排期死线及 VOC 自包装改款直通立项。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setPortfolioModalOpen(true)}
            disabled={items.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-[#111827] hover:bg-[#F3F4F6] transition disabled:opacity-50 cursor-pointer"
          >
            <span>💰 资金池组合校验</span>
          </button>
          <button
            type="button"
            onClick={() => setCalibrationModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs sm:text-sm font-medium text-[#111827] hover:bg-[#F3F4F6] transition cursor-pointer"
          >
            <span>🎯 实盘参数校准</span>
          </button>
          <Link
            href="/research/new"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2 text-sm font-medium text-white hover:bg-[#374151] transition"
          >
            <Plus className="h-4 w-4" />
            <span>新建选品调研</span>
          </Link>
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            toast.type === "success"
              ? "border-emerald-200 bg-emerald-50/80 text-emerald-800"
              : toast.type === "error"
              ? "border-red-200 bg-red-50/80 text-red-800"
              : "border-[#E5E7EB] bg-white text-[#374151]"
          }`}
        >
          <span>{toast.text}</span>
          <div className="flex items-center gap-3">
            {toast.actionHref && toast.actionLabel && (
              <Link
                href={toast.actionHref}
                className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-3 py-1 text-xs font-medium text-white hover:bg-[#374151] transition"
              >
                <span>{toast.actionLabel}</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            )}
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-xs font-medium opacity-70 hover:opacity-100 cursor-pointer"
            >
              关闭
            </button>
          </div>
        </div>
      )}

      {/* Minimal KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5">
          <div className="text-xs font-medium text-[#6B7280]">选品课题总数</div>
          <div className="mt-2.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-3xl font-semibold tracking-tight text-[#111827]">
              {stats.total}
            </span>
            <span className="text-xs text-[#9CA3AF]">条持久化记录</span>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5">
          <div className="text-xs font-medium text-[#6B7280]">S / A 级高潜选品</div>
          <div className="mt-2.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-3xl font-semibold tracking-tight text-[#111827]">
              {stats.highGrade}
            </span>
            <span className="text-xs text-[#9CA3AF]">推荐立项或微创新</span>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5">
          <div className="text-xs font-medium text-[#6B7280]">已立项入库 SKU</div>
          <div className="mt-2.5 flex items-baseline gap-2 tabular-nums">
            <span className="text-3xl font-semibold tracking-tight text-[#111827]">
              {stats.approved}
            </span>
            <span className="text-xs text-[#9CA3AF]">已写入商品中心</span>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5">
          <div className="text-xs font-medium text-[#6B7280]">平均预估毛利率</div>
          <div className="mt-2.5 flex items-baseline gap-2 tabular-nums">
            <span
              className={`text-3xl font-semibold tracking-tight ${
                stats.avgMargin < 15 && stats.total > 0
                  ? "text-red-600"
                  : "text-[#111827]"
              }`}
            >
              {stats.avgMargin.toFixed(1)}%
            </span>
            <span className="text-xs text-[#9CA3AF]">扣减英德 VAT 与头程</span>
          </div>
        </div>
      </div>

      {/* Collapsible UK/DE Real-time Trending & Amazon Keyword Expansion Radar */}
      <TrendingIdeasRadar
        existingNames={existingNames}
        onAdopted={handleRadarAdopted}
      />

      {/* Full Market Data Importer & Hot Product Mining Analyzer (SellerSprite 67-Column Excel/CSV) */}
      <MarketDataAnalyzer
        existingAsins={existingTargetAsins}
        onAdopted={handleMarketAdopted}
      />

      {/* Filter Bar */}
      <div className="rounded-2xl border border-[#E5E7EB] bg-white p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[230px] flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索产品名称或英德核心词..."
                className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] py-2 pl-9 pr-3 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
              />
            </div>

            <CustomSelect<string>
              ariaLabel="按状态筛选"
              value={statusFilter}
              onChange={setStatusFilter}
              unfilteredValue="ALL"
              prefix="状态："
              menuClassName="min-w-[172px]"
              options={[
                { value: "ALL", label: "全部状态" },
                ...(
                  [
                    { value: "RESEARCHING", dotClassName: "bg-[#0071E3]" },
                    { value: "SAMPLED", dotClassName: "bg-amber-500" },
                    { value: "APPROVED", dotClassName: "bg-emerald-500" },
                    { value: "REJECTED", dotClassName: "bg-[#9CA3AF]" },
                  ] as { value: ResearchStatus; dotClassName: string }[]
                ).map((item) => ({
                  value: item.value,
                  label: STATUS_LABELS[item.value],
                  dotClassName: item.dotClassName,
                })),
              ]}
            />

            <CustomSelect<string>
              ariaLabel="按评级筛选"
              value={gradeFilter}
              onChange={setGradeFilter}
              unfilteredValue="ALL"
              menuClassName="min-w-[208px]"
              options={[
                { value: "ALL", label: "全部评级" },
                {
                  value: "S",
                  label: "强烈建议立项",
                  triggerLabel: "强烈建议立项",
                  badge: "S级",
                  badgeClassName:
                    "border-emerald-200/80 bg-emerald-50/80 text-emerald-700",
                },
                {
                  value: "A",
                  label: "微创新后立项",
                  triggerLabel: "微创新后立项",
                  badge: "A级",
                  badgeClassName:
                    "border-[#BFDBFE]/80 bg-[#F0F7FF] text-[#0071E3]",
                },
                {
                  value: "C",
                  label: "建议淘汰",
                  triggerLabel: "建议淘汰",
                  badge: "C级",
                  badgeClassName:
                    "border-amber-200/80 bg-amber-50/80 text-amber-800",
                },
                {
                  value: "PENDING_COMPETITORS",
                  label: "待补充竞品",
                  dotClassName: "bg-slate-400",
                },
                {
                  value: "VETO",
                  label: "红线淘汰",
                  triggerLabel: "红线淘汰",
                  badge: "Veto",
                  badgeClassName:
                    "border-red-200/80 bg-red-50/80 text-red-700",
                },
              ]}
            />

            <CustomSelect<string>
              ariaLabel="按目标站点筛选"
              value={siteFilter}
              onChange={setSiteFilter}
              unfilteredValue="ALL"
              menuClassName="min-w-[184px]"
              options={[
                { value: "ALL", label: "全部站点" },
                {
                  value: "UK_DE",
                  label: "英德双站",
                  badge: "UK+DE",
                  badgeClassName:
                    "border-slate-200 bg-slate-50 text-[#111827]",
                },
                {
                  value: "UK",
                  label: "英国站",
                  hint: "GBP £",
                  badge: "UK",
                  badgeClassName:
                    "border-slate-200 bg-slate-50 text-[#374151]",
                },
                {
                  value: "DE",
                  label: "德国站",
                  hint: "EUR €",
                  badge: "DE",
                  badgeClassName:
                    "border-slate-200 bg-slate-50 text-[#374151]",
                },
              ]}
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-[#6B7280] tabular-nums">
              显示 {filteredItems.length} / {items.length} 条
            </span>
            <div className="inline-flex rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode("table")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                  viewMode === "table"
                    ? "bg-white text-[#111827] border border-[#E5E7EB]"
                    : "text-[#6B7280] hover:text-[#111827] border border-transparent"
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                表格
              </button>
              <button
                type="button"
                onClick={() => setViewMode("cards")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                  viewMode === "cards"
                    ? "bg-white text-[#111827] border border-[#E5E7EB]"
                    : "text-[#6B7280] hover:text-[#111827] border border-transparent"
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                卡片
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Empty State */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D1D5DB] bg-white py-16 text-center">
          <p className="text-base font-semibold text-[#111827]">
            {items.length === 0
              ? "当前暂无选品调研记录"
              : "没有符合当前筛选条件的课题"}
          </p>
          <p className="mt-1.5 text-sm text-[#6B7280]">
            {items.length === 0
              ? "您可以从上方灵感雷达一键「+ 纳入调研」，或新建一条真实选品调研。"
              : "请尝试调整筛选条件或清空搜索关键词。"}
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            {items.length === 0 ? (
              <Link
                href="/research/new"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2 text-sm font-medium text-white hover:bg-[#374151]"
              >
                <Plus className="h-4 w-4" />
                新建真实选品调研
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter("ALL");
                  setGradeFilter("ALL");
                  setSiteFilter("ALL");
                  setSearchQuery("");
                }}
                className="rounded-xl border border-[#E5E7EB] bg-white px-4 py-2 text-sm font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
              >
                重置全部筛选
              </button>
            )}
          </div>
        </div>
      ) : viewMode === "table" ? (
        <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F9FAFB] text-xs font-medium text-[#6B7280]">
                  <th className="py-3.5 pl-6 pr-4">产品信息 &amp; 轨道</th>
                  <th className="px-4 py-3.5">目标站点</th>
                  <th className="px-4 py-3.5">UK / DE 独立通行证 &amp; 置信度</th>
                  <th className="px-4 py-3.5">盈利概率 · 峰值资金 · 年化 ROIC</th>
                  <th className="px-4 py-3.5">英德毛利率对比</th>
                  <th className="px-4 py-3.5">当前状态</th>
                  <th className="py-3.5 pl-4 pr-6 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] text-sm">
                {filteredItems.map((item) => {
                  const ev = item.evaluation;
                  const uk = ev.profit.uk;
                  const de = ev.profit.de;
                  const q = ev.quantDecision;
                  const pq = q.primarySite === "DE" ? q.de : q.uk;
                  const ukV = verdictBadgeMeta(q.uk.verdict);
                  const deV = verdictBadgeMeta(q.de.verdict);

                  return (
                    <tr
                      key={item.id}
                      className="group hover:bg-[#F9FAFB]/80 transition-colors"
                    >
                      <td className="py-4 pl-6 pr-4 max-w-[340px]">
                        <div className="flex items-center gap-3.5">
                          <ProductThumbnail
                            src={item.imageUrl}
                            alt={item.name}
                            className="h-12 w-12"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                title={
                                  q.strategyTrack === "AIR_FAST_TRACK"
                                    ? "政策/事件空运快反轨道"
                                    : "海运长线轨道"
                                }
                                className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                                  q.strategyTrack === "AIR_FAST_TRACK"
                                    ? "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3]"
                                    : "border-[#E5E7EB] bg-[#F9FAFB] text-[#4B5563]"
                                }`}
                              >
                                {q.strategyTrack === "AIR_FAST_TRACK"
                                  ? "✈️ 空运"
                                  : "🚢 海运"}
                              </span>
                              <Link
                                href={`/research/${item.id}`}
                                className="font-medium text-[#111827] group-hover:text-[#0071E3] transition line-clamp-1"
                              >
                                {item.name}
                              </Link>
                              {item.isDemo && (
                                <span className="shrink-0 rounded bg-[#F3F4F6] px-1.5 py-0.5 text-[10px] font-medium text-[#6B7280]">
                                  演示
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6B7280]">
                              <span>趋势：{TREND_LABELS[item.trendStatus]}</span>
                              {ev.seaFreight.hasOverdue &&
                                q.strategyTrack !== "AIR_FAST_TRACK" && (
                                  <span
                                    title="已错过海运最晚下单死线，赶不上海运需按空运重算或放弃"
                                    className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10.5px] font-medium text-red-700"
                                  >
                                    海运超死线
                                  </span>
                                )}
                              {item.product && (
                                <Link
                                  href={`/products?open=${encodeURIComponent(
                                    item.product.id
                                  )}`}
                                  title="点击前往商品中心查看该本地 SKU"
                                  className="rounded border border-emerald-200 bg-emerald-50/70 px-1.5 py-0.5 font-mono text-[11px] font-medium text-emerald-700 hover:bg-emerald-100/80 transition"
                                >
                                  {item.product.sku}
                                </Link>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        <SiteBadge site={item.targetSite as TargetSite} />
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap tabular-nums">
                        <div className="flex flex-wrap items-center gap-1 text-[10.5px]">
                          <span
                            className={`rounded border px-1.5 py-0.5 font-semibold ${ukV.className}`}
                          >
                            UK {ukV.label}
                          </span>
                          <span
                            className={`rounded border px-1.5 py-0.5 font-semibold ${deV.className}`}
                          >
                            DE {deV.label}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#6B7280]">
                          <span>
                            置信度{" "}
                            <strong className="text-[#111827]">
                              {pq.cleanResult.dataConfidencePct}%
                            </strong>
                          </span>
                          <span>·</span>
                          <span>有效 {pq.cleanResult.cleanSamples.length} 条</span>
                        </div>
                      </td>

                      {/* Profit Probability, Peak Cash Trough & Annualized ROIC */}
                      <td className="px-4 py-4 whitespace-nowrap tabular-nums">
                        <div className="flex items-baseline gap-2">
                          <span
                            className={`text-sm font-bold ${
                              pq.cashflow.annualizedRoicPct >= 100
                                ? "text-emerald-700"
                                : pq.cashflow.annualizedRoicPct < 30
                                ? "text-red-600"
                                : "text-[#111827]"
                            }`}
                          >
                            ROIC {pq.cashflow.annualizedRoicPct.toFixed(0)}%
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${
                              pq.monteCarlo.profitProbabilityPct >= 80
                                ? "bg-emerald-50 text-emerald-700"
                                : pq.monteCarlo.profitProbabilityPct < 70
                                ? "bg-red-50 text-red-700"
                                : "bg-amber-50 text-amber-800"
                            }`}
                          >
                            胜率 {pq.monteCarlo.profitProbabilityPct.toFixed(0)}%
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-[#6B7280]">
                          峰值资金{" "}
                          <strong className="text-[#111827]">
                            ¥{pq.cashflow.peakCashTroughRmb.toLocaleString()}
                          </strong>
                          {pq.cashflow.cashBreakevenMonth !== null && (
                            <span> · M{pq.cashflow.cashBreakevenMonth}回正</span>
                          )}
                        </div>
                      </td>

                      {/* UK & DE Side-by-Side Independent Margin */}
                      <td className="px-4 py-4 whitespace-nowrap tabular-nums">
                        <div className="flex flex-col gap-1 text-xs">
                          <div className="flex items-center gap-1.5">
                            <span className="w-6 text-[11px] font-semibold text-[#6B7280]">
                              UK
                            </span>
                            <span
                              className={`font-semibold ${
                                uk.marginWarning
                                  ? "text-red-600"
                                  : "text-[#111827]"
                              }`}
                            >
                              {uk.marginPct.toFixed(1)}%
                            </span>
                            <span className="text-[#6B7280]">
                              (¥{Math.round(uk.netProfitRmb)})
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="w-6 text-[11px] font-semibold text-[#6B7280]">
                              DE
                            </span>
                            <span
                              className={`font-semibold ${
                                de.marginWarning
                                  ? "text-red-600"
                                  : "text-[#111827]"
                              }`}
                            >
                              {de.marginPct.toFixed(1)}%
                            </span>
                            <span className="text-[#6B7280]">
                              (¥{Math.round(de.netProfitRmb)})
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        <StatusBadge status={item.status as ResearchStatus} />
                      </td>

                      <td className="py-4 pl-4 pr-6 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <a
                            href={build1688SearchUrl(item.name)}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="前往 1688 搜索同款工厂货源"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1.5 text-xs font-medium text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827] transition"
                          >
                            <span>1688 搜货源</span>
                            <ExternalLink className="h-3 w-3 text-[#9CA3AF]" />
                          </a>
                          <Link
                            href={`/research/${item.id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition"
                          >
                            <span>工作台</span>
                            <ArrowUpRight className="h-3.5 w-3.5 text-[#6B7280]" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id, item.name)}
                            disabled={deletingId === item.id}
                            title="删除该选品课题"
                            className="rounded-lg p-1.5 text-[#9CA3AF] hover:bg-red-50 hover:text-red-600 transition cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filteredItems.map((item) => {
            const ev = item.evaluation;
            const uk = ev.profit.uk;
            const de = ev.profit.de;
            const isPending = ev.grade === "PENDING_COMPETITORS";

            return (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-2xl border border-[#E5E7EB] bg-white p-6 hover:border-[#D1D5DB] transition"
              >
                <div>
                  <div className="flex items-start gap-4">
                    <ProductThumbnail
                      src={item.imageUrl}
                      alt={item.name}
                      className="h-16 w-16"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <SiteBadge site={item.targetSite as TargetSite} />
                        <StatusBadge status={item.status as ResearchStatus} />
                      </div>
                      <Link
                        href={`/research/${item.id}`}
                        className="mt-2.5 block text-[15px] font-semibold text-[#111827] hover:text-[#0071E3] line-clamp-2"
                      >
                        {item.name}
                      </Link>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center gap-1.5 tabular-nums">
                    <span className="rounded border border-[#E5E7EB] bg-[#F9FAFB] px-1.5 py-0.5 text-[10.5px] font-medium text-[#374151]">
                      {ev.quantDecision.strategyTrack === "AIR_FAST_TRACK"
                        ? "✈️ 空运快反"
                        : "🚢 海运长线"}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10.5px] font-semibold ${
                        verdictBadgeMeta(ev.quantDecision.uk.verdict).className
                      }`}
                    >
                      UK {verdictBadgeMeta(ev.quantDecision.uk.verdict).label}
                    </span>
                    <span
                      className={`rounded border px-1.5 py-0.5 text-[10.5px] font-semibold ${
                        verdictBadgeMeta(ev.quantDecision.de.verdict).className
                      }`}
                    >
                      DE {verdictBadgeMeta(ev.quantDecision.de.verdict).label}
                    </span>
                    {(() => {
                      const pq =
                        ev.quantDecision.primarySite === "DE"
                          ? ev.quantDecision.de
                          : ev.quantDecision.uk;
                      return (
                        <span className="rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-[#111827]">
                          ROIC {pq.cashflow.annualizedRoicPct.toFixed(0)}% · 胜率{" "}
                          {pq.monteCarlo.profitProbabilityPct.toFixed(0)}% · 峰值 ¥
                          {pq.cashflow.peakCashTroughRmb.toLocaleString()}
                        </span>
                      );
                    })()}
                    {item.product && (
                      <Link
                        href={`/products?open=${encodeURIComponent(
                          item.product.id
                        )}`}
                        title="点击前往商品中心查看该本地 SKU"
                        className="rounded border border-emerald-200 bg-emerald-50/70 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-700 hover:bg-emerald-100/80 transition"
                      >
                        {item.product.sku}
                      </Link>
                    )}
                  </div>

                  {/* Dual-site Profit & Median-Price Stress Margin */}
                  <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5 tabular-nums">
                    <div>
                      <div className="text-[11px] text-[#6B7280]">
                        英国站 UK (20% VAT)
                      </div>
                      <div
                        className={`mt-1 text-sm font-semibold ${
                          uk.marginWarning ? "text-red-600" : "text-[#111827]"
                        }`}
                      >
                        {uk.marginPct.toFixed(1)}%{" "}
                        <span className="text-xs font-normal text-[#6B7280]">
                          (¥{Math.round(uk.netProfitRmb)})
                        </span>
                      </div>
                      {uk.marginAtMedianPct !== null && (
                        <div className="mt-0.5 text-[10.5px] text-[#6B7280]">
                          中位价净利{" "}
                          <strong
                            className={
                              uk.marginAtMedianPct < 10
                                ? "text-red-600"
                                : "text-[#374151]"
                            }
                          >
                            {uk.marginAtMedianPct.toFixed(1)}%
                          </strong>
                        </div>
                      )}
                    </div>
                    <div className="border-l border-[#E5E7EB] pl-3">
                      <div className="text-[11px] text-[#6B7280]">
                        德国站 DE (19% VAT)
                      </div>
                      <div
                        className={`mt-1 text-sm font-semibold ${
                          de.marginWarning ? "text-red-600" : "text-[#111827]"
                        }`}
                      >
                        {de.marginPct.toFixed(1)}%{" "}
                        <span className="text-xs font-normal text-[#6B7280]">
                          (¥{Math.round(de.netProfitRmb)})
                        </span>
                      </div>
                      {de.marginAtMedianPct !== null && (
                        <div className="mt-0.5 text-[10.5px] text-[#6B7280]">
                          中位价净利{" "}
                          <strong
                            className={
                              de.marginAtMedianPct < 10
                                ? "text-red-600"
                                : "text-[#374151]"
                            }
                          >
                            {de.marginAtMedianPct.toFixed(1)}%
                          </strong>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between border-t border-[#E5E7EB] pt-4">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id, item.name)}
                      disabled={deletingId === item.id}
                      className="inline-flex items-center gap-1 text-xs text-[#9CA3AF] hover:text-red-600 transition cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      删除
                    </button>
                    <a
                      href={build1688SearchUrl(item.name)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#6B7280] hover:text-[#111827] transition"
                    >
                      1688 搜货源
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <Link
                    href={`/research/${item.id}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#111827] hover:text-[#0071E3]"
                  >
                    进入工作台
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Portfolio Cashflow Stacking Modal */}
      <PortfolioCashflowModal
        open={portfolioModalOpen}
        items={items}
        onClose={() => setPortfolioModalOpen(false)}
      />

      {/* Live Model Calibration Modal */}
      <CalibrationManagerModal
        open={calibrationModalOpen}
        onClose={() => setCalibrationModalOpen(false)}
        onChanged={() => {
          void refreshList();
          router.refresh();
        }}
      />
    </div>
  );
}
