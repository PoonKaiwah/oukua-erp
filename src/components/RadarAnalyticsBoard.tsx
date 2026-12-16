"use client";

import { useMemo, useState } from "react";
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  Search,
  X,
  Package,
} from "lucide-react";
import {
  RADAR_CATEGORY_LABELS,
  RADAR_DOMAIN_ORDER,
  TERM_INTENT_META,
  type RadarCategory,
  type RadarDomainCategory,
  type RadarMarket,
  type TermIntent,
  type TrendingIdeaCard,
} from "@/lib/trending-engine";
import { useTranslationContext } from "./TranslationProvider";

interface Props {
  allItems: TrendingIdeaCard[];
  market?: RadarMarket;
  selectedCategory: RadarCategory;
  selectedTermId: string | null;
  dataFreshness?: "live" | "cache" | "empty";
  fetchedAtLabel?: string;
  onManualRefresh?: () => void;
  onSelectCategory: (cat: RadarCategory) => void;
  onSelectTerm: (card: TrendingIdeaCard) => void;
  onClearSelectedTerm: () => void;
}

interface TooltipState {
  card: TrendingIdeaCard;
  top: number;
  left: number;
}

const DOMAIN_SHORT_LABELS: Record<RadarDomainCategory, string> = {
  HOME_LIVING: "家居生活",
  HEALTH_CARE: "健康个护",
  OUTDOOR_TRAVEL: "户外出行",
  FESTIVAL_SOCIAL: "节日社交",
  ENERGY_TECH: "能源数码",
};

