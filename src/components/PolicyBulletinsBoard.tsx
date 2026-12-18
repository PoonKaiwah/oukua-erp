"use client";

import { useMemo, useState } from "react";
import {
  Landmark,
  RefreshCw,
  ExternalLink,
  Lightbulb,
  Sparkles,
  Clock,
  ChevronDown,
  Search,
} from "lucide-react";
import {
  POLICY_CATEGORY_META,
  POLICY_IMPACT_LEVEL_META,
  type PolicyBulletinCard,
  type PolicyBulletinsResponse,
  type PolicyImpactCategory,
} from "@/lib/policy-bulletins";
import type { AssociateSignalInput } from "@/lib/product-associator";
import type { SignalMarksMap, SignalMarkStatus } from "@/lib/signal-marks";
import { SignalMarkActions } from "./SignalMarkActions";
import { HotKeywordsMatrix } from "./HotKeywordsMatrix";

interface Props {
  initialBulletins: PolicyBulletinsResponse;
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

type SiteFilter = "ALL" | "UK" | "DE";
type CategoryFilter = "ALL" | "CONSULTATION" | PolicyImpactCategory;

function formatCountdown(ms: number): string {
  if (ms <= 0) return "即将自动更新";
  const mins = Math.max(1, Math.ceil(ms / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h <= 0) return `${m} 分钟后自动更新`;
  if (m === 0) return `${h} 小时后自动更新`;
  return `${h} 小时 ${m} 分后自动更新`;
}

export function PolicyBulletinsBoard({
  initialBulletins,
  activeSignalId,
  signalMarks,
  markFilter,
  hideSkipped,
  onAssociateSignal,
  onToggleMark,
}: Props) {
  const [data, setData] = useState<PolicyBulletinsResponse>(initialBulletins);
  const [refreshing, setRefreshing] = useState(false);
  const [siteFilter, setSiteFilter] = useState<SiteFilter>("ALL");
  const [catFilter, setCatFilter] = useState<CategoryFilter>("ALL");
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleManualRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setNotice(null);
    try {
      const res = await fetch("/api/trends/policy-bulletins?refresh=1", {
        cache: "no-store",
      });
      const json = (await res.json()) as PolicyBulletinsResponse & {
        error?: string;
      };
      if (!res.ok) {
        setNotice(json.error || "刷新英德官方政策公报失败，请检查代理或稍后重试。");
        return;
      }
      setData(json);
      if (json.aiSummarized) {
        window.dispatchEvent(new Event("erp-ai-usage-updated"));
      }
      setNotice(
        `已绕过旧缓存并同步最新英德官方公报：共 ${json.counts.total} 条有效政策/召回信号（UK ${json.counts.ukCount} · DE ${json.counts.deCount}），已重新解码实体并生成完整原文总结与双语需求传导。`
      );
    } catch {
      setNotice("网络异常，未能连接英德官方公报接口。");
    } finally {
      setRefreshing(false);
    }
  };

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.items.filter((item) => {
      const mark = signalMarks[item.id];
      if (hideSkipped && mark?.status === "SKIPPED") return false;
      if (markFilter === "DIRECTION" && mark?.status !== "DIRECTION") return false;
      if (markFilter === "PICKED" && mark?.status !== "PICKED") return false;
      if (markFilter === "UNMARKED" && mark?.status) return false;

      if (siteFilter !== "ALL" && item.site !== siteFilter) return false;
      if (catFilter === "CONSULTATION") {
        if (!item.isConsultation) return false;
      } else if (catFilter !== "ALL" && item.category !== catFilter) {
        return false;
      }
      if (q) {
        const hay = [
          item.title,
          item.zhTitle,
          item.titleEn || "",
          item.summary,
          item.zhSummary,
          item.fullSummaryZh || "",
          item.demandLogic,
          item.sourcingKeywordCn,
          ...item.suggestedGoods,
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    data.items,
    signalMarks,
    markFilter,
    hideSkipped,
    siteFilter,
    catFilter,
    query,
  ]);

  const visibleItems = showAll ? filteredItems : filteredItems.slice(0, 10);
  const remainingCount = Math.max(0, filteredItems.length - visibleItems.length);

  const toAssociatePayload = (
    item: PolicyBulletinCard,
    overrideKw?: { keyword: string; site: "UK" | "DE" }
  ): AssociateSignalInput => ({
    signalId: overrideKw
      ? `${item.id}::${overrideKw.site}:${overrideKw.keyword}`
      : item.id,
    signalKind: "POLICY_RECALL",
    site: overrideKw ? overrideKw.site : item.site,
    title: overrideKw ? overrideKw.keyword : item.title,
    zhTitle: overrideKw
      ? `${item.zhTitle || item.title} · 聚焦词「${overrideKw.keyword}」`
      : item.zhTitle || item.title,
    summary: `${item.demandLogic} | 关联方向：${item.suggestedGoods.join("、")}`,
    tags: item.suggestedGoods,
    ukHint:
      overrideKw?.site === "UK"
        ? overrideKw.keyword
        : item.hotKeywords?.ukKeywords?.[0] || item.ukKeywordHint,
    deHint:
      overrideKw?.site === "DE"
        ? overrideKw.keyword
        : item.hotKeywords?.deKeywords?.[0] || item.deKeywordHint,
    hotKeywords: item.hotKeywords,
  });

  return (
    <section className="rounded-2xl border border-[#E5E7EB] bg-white p-4 sm:p-5 space-y-3.5">
      {/* Header */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between border-b border-[#E5E7EB] pb-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight text-[#111827]">
              英德官方政策、召回与超前征求意见公报
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-800">
              <Landmark className="h-3 w-3" />
              <span>低搜索 · 强需求预警</span>
            </span>
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${
                data.dataFreshness === "live"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : data.dataFreshness === "cache"
                  ? "border-[#E5E7EB] bg-[#F9FAFB] text-[#374151]"
                  : "border-amber-200 bg-amber-50 text-amber-800"
              }`}
            >
              {data.dataFreshness === "live"
                ? `🟢 实时抓取 · ${data.lastFetchedAt}`
                : data.dataFreshness === "cache"
                ? `📦 本地缓存 · ${data.lastFetchedAt}`
                : "暂无数据"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6B7280] tabular-nums">
            <span>
              直连 GOV.UK（OPSS 产品召回 / 能源净零 / 环境署）与德国 Tagesschau 消费法规频道，专捕不上谷歌热搜但强制改变家庭需求的新规
            </span>
            <span className="text-[#D1D5DB]">|</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 text-[#9CA3AF]" />
              每 12 小时自动更新 ·{" "}
              <strong className="font-medium text-[#374151]">
                {formatCountdown(data.msUntilNextAutoFetch)}
              </strong>
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleManualRefresh()}
          disabled={refreshing}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#111827] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#374151] transition disabled:opacity-60 cursor-pointer self-start lg:self-auto"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
          />
          <span>{refreshing ? "正在同步官方公报..." : "立即刷新政策公报"}</span>
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-xs text-[#374151]">
          {notice}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <button
            type="button"
            onClick={() => setCatFilter("ALL")}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
              catFilter === "ALL"
                ? "border-[#111827] bg-[#111827] text-white"
                : "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F3F4F6]"
            }`}
          >
            全部 ({data.counts.total})
          </button>

          <button
            type="button"
            onClick={() =>
              setCatFilter((prev) =>
                prev === "CONSULTATION" ? "ALL" : "CONSULTATION"
              )
            }
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
              catFilter === "CONSULTATION"
                ? "border-[#111827] bg-[#111827] text-white"
                : "border-purple-200 bg-purple-50 text-purple-800 hover:opacity-90"
            }`}
          >
            📋 征求意见·超前 ({data.counts.consultationCount || 0})
          </button>

          {(
            [
              { key: "RECALL_VACUUM", count: data.counts.recallCount },
              { key: "AUTHORITATIVE_TEST", count: data.counts.testCount || 0 },
              { key: "ENERGY_HEATING", count: data.counts.energyCount },
              { key: "ECO_RECYCLING", count: data.counts.ecoCount },
              { key: "HOME_SAFETY", count: data.counts.homeCount },
              { key: "TAX_SUBSIDY", count: data.counts.taxCount },
            ] as Array<{ key: PolicyImpactCategory; count: number }>
          ).map(({ key, count }) => {
            const meta = POLICY_CATEGORY_META[key];
            const active = catFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setCatFilter((prev) => (prev === key ? "ALL" : key))}
                className={`rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  active
                    ? "border-[#111827] bg-[#111827] text-white"
                    : `${meta.pillClassName} hover:opacity-90`
                }`}
              >
                {meta.shortLabel} ({count})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[#E5E7EB] bg-[#F3F4F6] p-0.5 text-xs tabular-nums">
            {(
              [
                { key: "ALL", label: "英德全览" },
                { key: "UK", label: `🇬🇧 UK (${data.counts.ukCount})` },
                { key: "DE", label: `🇩🇪 DE (${data.counts.deCount})` },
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
              placeholder="搜索召回品类或政策关键词..."
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] py-1.5 pl-8 pr-3 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Policy & Recall Cards */}
      {visibleItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-6 py-10 text-center text-xs text-[#6B7280]">
          当前筛选条件下暂无匹配的英德官方政策或产品召回公报（可切换「全部」或点击右上角「立即刷新政策公报」）。
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 items-stretch lg:max-h-[calc(100vh-310px)] lg:min-h-[420px] lg:overflow-y-auto pr-1">
          {visibleItems.map((item) => {
            const catMeta = POLICY_CATEGORY_META[item.category];
            const lvlMeta = POLICY_IMPACT_LEVEL_META[item.impactLevel];
            const isSelected = activeSignalId === item.id;
            const summaryText =
              item.fullSummaryZh || item.zhSummary || item.summary;
            return (
              <article
                key={item.id}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-3 h-auto transition ${
                  isSelected
                    ? "border-[#0071E3] bg-[#F0F7FF]/40 ring-1 ring-[#0071E3]/20"
                    : "border-[#E5E7EB] bg-[#F9FAFB]/60 hover:border-[#D1D5DB]"
                } ${lvlMeta.leftBarClassName}`}
              >
                <div className="space-y-3">
                  {/* Top Row: Category + Impact + Site + Date */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${catMeta.pillClassName}`}
                      >
                        {catMeta.shortLabel}
                      </span>
                      {item.isConsultation && (
                        <span className="inline-flex items-center rounded-full border border-purple-200 bg-purple-50 px-2 py-0.5 text-[10.5px] font-medium text-purple-800">
                          📋 超前 3-12 月
                        </span>
                      )}
                      <span className="inline-flex items-center rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#374151]">
                        {lvlMeta.badge}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 text-[11px] text-[#6B7280] tabular-nums">
                      <span className="rounded-md border border-[#E5E7EB] bg-white px-1.5 py-0.5 font-medium text-[#111827]">
                        {item.site === "DE" ? "🇩🇪 DE" : "🇬🇧 UK"}
                      </span>
                      <span>{item.publishedAtLabel.slice(0, 10)}</span>
                    </div>
                  </div>

                  {/* Bilingual Title + Source + Original Link */}
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-[14.5px] font-semibold text-[#111827] leading-snug break-words">
                        {item.zhTitle || item.title}
                      </h3>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[#0071E3] hover:underline mt-0.5"
                      >
                        <span>公报原文</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    {item.zhTitle && item.zhTitle !== item.title && (
                      <p className="text-[11.5px] text-[#4B5563] leading-snug break-words">
                        {item.title}
                      </p>
                    )}
                    <p className="text-[11px] text-[#9CA3AF]">
                      来源：{item.sourceName}
                    </p>
                  </div>

                  {/* Full Original Chinese Summary (natural auto height, zero clipping) */}
                  {summaryText && (
                    <div className="rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 h-auto">
                      <p className="text-xs text-[#374151] leading-relaxed break-words whitespace-pre-line">
                        <strong className="font-semibold text-[#111827]">
                          原文总结：
                        </strong>
                        {summaryText}
                      </p>
                    </div>
                  )}

                  {/* Demand Logic (full bilingual parenthetical, zero truncation) */}
                  <div className="rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5 h-auto">
                    <p className="text-[11.5px] text-[#374151] leading-relaxed break-words">
                      <strong className="font-semibold text-[#111827]">
                        需求传导：
                      </strong>
                      {item.demandLogic}
                    </p>
                  </div>

                  <HotKeywordsMatrix
                    keywords={item.hotKeywords}
                    onSelectKeyword={(keyword, site) =>
                      onAssociateSignal(
                        toAssociatePayload(item, { keyword, site })
                      )
                    }
                  />
                </div>

                {/* Mark Controls + Footer Actions */}
                <div className="space-y-2 border-t border-[#E5E7EB]/80 pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <SignalMarkActions
                      signalId={item.id}
                      signalTitle={item.zhTitle || item.title}
                      signalKind="POLICY_RECALL"
                      mark={signalMarks[item.id]}
                      onToggle={onToggleMark}
                      compact
                    />
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[#6B7280] hover:text-[#111827] transition"
                    >
                      <span>原文</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>

                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => onAssociateSignal(toAssociatePayload(item))}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11.5px] font-medium text-[#374151] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
                    >
                      <Lightbulb className="h-3 w-3 text-[#0071E3]" />
                      <span>免费联想</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        onAssociateSignal(toAssociatePayload(item), {
                          autoAi: true,
                        })
                      }
                      className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11.5px] font-medium transition cursor-pointer ${
                        activeSignalId === item.id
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

      {remainingCount > 0 && (
        <div className="pt-1 text-center">
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-2 text-xs font-medium text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
          >
            <ChevronDown className="h-3.5 w-3.5" />
            <span>展开其余 {remainingCount} 条英德政策与召回公报</span>
          </button>
        </div>
      )}
    </section>
  );
}
