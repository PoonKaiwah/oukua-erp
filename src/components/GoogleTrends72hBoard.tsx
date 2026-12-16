"use client";

import { useMemo, useState } from "react";
import {
  Flame,
  Landmark,
  RefreshCw,
  Search,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Lightbulb,
  Sparkles,
  HelpCircle,
  Clock,
  Layers,
} from "lucide-react";
import {
  HEAT_TIER_META,
  type ClusteredTrendTopic,
  type GoogleTrends72hResponse,
  type TrendHeatTier,
} from "@/lib/google-trends-72h";
import type { AssociateSignalInput } from "@/lib/product-associator";
import type { SignalMarksMap, SignalMarkStatus } from "@/lib/signal-marks";
import { SignalMarkActions } from "./SignalMarkActions";
import { HotKeywordsMatrix } from "./HotKeywordsMatrix";

interface Props {
  initialFeed: GoogleTrends72hResponse;
  activeSignalId: string | null;
  signalMarks: SignalMarksMap;
  markFilter: "ALL" | "DIRECTION" | "PICKED" | "UNMARKED";
  hideSkipped: boolean;
  onAssociateSignal: (
    signal: AssociateSignalInput,
    opts?: { autoAi?: boolean }
  ) => void;
  onToggleMark: (params: {
    signalId: string;
    status: SignalMarkStatus | "NONE";
    signalTitle: string;
    signalKind: "BLUE_OCEAN" | "TREND_72H" | "POLICY_RECALL";
  }) => void;
}

type SiteFilter = "ALL" | "UK" | "DE" | "RESONANCE";
type FocusFilter = "ALL" | "POLICY" | "L1" | "L2" | "L3";

function formatCountdown(ms: number): string {
  if (ms <= 0) return "即将自动更新";
  const totalMins = Math.max(1, Math.ceil(ms / 60_000));
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  if (h <= 0) return `${m} 分钟后自动更新`;
  if (m === 0) return `${h} 小时后自动更新`;
  return `${h} 小时 ${m} 分后自动更新`;
}

