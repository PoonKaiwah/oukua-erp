"use client";

import { useMemo, useState } from "react";
import {
  Compass,
  RefreshCw,
  Search,
  ExternalLink,
  Lightbulb,
  Clock,
  Sparkles,
  SlidersHorizontal,
  Loader2,
  X,
  Link2,
  Hash,
} from "lucide-react";
import {
  BLUE_OCEAN_CHANNEL_META,
  NICHE_FOCUS_META,
  type BlueOceanChannel,
  type BlueOceanSignalItem,
  type BlueOceanSignalsResponse,
  type NicheFocusCategory,
} from "@/lib/blue-ocean-signals";
import type { AssociateSignalInput } from "@/lib/product-associator";
import type { SignalMarksMap, SignalMarkStatus } from "@/lib/signal-marks";
import { SignalMarkActions } from "./SignalMarkActions";
import { HotKeywordsMatrix } from "./HotKeywordsMatrix";

interface Props {
  initialData: BlueOceanSignalsResponse;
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

type ChannelFilter = "ALL" | BlueOceanChannel;
type SiteFilter = "ALL" | "UK" | "DE";

function formatCountdown(ms: number): string {
  if (ms <= 0) return "即将自动更新";
  const mins = Math.max(1, Math.ceil(ms / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h <= 0) return `${m} 分钟后更新`;
  if (m === 0) return `${h} 小时后更新`;
  return `${h} 小时 ${m} 分后更新`;
}

export function BlueOceanRadarBoard({
  initialData,
  activeSignalId,
  signalMarks,
  markFilter,
  hideSkipped,
  onAssociateSignal,
  onToggleMark,
}: Props) {
  const [data, setData] = useState<BlueOceanSignalsResponse>(initialData);
  const [refreshing, setRefreshing] = useState(false);
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>("ALL");
  const [selectedNiches, setSelectedNiches] = useState<NicheFocusCategory[]>([]);
  const [siteFilter, setSiteFilter] = useState<SiteFilter>("ALL");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  // Manual TikTok Parse state (strictly user-triggered POST; never auto-fetched)
  const [tiktokBarOpen, setTiktokBarOpen] = useState(false);
  const [tiktokMode, setTiktokMode] = useState<"url" | "hashtag">("url");
  const [tiktokInput, setTiktokInput] = useState("");
  const [tiktokSite, setTiktokSite] = useState<"UK" | "DE">("UK");
  const [tiktokLoading, setTiktokLoading] = useState(false);
  const [tiktokError, setTiktokError] = useState<string | null>(null);
  const [tiktokLaunchCmd, setTiktokLaunchCmd] = useState<string | null>(null);
  const [manualTikTokItems, setManualTikTokItems] = useState<
    BlueOceanSignalItem[]
  >([]);

  const toggleNiche = (niche: NicheFocusCategory) => {
    setSelectedNiches((prev) =>
      prev.includes(niche) ? prev.filter((x) => x !== niche) : [...prev, niche]
    );
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setNotice(null);
    try {
      const res = await fetch("/api/trends/blue-ocean?refresh=1", {
        cache: "no-store",
      });
      const json = (await res.json()) as BlueOceanSignalsResponse & {
        error?: string;
      };
      if (!res.ok) {
        setNotice(json.error || "刷新蓝海信号失败，请稍后重试。");
        return;
      }
      setData(json);
      setNotice(
        `已完成实时同步：共捕获 ${json.counts.total} 条全链路线索（痛点真空 ${json.counts.painGapCount} · 问答求助 ${json.counts.buyerForumCount} · 商超与比价 ${json.counts.priceDropCount} · 创客原型 ${json.counts.makerProtoCount} · 垂直痛点 ${json.counts.diyGardenCount} · YouTube 测评 ${json.counts.youtubeCount || 0} · 气象触发 ${json.counts.weatherCount}）。`
      );
    } catch {
      setNotice("网络异常，暂时无法刷新蓝海数据源。");
    } finally {
      setRefreshing(false);
    }
  };

  const handleManualTikTokParse = async () => {
    const trimmed = tiktokInput.trim();
    if (!trimmed || tiktokLoading) return;
    setTiktokLoading(true);
    setTiktokError(null);
    setTiktokLaunchCmd(null);
    setNotice(null);

    // Smart auto-detection: if user pastes a full URL while in hashtag tab, handle as URL
    const isUrlInput = /^https?:\/\//i.test(trimmed) || trimmed.includes("tiktok.com/");
    const payload = isUrlInput || tiktokMode === "url"
      ? { url: trimmed, site: tiktokSite }
      : { hashtag: trimmed.replace(/^#+/, ""), site: tiktokSite };

    try {
      const res = await fetch("/api/trends/tiktok-parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        items?: BlueOceanSignalItem[];
        notice?: string;
        error?: string;
        needsLocalService?: boolean;
        launchCommand?: string;
      };

      if (!res.ok || !json.ok || !Array.isArray(json.items) || json.items.length === 0) {
        setTiktokError(json.error || "TikTok 手动解析未返回有效内容，请检查输入或代理。");
        if (json.launchCommand) {
          setTiktokLaunchCmd(json.launchCommand);
        }
        return;
      }

      const incoming = json.items;
      setManualTikTokItems((prev) => {
        const incomingIds = new Set(incoming.map((x) => x.id));
        return [...incoming, ...prev.filter((x) => !incomingIds.has(x.id))].slice(
          0,
          20
        );
      });
      setNotice(json.notice || `已手动解析 ${incoming.length} 条 TikTok 线索并置顶展示。`);
      setTiktokInput("");
    } catch {
      setTiktokError("请求 /api/trends/tiktok-parse 失败，请确认本地服务正常运行。");
    } finally {
      setTiktokLoading(false);
    }
  };

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchesItem = (item: BlueOceanSignalItem) => {
      const mark = signalMarks[item.id];
      if (hideSkipped && mark?.status === "SKIPPED") return false;
      if (markFilter === "DIRECTION" && mark?.status !== "DIRECTION") return false;
      if (markFilter === "PICKED" && mark?.status !== "PICKED") return false;
      if (markFilter === "UNMARKED" && mark?.status) return false;

      if (channelFilter !== "ALL" && item.channel !== channelFilter) return false;
      if (
        item.channel !== "TIKTOK_MANUAL" &&
        selectedNiches.length > 0 &&
        !selectedNiches.includes(item.nicheCategory)
      ) {
        return false;
      }
      if (
        siteFilter !== "ALL" &&
        item.site !== siteFilter &&
        item.site !== "BOTH"
      ) {
        return false;
      }
      if (q) {
        const hay = [
          item.title,
          item.zhTitle,
          item.summary,
          item.domainCategory,
          ...item.tags,
          ...(item.hotKeywords?.ukKeywords || []),
          ...(item.hotKeywords?.deKeywords || []),
          ...(item.hotKeywords?.sourcingKeywordsCn || []),
          item.merchantName || "",
          item.authorName || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    };

    // Pin manually parsed TikTok cards at the very top
    const pinnedTikTok = manualTikTokItems.filter(matchesItem);
    const regular = data.items
      .filter(matchesItem)
      .sort((a, b) => b.blueOceanScore - a.blueOceanScore);

    return [...pinnedTikTok, ...regular];
  }, [
    manualTikTokItems,
    data.items,
    signalMarks,
    markFilter,
    hideSkipped,
    channelFilter,
    selectedNiches,
    siteFilter,
    query,
  ]);

  const toAssociatePayload = (
    item: BlueOceanSignalItem,
    overrideKw?: { keyword: string; site: "UK" | "DE" }
  ): AssociateSignalInput => ({
    signalId: overrideKw
      ? `${item.id}::${overrideKw.site}:${overrideKw.keyword}`
      : item.id,
    signalKind: "BLUE_OCEAN",
    channel: item.channel,
    site: overrideKw ? overrideKw.site : item.site,
    title: overrideKw ? overrideKw.keyword : item.title,
    zhTitle: overrideKw
      ? `${item.zhTitle || item.title} · 聚焦词「${overrideKw.keyword}」`
      : item.zhTitle || item.title,
    summary: item.summary,
    tags: item.tags,
    ukHint:
      overrideKw?.site === "UK"
        ? overrideKw.keyword
        : item.hotKeywords?.ukKeywords?.[0] || item.ukProbeTerm,
    deHint:
      overrideKw?.site === "DE"
        ? overrideKw.keyword
        : item.hotKeywords?.deKeywords?.[0] || item.deProbeTerm,
    hotKeywords: item.hotKeywords,
  });

  return (
    <section className="rounded-2xl border border-[#E5E7EB] bg-white p-4 sm:p-5 space-y-3">
      {/* Compact Header */}
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between border-b border-[#E5E7EB] pb-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight text-[#111827]">
              英德买家全链路蓝海信号雷达
            </h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 text-[10.5px] font-medium text-[#374151] tabular-nums">
              {data.dataFreshness === "live"
                ? `🟢 实时抓取 · ${data.lastFetchedAt}`
                : data.dataFreshness === "cache"
                ? `📦 本地缓存 · ${data.lastFetchedAt}`
                : "待同步"}
            </span>
          </div>
          <p className="text-[11.5px] text-[#6B7280] flex flex-wrap items-center gap-2 tabular-nums">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3 text-[#9CA3AF]" />
              12h 自动抓取（0 付费 API）· {formatCountdown(data.msUntilNextAutoFetch)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          <button
            type="button"
            onClick={() => {
              setTiktokBarOpen((v) => !v);
              setTiktokError(null);
              setTiktokLaunchCmd(null);
            }}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
              tiktokBarOpen
                ? "border-fuchsia-300 bg-fuchsia-50 text-fuchsia-800"
                : "border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F9FAFB] hover:text-[#111827]"
            }`}
          >
            <span>🎵 TikTok 手动解析（不自动爬取）</span>
          </button>

          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={refreshing}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#111827] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#374151] transition disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
            />
            <span>{refreshing ? "正在扫描全链路源..." : "立即刷新蓝海雷达"}</span>
          </button>
        </div>
      </div>

      {/* Expandable Compact Manual TikTok Parse Bar */}
      {tiktokBarOpen && (
        <div className="rounded-xl border border-fuchsia-200/80 bg-fuchsia-50/35 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-[#E5E7EB] bg-white p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setTiktokMode("url");
                    setTiktokError(null);
                    setTiktokLaunchCmd(null);
                  }}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition cursor-pointer ${
                    tiktokMode === "url"
                      ? "bg-[#111827] text-white"
                      : "text-[#6B7280] hover:text-[#111827]"
                  }`}
                >
                  <Link2 className="h-3 w-3" />
                  <span>单条视频链接（免 Key oEmbed）</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTiktokMode("hashtag");
                    setTiktokError(null);
                    setTiktokLaunchCmd(null);
                  }}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition cursor-pointer ${
                    tiktokMode === "hashtag"
                      ? "bg-[#111827] text-white"
                      : "text-[#6B7280] hover:text-[#111827]"
                  }`}
                >
                  <Hash className="h-3 w-3" />
                  <span>手动标签拉取（需本地 8003）</span>
                </button>
              </div>

              <div className="inline-flex rounded-lg border border-[#E5E7EB] bg-white p-0.5 text-[11px]">
                {(["UK", "DE"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setTiktokSite(s)}
                    className={`rounded-md px-2 py-0.5 font-medium transition cursor-pointer ${
                      tiktokSite === s
                        ? "bg-[#111827] text-white"
                        : "text-[#6B7280] hover:text-[#111827]"
                    }`}
                  >
                    {s === "UK" ? "🇬🇧 UK" : "🇩🇪 DE"}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setTiktokBarOpen(false)}
              className="rounded-lg p-1 text-[#9CA3AF] hover:bg-white hover:text-[#111827] cursor-pointer"
              title="收起"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="text"
              value={tiktokInput}
              onChange={(e) => setTiktokInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleManualTikTokParse();
                }
              }}
              placeholder={
                tiktokMode === "url"
                  ? "粘贴 TikTok 公开视频链接（如 https://www.tiktok.com/@user/video/...），自动提取文案、#标签与热词"
                  : "输入标签名（如 CleaningTok、amazonukfinds、haushaltstipps），需先启动本地 8003 服务"
              }
              className="flex-1 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleManualTikTokParse()}
              disabled={tiktokLoading || !tiktokInput.trim()}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#111827] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#374151] transition disabled:opacity-50 cursor-pointer"
            >
              {tiktokLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>{tiktokLoading ? "正在解析..." : "手动解析"}</span>
            </button>
          </div>

          {tiktokMode === "hashtag" && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#6B7280]">
              <span>常用选品标签：</span>
              {["CleaningTok", "amazonukfinds", "tiktokmademebuyit", "haushaltstipps"].map(
                (tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setTiktokInput(tag)}
                    className="rounded-md border border-[#E5E7EB] bg-white px-2 py-0.5 font-mono text-[10.5px] text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
                  >
                    #{tag}
                  </button>
                )
              )}
            </div>
          )}

          {tiktokError && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-2 text-[11.5px] text-amber-900 space-y-1">
              <p>{tiktokError}</p>
              {tiktokLaunchCmd && (
                <div className="rounded bg-white/80 px-2 py-1 font-mono text-[10.5px] text-[#374151] border border-amber-200/70 select-all">
                  {tiktokLaunchCmd}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-xs text-[#374151]">
          {notice}
        </div>
      )}

      {/* Channel Sub-Tabs (All 6 Channels) + Site + Search */}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <button
            type="button"
            onClick={() => setChannelFilter("ALL")}
            className={`rounded-full border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
              channelFilter === "ALL"
                ? "border-[#111827] bg-[#111827] text-white"
                : "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F3F4F6]"
            }`}
          >
            全部 ({data.counts.total + manualTikTokItems.length})
          </button>

          {manualTikTokItems.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setChannelFilter((prev) =>
                  prev === "TIKTOK_MANUAL" ? "ALL" : "TIKTOK_MANUAL"
                )
              }
              title={BLUE_OCEAN_CHANNEL_META.TIKTOK_MANUAL.desc}
              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                channelFilter === "TIKTOK_MANUAL"
                  ? "border-[#111827] bg-[#111827] text-white"
                  : `${BLUE_OCEAN_CHANNEL_META.TIKTOK_MANUAL.pillClassName} hover:opacity-90`
              }`}
            >
              {BLUE_OCEAN_CHANNEL_META.TIKTOK_MANUAL.shortLabel} ({manualTikTokItems.length})
            </button>
          )}

          {(
            [
              { key: "PAIN_GAP", count: data.counts.painGapCount },
              { key: "BUYER_FORUM_QA", count: data.counts.buyerForumCount || 0 },
              { key: "PRICE_DROP_SURGE", count: data.counts.priceDropCount || 0 },
              { key: "MAKER_PROTOTYPE", count: data.counts.makerProtoCount || 0 },
              { key: "DIY_GARDEN", count: data.counts.diyGardenCount },
              { key: "YOUTUBE_REVIEWS", count: data.counts.youtubeCount || 0 },
              { key: "WEATHER_TRIGGER", count: data.counts.weatherCount },
            ] as Array<{ key: BlueOceanChannel; count: number }>
          ).map(({ key, count }) => {
            const meta = BLUE_OCEAN_CHANNEL_META[key];
            const active = channelFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() =>
                  setChannelFilter((prev) => (prev === key ? "ALL" : key))
                }
                title={meta.desc}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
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
                { key: "ALL", label: "全部" },
                { key: "UK", label: `🇬🇧 UK (${data.counts.ukCount})` },
                { key: "DE", label: `🇩🇪 DE (${data.counts.deCount})` },
              ] as Array<{ key: SiteFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSiteFilter(opt.key)}
                className={`rounded-[8px] px-2.5 py-1 font-medium transition cursor-pointer ${
                  siteFilter === opt.key
                    ? "bg-white text-[#111827] border border-[#E5E7EB]"
                    : "border border-transparent text-[#6B7280] hover:text-[#111827]"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-40">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="过滤痛点/热词..."
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] py-1.5 pl-8 pr-2.5 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Category Focus Subscription Strip */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-[11px]">
        <span className="inline-flex items-center gap-1 font-medium text-[#4B5563] mr-1">
          <SlidersHorizontal className="h-3 w-3 text-[#6B7280]" />
          <span>品类焦点订阅：</span>
        </span>
        <button
          type="button"
          onClick={() => setSelectedNiches([])}
          className={`rounded-lg border px-2 py-0.5 font-medium transition cursor-pointer ${
            selectedNiches.length === 0
              ? "border-[#111827] bg-[#111827] text-white"
              : "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F3F4F6]"
          }`}
        >
          全品类展示
        </button>
        {NICHE_FOCUS_META.map((niche) => {
          const active = selectedNiches.includes(niche.key);
          return (
            <button
              key={niche.key}
              type="button"
              onClick={() => toggleNiche(niche.key)}
              className={`rounded-lg border px-2 py-0.5 font-medium transition cursor-pointer ${
                active
                  ? "border-[#0071E3] bg-[#F0F7FF] text-[#0071E3]"
                  : "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F3F4F6]"
              }`}
            >
              {niche.label}
            </button>
          );
        })}
      </div>

      {/* Bounded Scrollable Feed */}
      {filteredItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-6 py-12 text-center space-y-2">
          <Compass className="mx-auto h-6 w-6 text-[#9CA3AF]" />
          <p className="text-xs font-medium text-[#111827]">
            当前筛选条件下暂无蓝海信号
          </p>
          <p className="text-[11px] text-[#6B7280]">
            可点击「全品类展示」或「立即刷新蓝海雷达」拉取最新数据。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:max-h-[calc(100vh-340px)] lg:min-h-[400px] lg:overflow-y-auto pr-1">
          {filteredItems.map((item) => {
            const chMeta =
              BLUE_OCEAN_CHANNEL_META[item.channel] ||
              BLUE_OCEAN_CHANNEL_META.PAIN_GAP;
            const isSelected = activeSignalId === item.id;
            const mark = signalMarks[item.id];
            return (
              <article
                key={item.id}
                className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 transition ${
                  isSelected
                    ? "border-[#0071E3] bg-[#F0F7FF]/40 ring-1 ring-[#0071E3]/20"
                    : "border-[#E5E7EB] bg-[#F9FAFB]/60 hover:border-[#D1D5DB]"
                }`}
              >
                <div className="space-y-2">
                  {/* Top Row: Channel + Site + Score */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${chMeta.pillClassName}`}
                      >
                        {chMeta.shortLabel}
                      </span>
                      <span className="rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#374151]">
                        {item.site === "DE"
                          ? "🇩🇪 DE"
                          : item.site === "UK"
                          ? "🇬🇧 UK"
                          : "🇬🇧🇩🇪 双站"}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 tabular-nums">
                      <span className="inline-flex items-center gap-0.5 rounded-md bg-[#111827] px-1.5 py-0.5 text-[10.5px] font-semibold text-white">
                        <Sparkles className="h-2.5 w-2.5" />
                        {item.blueOceanScore}分
                      </span>
                    </div>
                  </div>

                  {/* Title + Original (+ optional video cover thumbnail for YouTube / TikTok) */}
                  <div className="flex items-start gap-2.5">
                    {item.thumbnailUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.thumbnailUrl}
                        alt=""
                        loading="lazy"
                        className="h-12 w-16 shrink-0 rounded-lg border border-[#E5E7EB] bg-white object-cover"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <h3 className="text-[13.5px] font-semibold text-[#111827] leading-snug">
                        {item.zhTitle || item.title}
                      </h3>
                      {item.zhTitle && item.zhTitle !== item.title && (
                        <p className="font-mono text-[11px] text-[#4B5563] line-clamp-1">
                          {item.title}
                        </p>
                      )}
                      <p className="text-[10.5px] text-[#9CA3AF]">
                        {item.sourceName}
                      </p>
                    </div>
                  </div>

                  {/* Demand vs Supply Gap Badges */}
                  <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
                    <span className="rounded-md border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#111827]">
                      {item.demandBadge}
                    </span>
                    <span className="rounded-md border border-emerald-200/80 bg-emerald-50/90 px-2 py-0.5 text-[10.5px] font-medium text-emerald-800">
                      {item.supplyGapBadge}
                    </span>
                  </div>

                  <p className="text-[11.5px] text-[#4B5563] leading-relaxed line-clamp-2">
                    {item.summary}
                  </p>

                  {/* Compact Hot Keywords Matrix */}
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
                      signalKind="BLUE_OCEAN"
                      mark={mark}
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
                        isSelected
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
    </section>
  );
}