export function IntentMicroBadge({
  intent,
  compact = true,
}: {
  intent: TermIntent;
  compact?: boolean;
}) {
  const styles: Record<TermIntent, string> = {
    PAIN_SCENE: "border-amber-200/80 bg-amber-50/70 text-amber-800",
    TREND_TOPIC: "border-[#BFDBFE]/80 bg-[#F0F7FF] text-[#0071E3]",
    DIRECT_PRODUCT: "border-[#E5E7EB] bg-[#F3F4F6] text-[#4B5563]",
  };

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium leading-none ${styles[intent]}`}
    >
      {compact
        ? TERM_INTENT_META[intent].shortLabel
        : TERM_INTENT_META[intent].label}
    </span>
  );
}

function getEffectiveHeat(item: TrendingIdeaCard, market: RadarMarket): number {
  const raw =
    market === "UK"
      ? item.ukHeatIndex
      : market === "DE"
      ? item.deHeatIndex
      : item.heatIndex;
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return Math.min(100, Math.round(n));
  const fallback = Number(item.heatIndex);
  return Number.isFinite(fallback) && fallback > 0
    ? Math.min(100, Math.round(fallback))
    : 0;
}

function getEffectiveSurge(item: TrendingIdeaCard): number {
  const n = Number(item.surgePct);
  if (Number.isFinite(n) && n > 0) return Math.round(n);
  const parsed = Number(String(item.surgeLabel || "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
}

function getEffectiveDisplayTerm(
  item: TrendingIdeaCard,
  market: RadarMarket
): string {
  if (market === "UK") return item.ukTerm || item.term;
  if (market === "DE") return item.deTerm || item.term;
  return item.term;
}

export function RadarAnalyticsBoard({
  allItems,
  market = "UK_DE",
  selectedCategory,
  selectedTermId,
  dataFreshness = "cache",
  fetchedAtLabel = "",
  onManualRefresh,
  onSelectCategory,
  onSelectTerm,
  onClearSelectedTerm,
}: Props) {
  const [chartCollapsed, setChartCollapsed] = useState(false);
  const [termFilter, setTermFilter] = useState("");
  const [intentFilter, setIntentFilter] = useState<"ALL" | TermIntent>("ALL");
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const { bilingualEnabled } = useTranslationContext();

  const marketLabel =
    market === "UK"
      ? "英国站 UK"
      : market === "DE"
      ? "德国站 DE"
      : "英德双站共振";

  // Domain statistics strictly counting search terms (词), site-specific average heat, and average surge %
  const domainStats = useMemo(() => {
    const map = new Map<
      RadarDomainCategory,
      { termCount: number; sumHeat: number; sumSurge: number }
    >();

    for (const domain of RADAR_DOMAIN_ORDER) {
      map.set(domain, { termCount: 0, sumHeat: 0, sumSurge: 0 });
    }

    for (const item of allItems) {
      const prev = map.get(item.category);
      if (!prev) continue;
      prev.termCount += 1;
      prev.sumHeat += getEffectiveHeat(item, market);
      prev.sumSurge += getEffectiveSurge(item);
    }

    return RADAR_DOMAIN_ORDER.map((domain) => {
      const agg = map.get(domain)!;
      const avgHeat =
        agg.termCount > 0
          ? Math.round((agg.sumHeat / agg.termCount) * 10) / 10
          : 0;
      const avgSurge =
        agg.termCount > 0 ? Math.round(agg.sumSurge / agg.termCount) : 0;
      return {
        domain,
        label: RADAR_CATEGORY_LABELS[domain],
        shortLabel: DOMAIN_SHORT_LABELS[domain],
        termCount: agg.termCount,
        avgHeat,
        avgSurge,
      };
    });
  }, [allItems, market]);

  const maxDomainAvg = useMemo(
    () => Math.max(...domainStats.map((d) => d.avgHeat), 0),
    [domainStats]
  );

  const topDomainStat = useMemo(() => {
    const populated = domainStats.filter((d) => d.termCount > 0 && d.avgHeat > 0);
    if (populated.length === 0) return null;
    return populated.reduce((best, cur) =>
      cur.avgHeat > best.avgHeat ||
      (cur.avgHeat === best.avgHeat && cur.avgSurge > best.avgSurge)
        ? cur
        : best
    );
  }, [domainStats]);

  // Top 30 ranked search terms strictly sorted by site-specific search heat (0-100)
  const top30Items = useMemo(() => {
    const q = termFilter.trim().toLowerCase();
    return [...allItems]
      .filter((item) => {
        if (selectedCategory !== "ALL" && item.category !== selectedCategory) {
          return false;
        }
        if (intentFilter !== "ALL" && item.termIntent !== intentFilter) {
          return false;
        }
        if (
          q &&
          !item.term.toLowerCase().includes(q) &&
          !item.ukTerm.toLowerCase().includes(q) &&
          !item.deTerm.toLowerCase().includes(q) &&
          !item.zhTitle.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => getEffectiveHeat(b, market) - getEffectiveHeat(a, market))
      .slice(0, 30);
  }, [allItems, market, selectedCategory, intentFilter, termFilter]);

  const handleDomainToggle = (domain: RadarCategory) => {
    if (domain === "ALL") {
      onSelectCategory("ALL");
      return;
    }
    onSelectCategory(selectedCategory === domain ? "ALL" : domain);
  };

  const handleRowMouseEnter = (
    e: React.MouseEvent<HTMLButtonElement>,
    card: TrendingIdeaCard
  ) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const tooltipW = 310;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    let left = rect.left + Math.min(200, rect.width * 0.35);
    if (left + tooltipW > viewportW - 16) {
      left = Math.max(16, viewportW - tooltipW - 16);
    }

    let top = rect.bottom + 8;
    if (top + 170 > viewportH) {
      top = Math.max(16, rect.top - 174);
    }

    setTooltip({ card, top, left });
  };

  return (
    <div className="rounded-2xl border border-[#E5E7EB] bg-[#F9FAFB]/70 p-4 sm:p-5 space-y-4">
      {/* Real Data Freshness & Source Banner on Charts + Top 30 */}
      {fetchedAtLabel && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-[11.5px]">
          <span
            className={`inline-flex items-center gap-1.5 font-medium tabular-nums ${
              dataFreshness === "live" ? "text-emerald-700" : "text-[#374151]"
            }`}
          >
            {dataFreshness === "live"
              ? `🟢 实时接口抓取 · 更新于 ${fetchedAtLabel}`
              : `📦 本地缓存数据 · 抓取于 ${fetchedAtLabel}（点击手动更新）`}
          </span>
          {onManualRefresh && (
            <button
              type="button"
              onClick={onManualRefresh}
              className="text-[11px] font-medium text-[#0071E3] hover:underline cursor-pointer"
            >
              🔄 手动更新数据
            </button>
          )}
        </div>
      )}

      {/* 1. Top Category Pills Bar (Explicit unit: 词) + Collapse Chart Button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleDomainToggle("ALL")}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
              selectedCategory === "ALL"
                ? "border-[#111827] bg-[#111827] text-white"
                : "border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F3F4F6]"
            }`}
          >
            <span>全部领域</span>
            <span
              className={`rounded-full px-1.5 py-0.2 text-[10.5px] tabular-nums ${
                selectedCategory === "ALL"
                  ? "bg-white/20 text-white"
                  : "bg-[#F3F4F6] text-[#6B7280]"
              }`}
            >
              {allItems.length}词
            </span>
          </button>

          {domainStats.map((stat) => {
            const active = selectedCategory === stat.domain;
            return (
              <button
                key={stat.domain}
                type="button"
                onClick={() => handleDomainToggle(stat.domain)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  active
                    ? "border-[#0071E3] bg-[#0071E3] text-white"
                    : "border-[#E5E7EB] bg-white text-[#374151] hover:border-[#D1D5DB] hover:bg-[#F3F4F6]"
                }`}
              >
                <span>{stat.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10.5px] tabular-nums ${
                    active
                      ? "bg-white/20 text-white"
                      : "bg-[#F3F4F6] text-[#6B7280]"
                  }`}
                >
                  {stat.termCount}词
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setChartCollapsed((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
        >
          <BarChart3 className="h-3.5 w-3.5" />
          <span>{chartCollapsed ? "展开图表" : "收起图表"}</span>
          {chartCollapsed ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {/* 2. Dual-Column Interactive Board (5 cols Domain Heat + Surge / 7 cols Top 30 Terms) */}
      {!chartCollapsed && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch">
          {/* LEFT (5 cols): Domain Average Term Heat & Overall Surge Bar Chart */}
          <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-[#E5E7EB] bg-white p-5">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold tracking-tight text-[#111827]">
                    各领域搜索词条平均热度与飙升幅度（{marketLabel}）
                  </h3>
                  <p className="mt-0.5 text-[11px] text-[#6B7280]">
                    按领域聚合热搜词条均值（非商品数），点击柱子联动筛选右侧与下方卡片
                  </p>
                </div>
                {selectedCategory !== "ALL" && (
                  <button
                    type="button"
                    onClick={() => onSelectCategory("ALL")}
                    className="shrink-0 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-1 text-[11px] font-medium text-[#6B7280] hover:text-[#111827] cursor-pointer"
                  >
                    取消筛选
                  </button>
                )}
              </div>

              {/* Vertical Bar Chart Canvas (Y-axis 0-100) */}
              <div className="mt-6 relative h-[335px] select-none">
                {[100, 75, 50, 25, 0].map((tick) => (
                  <div
                    key={tick}
                    className="pointer-events-none absolute inset-x-0 flex items-center"
                    style={{ bottom: `${(tick / 100) * 245 + 48}px` }}
                  >
                    <span className="w-7 pr-2 text-right text-[10px] text-[#9CA3AF] tabular-nums">
                      {tick}
                    </span>
                    <div
                      className={`flex-1 border-t ${
                        tick === 0
                          ? "border-[#E5E7EB]"
                          : "border-dashed border-[#F3F4F6]"
                      }`}
                    />
                  </div>
                ))}

                {/* Bars */}
                <div className="absolute inset-x-0 bottom-0 top-0 pl-8 pr-2 flex items-end justify-between gap-2 pb-[48px]">
                  {domainStats.map((stat) => {
                    const isSelected = selectedCategory === stat.domain;
                    const isDimmed =
                      selectedCategory !== "ALL" && !isSelected;
                    const isTopDomain =
                      stat.avgHeat > 0 && stat.avgHeat === maxDomainAvg;
                    const barHeightPx = Math.max(
                      stat.termCount > 0 ? 12 : 4,
                      Math.round((stat.avgHeat / 100) * 245)
                    );

                    return (
                      <button
                        key={stat.domain}
                        type="button"
                        onClick={() => handleDomainToggle(stat.domain)}
                        className="group relative flex flex-1 flex-col items-center justify-end h-full focus:outline-none cursor-pointer"
                      >
                        {/* Domain Avg Surge + Avg Heat Stack Above Bar */}
                        {stat.termCount > 0 && (
                          <div className="mb-1.5 flex flex-col items-center leading-tight tabular-nums">
                            <span
                              className={`text-[10px] font-semibold ${
                                isDimmed
                                  ? "text-[#9CA3AF]"
                                  : "text-emerald-700"
                              }`}
                            >
                              +{stat.avgSurge}%
                            </span>
                            <span
                              className={`text-xs font-semibold transition-colors ${
                                isSelected
                                  ? "text-[#0071E3]"
                                  : isDimmed
                                  ? "text-[#9CA3AF]"
                                  : "text-[#111827]"
                              }`}
                            >
                              {stat.avgHeat.toFixed(1)}
                            </span>
                          </div>
                        )}

                        {/* Bar Column */}
                        <div
                          className={`w-full max-w-[44px] rounded-t-lg transition-all duration-300 ${
                            isSelected
                              ? "bg-[#0071E3]"
                              : isDimmed
                              ? "bg-[#E5E7EB] group-hover:bg-[#CBD5E1]"
                              : isTopDomain
                              ? "bg-[#18181B] group-hover:bg-[#0071E3]"
                              : "bg-[#64748B] group-hover:bg-[#18181B]"
                          }`}
                          style={{ height: `${barHeightPx}px` }}
                        />

                        {/* X-axis Domain Label + Term Count */}
                        <div className="absolute -bottom-[42px] flex flex-col items-center text-center">
                          <span
                            className={`text-[11px] font-medium whitespace-nowrap transition-colors ${
                              isSelected
                                ? "text-[#0071E3] font-semibold"
                                : isDimmed
                                ? "text-[#9CA3AF]"
                                : "text-[#374151]"
                            }`}
                          >
                            {stat.shortLabel}
                          </span>
                          <span className="text-[10px] text-[#9CA3AF] tabular-nums">
                            {stat.termCount}词
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] pt-3 text-[11px] text-[#6B7280]">
              {topDomainStat ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-[#18181B]" />
                    <span>最高热度领域：</span>
                    <strong className="font-semibold text-[#111827]">
                      {topDomainStat.label}
                    </strong>
                    <span className="text-[#9CA3AF] tabular-nums">
                      ({topDomainStat.avgHeat.toFixed(1)}分)
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200/80 bg-emerald-50/80 px-1.5 py-0.5 font-semibold text-emerald-700 tabular-nums">
                    +{topDomainStat.avgSurge}% 领域均飙升
                  </span>
                </div>
              ) : (
                <span className="text-[#9CA3AF]">最高热度领域：暂无数据</span>
              )}
              <span className="tabular-nums text-[#9CA3AF]">
                口径：{marketLabel}
              </span>
            </div>
          </div>

          {/* RIGHT (7 cols): Top 30 Real Search Terms Horizontal Bar Leaderboard */}
          <div className="lg:col-span-7 flex flex-col rounded-xl border border-[#E5E7EB] bg-white p-5">
            {/* Header + Intent Quick Filter + Mini Search */}
            <div className="space-y-3 border-b border-[#E5E7EB] pb-3.5">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold tracking-tight text-[#111827]">
                      Top 30 热搜词条热度排行榜
                    </h3>
                    <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[10.5px] font-medium text-[#6B7280] tabular-nums">
                      {top30Items.length}词
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#6B7280]">
                    按词条自身搜索热度排序（融合痛点、场景、话题与商品词），点击直达衍生选品卡片
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {selectedTermId && (
                    <button
                      type="button"
                      onClick={onClearSelectedTerm}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#BFDBFE] bg-[#F0F7FF] px-2.5 py-1.5 text-[11px] font-medium text-[#0071E3] hover:bg-[#E0F0FF] cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                      清除定位
                    </button>
                  )}

                  <div className="relative w-full sm:w-44">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
                    <input
                      type="text"
                      value={termFilter}
                      onChange={(e) => setTermFilter(e.target.value)}
                      placeholder="过滤词条..."
                      className="w-full rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] py-1.5 pl-8 pr-6 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                    {termFilter && (
                      <button
                        type="button"
                        onClick={() => setTermFilter("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-[#111827] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Compact Term Intent Filter Chips */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#9CA3AF] mr-1">词性筛选：</span>
                {(
                  [
                    { key: "ALL", label: "全部词性" },
                    { key: "PAIN_SCENE", label: "痛点/场景词" },
                    { key: "TREND_TOPIC", label: "趋势/话题词" },
                    { key: "DIRECT_PRODUCT", label: "直接商品词" },
                  ] as const
                ).map((opt) => {
                  const active = intentFilter === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setIntentFilter(opt.key)}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                        active
                          ? "border-[#111827] bg-[#111827] text-white"
                          : "border-[#E5E7EB] bg-[#F9FAFB] text-[#6B7280] hover:text-[#111827]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Top 30 Horizontal Bar Rows */}
            <div
              className="mt-3 max-h-[460px] overflow-y-auto pr-1.5 space-y-1.5"
              onScroll={() => setTooltip(null)}
            >
              {top30Items.length === 0 ? (
                <div className="py-16 text-center text-xs text-[#9CA3AF]">
                  当前筛选条件下暂无匹配词条
                </div>
              ) : (
                top30Items.map((card, idx) => {
                  const rank = idx + 1;
                  const isTop3 = rank <= 3;
                  const isSelected = selectedTermId === card.id;
                  const effectiveHeat = getEffectiveHeat(card, market);
                  const displayTerm = getEffectiveDisplayTerm(card, market);
                  const barColor = isSelected
                    ? "bg-[#0071E3]"
                    : isTop3
                    ? "bg-[#18181B]"
                    : effectiveHeat >= 87
                    ? "bg-[#0071E3]/85"
                    : "bg-[#64748B]/75";

                  return (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => onSelectTerm(card)}
                      onMouseEnter={(e) => handleRowMouseEnter(e, card)}
                      onMouseLeave={() => setTooltip(null)}
                      className={`group w-full rounded-xl border px-3 py-2.5 text-left transition cursor-pointer ${
                        isSelected
                          ? "border-[#0071E3] bg-[#F0F7FF]/70"
                          : "border-transparent bg-[#F9FAFB]/70 hover:border-[#E5E7EB] hover:bg-white"
                      }`}
                    >
                      {/* Row Top: Rank + Term + Intent Badge + Score + Volume + Surge */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span
                            className={`inline-flex h-5 min-w-[26px] shrink-0 items-center justify-center rounded-md px-1 text-[10.5px] tabular-nums ${
                              isTop3
                                ? "bg-[#18181B] font-semibold text-white"
                                : "bg-[#E5E7EB]/80 font-medium text-[#6B7280]"
                            }`}
                          >
                            #{rank}
                          </span>
                          <IntentMicroBadge intent={card.termIntent} compact />
                          {bilingualEnabled && card.zhTitle ? (
                            <>
                              <span className="truncate text-xs font-semibold text-[#111827] group-hover:text-[#0071E3] transition">
                                {card.zhTitle}
                              </span>
                              <span className="hidden truncate text-[11px] text-[#6B7280] xl:inline">
                                {displayTerm}
                              </span>
                            </>
                          ) : (
                            <span className="truncate text-xs font-semibold text-[#111827] group-hover:text-[#0071E3] transition">
                              {displayTerm}
                            </span>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2 tabular-nums">
                          <span className="text-xs font-semibold text-[#111827]">
                            {effectiveHeat} 分
                          </span>
                          <span className="rounded-md border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[10.5px] font-medium text-[#4B5563]">
                            {card.volumeLabel}
                          </span>
                          <span className="rounded-md border border-emerald-200/80 bg-emerald-50/90 px-1.5 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                            +{getEffectiveSurge(card)}%
                          </span>
                        </div>
                      </div>

                      {/* Row Bottom: Horizontal Heat Progress Bar + Chinese subtitle on small screens */}
                      <div className="mt-2 flex items-center gap-2.5">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E5E7EB]/80">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                            style={{
                              width: `${Math.min(100, Math.max(6, effectiveHeat))}%`,
                            }}
                          />
                        </div>
                        <span className="shrink-0 text-[10px] text-[#9CA3AF]">
                          {DOMAIN_SHORT_LABELS[card.category]} · 衍生{" "}
                          {card.recommendedProducts.length} 品
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fixed-Position Hover Tooltip */}
      {tooltip && (
        <div
          className="pointer-events-none fixed z-50 w-[310px] rounded-xl border border-[#E5E7EB] bg-white/95 p-3.5 backdrop-blur-xs shadow-sm"
          style={{ top: tooltip.top, left: tooltip.left }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#111827] line-clamp-1">
                {tooltip.card.term}
              </div>
              <div className="mt-0.5 text-[11px] text-[#6B7280]">
                {tooltip.card.zhTitle}
              </div>
            </div>
            <IntentMicroBadge intent={tooltip.card.termIntent} compact={false} />
          </div>

          <div className="mt-3 space-y-2 border-t border-[#E5E7EB] pt-2.5 tabular-nums">
            <div className="flex items-center gap-2 text-[11px]">
              <span className="w-12 shrink-0 font-medium text-[#374151]">
                英国 UK
              </span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#F3F4F6]">
                <div
                  className="h-full rounded-full bg-[#18181B]"
                  style={{ width: `${tooltip.card.ukHeatIndex}%` }}
                />
              </div>
              <span className="w-9 text-right font-semibold text-[#111827]">
                {tooltip.card.ukHeatIndex} 分
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px]">
              <span className="w-12 shrink-0 font-medium text-[#374151]">
                德国 DE
              </span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#F3F4F6]">
                <div
                  className="h-full rounded-full bg-[#0071E3]"
                  style={{ width: `${tooltip.card.deHeatIndex}%` }}
                />
              </div>
              <span className="w-9 text-right font-semibold text-[#0071E3]">
                {tooltip.card.deHeatIndex} 分
              </span>
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between border-t border-[#E5E7EB] pt-2 text-[11px] text-[#4B5563]">
            <span className="inline-flex items-center gap-1 font-medium text-[#111827]">
              <Package className="h-3.5 w-3.5 text-[#6B7280]" />
              衍生 {tooltip.card.recommendedProducts.length} 款可售选品
            </span>
            <span className="text-[#0071E3] font-medium">点击查看衍生品 →</span>
          </div>
        </div>
      )}
    </div>
  );
}