export function GoogleTrends72hBoard({
  initialFeed,
  activeSignalId,
  signalMarks,
  markFilter,
  hideSkipped,
  onAssociateSignal,
  onToggleMark,
}: Props) {
  const [feed, setFeed] = useState<GoogleTrends72hResponse>(initialFeed);
  const [refreshing, setRefreshing] = useState(false);
  const [siteFilter, setSiteFilter] = useState<SiteFilter>("ALL");
  const [focusFilter, setFocusFilter] = useState<FocusFilter>("ALL");
  const [query, setQuery] = useState("");
  const [showTierRules, setShowTierRules] = useState(false);
  const [expandedClusters, setExpandedClusters] = useState<Record<string, boolean>>({});
  const [showAllLowTier, setShowAllLowTier] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleManualRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setNotice(null);
    try {
      const res = await fetch("/api/trends/google-72h?refresh=1", {
        cache: "no-store",
      });
      const json = (await res.json()) as GoogleTrends72hResponse & { error?: string };
      if (!res.ok) {
        setNotice(json.error || "刷新谷歌近 3 天热搜失败，请检查代理或稍后重试。");
        return;
      }
      setFeed(json);
      setNotice(
        `已完成实时抓取与智能去重合并：共 ${json.counts.rawMergedCount} 条 72h 热搜词聚合成 ${json.counts.totalTopics} 个主题（含 ${json.counts.policyCount} 条新闻政策）。`
      );
    } catch {
      setNotice("网络异常，暂时无法连接 Google Trends RSS。");
    } finally {
      setRefreshing(false);
    }
  };

  const filteredTopics = useMemo(() => {
    const q = query.trim().toLowerCase();
    return feed.topics.filter((t) => {
      const mark = signalMarks[t.id];
      if (hideSkipped && mark?.status === "SKIPPED") return false;
      if (markFilter === "DIRECTION" && mark?.status !== "DIRECTION") return false;
      if (markFilter === "PICKED" && mark?.status !== "PICKED") return false;
      if (markFilter === "UNMARKED" && mark?.status) return false;

      if (siteFilter === "UK" && !t.sites.includes("UK")) return false;
      if (siteFilter === "DE" && !t.sites.includes("DE")) return false;
      if (siteFilter === "RESONANCE" && !t.isUkDeResonance) return false;

      if (focusFilter === "POLICY" && !t.isPolicyNews) return false;
      if (focusFilter === "L1" && t.tier !== "L1") return false;
      if (focusFilter === "L2" && t.tier !== "L2") return false;
      if (focusFilter === "L3" && t.tier !== "L3") return false;

      if (q) {
        const hay = [
          t.primaryTerm,
          t.primaryZhTerm,
          t.policyCategory,
          ...t.mergedTerms.map((m) => `${m.term} ${m.zhTerm}`),
          ...t.newsItems.map((n) => `${n.title} ${n.zhTitle || ""}`),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    feed.topics,
    signalMarks,
    markFilter,
    hideSkipped,
    siteFilter,
    focusFilter,
    query,
  ]);

  const { primaryVisibleTopics, collapsedL4Count } = useMemo(() => {
    if (showAllLowTier || focusFilter !== "ALL" || query.trim() !== "") {
      return { primaryVisibleTopics: filteredTopics, collapsedL4Count: 0 };
    }
    const nonL4 = filteredTopics.filter((t) => t.tier !== "L4" || t.isPolicyNews);
    const pureL4 = filteredTopics.filter((t) => t.tier === "L4" && !t.isPolicyNews);
    // Show up to 4 L4 topics cleanly when overall topics are few; collapse excess L4s
    const keepL4 = nonL4.length >= 10 ? 0 : Math.max(0, 10 - nonL4.length);
    const visible = [...nonL4, ...pureL4.slice(0, keepL4)];
    return {
      primaryVisibleTopics: visible,
      collapsedL4Count: Math.max(0, pureL4.length - keepL4),
    };
  }, [filteredTopics, showAllLowTier, focusFilter, query]);

  const buildTopicKeywords = (topic: ClusteredTrendTopic) => ({
    ukKeywords: [topic.ukTerm || topic.primaryTerm].filter(Boolean),
    deKeywords: [topic.deTerm || topic.primaryTerm].filter(Boolean),
    sourcingKeywordsCn: [topic.primaryZhTerm || topic.primaryTerm].filter(Boolean),
    opportunityType: topic.isPolicyNews ? "消费新规刚需" : undefined,
  });

  const toAssociatePayload = (
    topic: ClusteredTrendTopic,
    overrideKw?: { keyword: string; site: "UK" | "DE" }
  ): AssociateSignalInput => {
    const site = overrideKw
      ? overrideKw.site
      : topic.sites.length === 2
      ? "BOTH"
      : topic.sites[0] === "DE"
      ? "DE"
      : "UK";
    const newsSummary = topic.newsItems
      .slice(0, 2)
      .map((n) => n.zhTitle || n.title)
      .join("；");
    return {
      signalId: overrideKw
        ? `${topic.id}::${overrideKw.site}:${overrideKw.keyword}`
        : topic.id,
      signalKind: "TREND_72H",
      site,
      title: overrideKw ? overrideKw.keyword : topic.primaryTerm,
      zhTitle: overrideKw
        ? `${topic.primaryZhTerm || topic.primaryTerm} · 聚焦词「${overrideKw.keyword}」`
        : topic.primaryZhTerm || topic.primaryTerm,
      summary: [topic.policyReason, newsSummary].filter(Boolean).join(" | "),
      tags: topic.mergedTerms.slice(0, 4).map((m) => m.term),
      ukHint:
        overrideKw?.site === "UK"
          ? overrideKw.keyword
          : topic.ukTerm || topic.primaryTerm,
      deHint:
        overrideKw?.site === "DE"
          ? overrideKw.keyword
          : topic.deTerm || topic.primaryTerm,
      hotKeywords: buildTopicKeywords(topic),
    };
  };

  return (
    <section className="rounded-2xl border border-[#E5E7EB] bg-white p-4 sm:p-5 space-y-3.5">
      {/* Header Row: Title + 12h Auto-Fetch Status + Manual Refresh */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between border-b border-[#E5E7EB] pb-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight text-[#111827]">
              谷歌过去 3 天（72h）英德热搜风向标
            </h2>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${
                feed.dataFreshness === "live"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : feed.dataFreshness === "cache"
                  ? "border-[#E5E7EB] bg-[#F9FAFB] text-[#374151]"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              {feed.dataFreshness === "live"
                ? `🟢 实时抓取完成 · ${feed.lastFetchedAt}`
                : feed.dataFreshness === "cache"
                ? `📦 本地缓存 · 抓于 ${feed.lastFetchedAt}`
                : "暂无实时数据"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6B7280] tabular-nums">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-[#9CA3AF]" />
              每 12 小时自动抓取一次（首次进页自动拉取）·{" "}
              <strong className="font-medium text-[#374151]">
                {formatCountdown(feed.msUntilNextAutoFetch)}
              </strong>
            </span>
            <span className="text-[#D1D5DB]">|</span>
            <span className="inline-flex items-center gap-1">
              <Layers className="h-3.5 w-3.5 text-[#9CA3AF]" />
              已过滤 {feed.counts.filteredNonProductCount || 0} 条纯文体/社会纯新闻并聚类：
              {feed.counts.rawMergedCount} 条 →{" "}
              <strong className="font-medium text-[#111827]">
                {feed.counts.totalTopics} 个可衍生主题
              </strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowTierRules((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#4B5563] hover:bg-[#F9FAFB] hover:text-[#111827] transition cursor-pointer"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            <span>热度分级规则</span>
          </button>

          <button
            type="button"
            onClick={() => void handleManualRefresh()}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#374151] transition disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
            />
            <span>{refreshing ? "正在抓取最新热搜..." : "立即刷新 72h 热搜"}</span>
          </button>
        </div>
      </div>

      {/* Collapsible Tier Grading Legend */}
      {showTierRules && (
        <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#111827]">
            <span>英德搜索量与时间增速 4 级判定规则 + 专项高亮标识</span>
            <span className="text-[11px] font-normal text-[#6B7280]">
              按英国 (~6,800万) 与德国 (~8,400万) 实时流量分布制定，满足任一量级或增速条件即晋级
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {(["L1", "L2", "L3", "L4"] as TrendHeatTier[]).map((tKey) => {
              const m = HEAT_TIER_META[tKey];
              return (
                <div
                  key={tKey}
                  className={`rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs ${m.leftBarClassName}`}
                >
                  <span
                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${m.pillClassName}`}
                  >
                    {m.label}
                  </span>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-[#4B5563]">
                    {m.ruleDesc}
                  </p>
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-[#6B7280]">
            专项标识：<strong className="text-indigo-700">🏛️ 新闻政策</strong>（能源/油气电价、税改补贴、环保合规、罢工、极端天气预警，排序自动提权置顶） ·{" "}
            <strong className="text-[#111827]">🇬🇧🇩🇪 英德共振</strong>（72h 内同一热点同时在英国和德国上榜） ·{" "}
            <strong className="text-[#111827]">时间增速</strong>（对比 12h/24h/48h 前快照计算真实增幅，新词按 RSS 发布时间标明突发小时数）。
          </p>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-xs text-[#374151]">
          {notice}
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <button
            type="button"
            onClick={() => setFocusFilter("ALL")}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
              focusFilter === "ALL"
                ? "border-[#111827] bg-[#111827] text-white"
                : "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F3F4F6]"
            }`}
          >
            全部主题 ({feed.counts.totalTopics})
          </button>

          <button
            type="button"
            onClick={() =>
              setFocusFilter((prev) => (prev === "POLICY" ? "ALL" : "POLICY"))
            }
            className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
              focusFilter === "POLICY"
                ? "border-indigo-700 bg-indigo-700 text-white"
                : "border-indigo-200 bg-indigo-50/80 text-indigo-800 hover:bg-indigo-100/80"
            }`}
          >
            <Landmark className="h-3.5 w-3.5" />
            <span>新闻政策 ({feed.counts.policyCount})</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setFocusFilter((prev) => (prev === "L1" ? "ALL" : "L1"))
            }
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
              focusFilter === "L1"
                ? "border-red-600 bg-red-600 text-white"
                : "border-red-200 bg-red-50/70 text-red-700 hover:bg-red-100/70"
            }`}
          >
            🔥 现象爆点 ({feed.counts.l1Count})
          </button>

          <button
            type="button"
            onClick={() =>
              setFocusFilter((prev) => (prev === "L2" ? "ALL" : "L2"))
            }
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
              focusFilter === "L2"
                ? "border-amber-600 bg-amber-600 text-white"
                : "border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100/70"
            }`}
          >
            ⚡ 极速飙升 ({feed.counts.l2Count})
          </button>

          <button
            type="button"
            onClick={() =>
              setFocusFilter((prev) => (prev === "L3" ? "ALL" : "L3"))
            }
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
              focusFilter === "L3"
                ? "border-[#0071E3] bg-[#0071E3] text-white"
                : "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3] hover:bg-[#E0F2FE]"
            }`}
          >
            📈 明显升温 ({feed.counts.l3Count})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Site Segmented Control */}
          <div className="inline-flex rounded-xl border border-[#E5E7EB] bg-[#F3F4F6] p-0.5 text-xs tabular-nums">
            {(
              [
                { key: "ALL", label: "英德全览" },
                { key: "UK", label: `🇬🇧 UK (${feed.counts.ukCount})` },
                { key: "DE", label: `🇩🇪 DE (${feed.counts.deCount})` },
                {
                  key: "RESONANCE",
                  label: `共振 (${feed.counts.resonanceCount})`,
                },
              ] as Array<{ key: SiteFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSiteFilter(opt.key)}
                className={`rounded-[9px] px-2.5 py-1 font-medium transition cursor-pointer ${
                  siteFilter === opt.key
                    ? "bg-white text-[#111827] border border-[#E5E7EB]"
                    : "border border-transparent text-[#6B7280] hover:text-[#111827]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-52">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="过滤热词或政策关键词..."
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] py-1.5 pl-8 pr-3 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Clustered 72h Trends Grid */}
      {primaryVisibleTopics.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-6 py-12 text-center space-y-3">
          <Flame className="mx-auto h-7 w-7 text-[#9CA3AF]" />
          <p className="text-sm font-medium text-[#111827]">
            {feed.topics.length === 0
              ? "暂未拉取到谷歌近 3 天英德热搜数据"
              : "当前筛选条件下暂无匹配热搜主题"}
          </p>
          <p className="text-xs text-[#6B7280]">
            {feed.topics.length === 0
              ? "请确认本机网络代理已连通（可在右上角「API 设置」测试代理），然后点击上方「立即刷新 72h 热搜」。"
              : "可点击「全部主题」或清空筛选关键词查看全部聚合结果。"}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:max-h-[calc(100vh-310px)] lg:min-h-[420px] lg:overflow-y-auto pr-1">
          {primaryVisibleTopics.map((topic) => {
            const tierMeta = HEAT_TIER_META[topic.tier];
            const isMergedExpanded = Boolean(expandedClusters[topic.id]);
            const topNews = topic.newsItems[0];
            const isSelected = activeSignalId === topic.id;

            return (
              <article
                key={topic.id}
                className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 transition ${
                  isSelected
                    ? "border-[#0071E3] bg-[#F0F7FF]/40 ring-1 ring-[#0071E3]/20"
                    : "border-[#E5E7EB] bg-[#F9FAFB]/60 hover:border-[#D1D5DB]"
                } ${tierMeta.leftBarClassName}`}
              >
                <div className="space-y-3">
                  {/* Top Badges Row: Tier + Policy Highlight + Resonance + Volume/Time-Bound Velocity */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${tierMeta.pillClassName}`}
                      >
                        {tierMeta.label}
                      </span>

                      {topic.isPolicyNews && (
                        <span
                          title={topic.policyReason}
                          className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800"
                        >
                          <Landmark className="h-3 w-3" />
                          <span>新闻政策 · {topic.policyCategory}</span>
                        </span>
                      )}

                      {topic.isUkDeResonance ? (
                        <span className="inline-flex items-center rounded-full bg-[#111827] px-2.5 py-0.5 text-[11px] font-medium text-white">
                          🇬🇧🇩🇪 英德共振
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[11px] font-medium text-[#374151]">
                          {topic.sites[0] === "DE" ? "🇩🇪 德国 DE" : "🇬🇧 英国 UK"}
                        </span>
                      )}
                    </div>

                    {/* Volume & Explicit Time-Horizon Growth */}
                    <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                      <span className="rounded-lg border border-[#E5E7EB] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#111827]">
                        {topic.combinedTrafficLabel}
                      </span>
                      <span className="rounded-lg border border-emerald-200/80 bg-emerald-50/90 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        {topic.growthBadge}
                      </span>
                    </div>
                  </div>

                  {/* Primary Bilingual Keyword + Merged Sub-Terms Pill */}
                  <div>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-[15px] font-semibold text-[#111827] leading-snug">
                        {topic.primaryZhTerm}
                      </h3>
                      <span className="text-[11px] text-[#9CA3AF] tabular-nums">
                        榜单时间 {topic.latestPubDateLabel}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs text-[#4B5563]">
                        {topic.primaryTerm}
                      </span>

                      {topic.mergedCount > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedClusters((prev) => ({
                              ...prev,
                              [topic.id]: !prev[topic.id],
                            }))
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
                        >
                          <span>已合并 {topic.mergedCount} 个相似词</span>
                          {isMergedExpanded ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                      )}
                    </div>

                    {isMergedExpanded && topic.mergedCount > 1 && (
                      <div className="mt-2 rounded-xl border border-[#E5E7EB] bg-white p-2.5 space-y-1">
                        <div className="text-[10.5px] font-medium text-[#6B7280]">
                          已自动过滤去重并归并的关联搜索词条：
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {topic.mergedTerms.map((sub, i) => (
                            <span
                              key={`${sub.site}-${sub.term}-${i}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 text-[11px] text-[#374151] tabular-nums"
                            >
                              <span>{sub.site === "DE" ? "🇩🇪" : "🇬🇧"}</span>
                              <span className="font-medium">{sub.term}</span>
                              {sub.zhTerm && sub.zhTerm !== sub.term && (
                                <span className="text-[#6B7280]">
                                  ({sub.zhTerm})
                                </span>
                              )}
                              <span className="text-[#9CA3AF]">
                                {sub.approxTraffic}
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Policy Impact Note + Linked News Headline */}
                  {topic.isPolicyNews && (
                    <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 px-3 py-2 text-[11.5px] text-indigo-900 leading-relaxed">
                      <strong>政策消费关联：</strong>
                      {topic.policyReason}
                    </div>
                  )}

                  {topNews && (
                    <div className="rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs space-y-0.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium text-[#111827] leading-snug">
                          {topNews.zhTitle || topNews.title}
                        </span>
                        {topNews.url && (
                          <a
                            href={topNews.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex shrink-0 items-center gap-0.5 text-[11px] text-[#0071E3] hover:underline"
                          >
                            <span>原文</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                      {topNews.zhTitle && topNews.zhTitle !== topNews.title && (
                        <p className="text-[11px] text-[#6B7280] line-clamp-1">
                          {topNews.title}
                          {topNews.source ? ` · ${topNews.source}` : ""}
                        </p>
                      )}
                    </div>
                  )}
                  <HotKeywordsMatrix
                    keywords={buildTopicKeywords(topic)}
                    onSelectKeyword={(keyword, site) =>
                      onAssociateSignal(
                        toAssociatePayload(topic, { keyword, site })
                      )
                    }
                  />
                </div>

                {/* Mark Controls + Card Footer Actions */}
                <div className="space-y-2 border-t border-[#E5E7EB]/80 pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <SignalMarkActions
                      signalId={topic.id}
                      signalTitle={topic.primaryZhTerm || topic.primaryTerm}
                      signalKind="TREND_72H"
                      mark={signalMarks[topic.id]}
                      onToggle={onToggleMark}
                      compact
                    />
                    <a
                      href={`https://trends.google.com/trends/explore?geo=${
                        topic.sites[0] === "DE" ? "DE" : "GB"
                      }&q=${encodeURIComponent(topic.primaryTerm)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[#6B7280] hover:text-[#111827] transition"
                    >
                      <span>Trends</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>

                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => onAssociateSignal(toAssociatePayload(topic))}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-[#374151] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
                    >
                      <Lightbulb className="h-3 w-3 text-[#0071E3]" />
                      <span>免费联想</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onAssociateSignal(toAssociatePayload(topic), {
                          autoAi: true,
                        })
                      }
                      className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11.5px] font-medium transition cursor-pointer ${
                        activeSignalId === topic.id
                          ? "bg-[#0071E3] text-white"
                          : "bg-[#111827] text-white hover:bg-[#374151]"
                      }`}
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>AI 深度联想与站内交叉验证</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {collapsedL4Count > 0 && (
        <div className="pt-1 text-center">
          <button
            type="button"
            onClick={() => setShowAllLowTier(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-2 text-xs font-medium text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
          >
            <ChevronDown className="h-3.5 w-3.5" />
            <span>展开其余 {collapsedL4Count} 条「● 初期观察」词条</span>
          </button>
        </div>
      )}
    </section>
  );
}
