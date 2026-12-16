"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flame,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Wrench,
  Zap,
} from "lucide-react";
import type { RadarMarket } from "@/lib/trending-engine";
import { build1688SearchUrl } from "@/lib/sourcing";

interface DailyRssItem {
  id: string;
  site: "UK" | "DE";
  term: string;
  zhTerm: string;
  approxTraffic: string;
  newsTitle: string;
  isPhysicalProduct?: boolean;
  productAngle?: string;
}

interface AmazonSuggestItem {
  id: string;
  site: "UK" | "DE";
  bucket: string;
  keyword: string;
  zhMeaning: string;
}

interface BrandAccessoryItem {
  id: string;
  zhName: string;
  ukKeyword: string;
  deKeyword: string;
  sourcing1688Keyword: string;
  compatibleModels: string;
  whyHighRepurchase: string;
  complianceAdvantage: string;
  ukPriceHint: string;
  dePriceHint: string;
  ukSuggestedPrice: number;
  deSuggestedPrice: number;
}

interface Props {
  market: RadarMarket;
  radarMode: "forward" | "realtime";
  onQuickAdoptKeyword: (payload: {
    name: string;
    ukKeyword: string;
    deKeyword: string;
    targetSite: "UK" | "DE" | "UK_DE";
    sellingPoint?: string;
    ukSuggestedPrice?: number;
    deSuggestedPrice?: number;
  }) => Promise<void>;
  onFillSeed?: (seed: string) => void;
}

const EU_BRAND_CHIPS = [
  { label: "Kärcher 清洗机配件", query: "Kärcher 清洗机配件" },
  { label: "Bosch 博世工具耗材", query: "Bosch 博世工具耗材" },
  { label: "Dyson 替换刷头/支架", query: "Dyson 替换刷头/支架" },
  { label: "UK 暖气片/老式窗户五金", query: "UK 暖气片/老式窗户五金" },
  { label: "DE 德式内开内倒窗配件", query: "DE 德式内开内倒窗配件" },
];

export function RadarKeywordTools({
  market,
  radarMode,
  onQuickAdoptKeyword,
  onFillSeed,
}: Props) {
  // 1. Google Trends UK/DE Official Daily RSS collapsible card
  const [rssOpen, setRssOpen] = useState(false);
  const [rssLoading, setRssLoading] = useState(false);
  const [rssAiFiltering, setRssAiFiltering] = useState(false);
  const [rssItems, setRssItems] = useState<DailyRssItem[]>([]);
  const [rssNotice, setRssNotice] = useState<string | null>(null);
  const [rssOnlyPhysical, setRssOnlyPhysical] = useState(false);

  // 2. Amazon UK/DE Official Autocomplete (Quick + a-z Deep Expansion)
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestPrefix, setSuggestPrefix] = useState("");
  const [suggestLoadingMode, setSuggestLoadingMode] = useState<
    "quick" | "az" | null
  >(null);
  const [suggestItems, setSuggestItems] = useState<AmazonSuggestItem[]>([]);
  const [suggestMeta, setSuggestMeta] = useState<string | null>(null);
  const [suggestBucketFilter, setSuggestBucketFilter] = useState<string>("ALL");

  // 3. European Local Brand Replacement Accessories (Pure Physical, Non-Electric)
  const [accOpen, setAccOpen] = useState(false);
  const [accSeed, setAccSeed] = useState("");
  const [accLoading, setAccLoading] = useState(false);
  const [accItems, setAccItems] = useState<BrandAccessoryItem[]>([]);
  const [accSummary, setAccSummary] = useState<string | null>(null);
  const [accNotice, setAccNotice] = useState<string | null>(null);

  const [adoptingKey, setAdoptingKey] = useState<string | null>(null);
  const [adoptedKeys, setAdoptedKeys] = useState<Set<string>>(new Set());

  const loadDailyRss = async (filterWithAi = false) => {
    if (filterWithAi) setRssAiFiltering(true);
    else setRssLoading(true);
    setRssNotice(null);
    try {
      const res = await fetch("/api/keywords/daily-trends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ market, filterWithAi }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.items)) {
        setRssItems(data.items);
        if (data.aiFiltered) setRssOnlyPhysical(true);
        setRssNotice(
          data.aiNotice ||
            `已直连 Google Trends 官方每日 RSS，获取 ${data.items.length} 条实时英德飙升词（0 额度消耗）。`
        );
        if (filterWithAi) {
          window.dispatchEvent(new Event("erp-ai-usage-updated"));
        }
      } else {
        setRssNotice(data.error || "拉取每日热搜 RSS 失败");
      }
    } catch {
      setRssNotice("网络异常，未能连接 Google Trends RSS");
    } finally {
      setRssLoading(false);
      setRssAiFiltering(false);
    }
  };

  const runAmazonSuggest = async (mode: "quick" | "az", overridePrefix?: string) => {
    const q = (overridePrefix ?? suggestPrefix).trim();
    if (!q) return;
    setSuggestOpen(true);
    setSuggestLoadingMode(mode);
    setSuggestMeta(null);
    setSuggestBucketFilter("ALL");
    try {
      const res = await fetch("/api/keywords/amazon-suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prefix: q, market, mode }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.items)) {
        setSuggestItems(data.items);
        setSuggestMeta(
          mode === "az"
            ? `⚡ 亚马逊官方 a-z 深度裂变完成：共聚合 ${data.totalCount} 条去重真实买家长尾词（含中文释义，免 Key 0 额度消耗）`
            : `亚马逊官方快速联想：返回 ${data.totalCount} 条高频买家搜索词`
        );
      } else {
        setSuggestMeta(data.error || "获取亚马逊联想词失败");
      }
    } catch {
      setSuggestMeta("请求亚马逊官方联想接口网络异常");
    } finally {
      setSuggestLoadingMode(null);
    }
  };

  const runBrandAccessories = async (seedLabel: string) => {
    const q = seedLabel.trim();
    if (!q) return;
    setAccOpen(true);
    setAccSeed(q);
    setAccLoading(true);
    setAccNotice(null);
    try {
      const res = await fetch("/api/keywords/brand-accessories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seed: q, market }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.items)) {
        setAccItems(data.items);
        setAccSummary(data.summary || null);
        setAccNotice(data.notice || null);
        window.dispatchEvent(new Event("erp-ai-usage-updated"));
      } else {
        setAccNotice(data.error || "裂变欧洲本土大牌配件失败");
      }
    } catch {
      setAccNotice("网络异常，未能生成欧洲大牌配件建议");
    } finally {
      setAccLoading(false);
    }
  };

  const handleAdopt = async (
    key: string,
    payload: Parameters<Props["onQuickAdoptKeyword"]>[0]
  ) => {
    setAdoptingKey(key);
    try {
      await onQuickAdoptKeyword(payload);
      setAdoptedKeys((prev) => new Set(prev).add(key));
    } finally {
      setAdoptingKey(null);
    }
  };

  const visibleRss = rssOnlyPhysical
    ? rssItems.filter((it) => it.isPhysicalProduct)
    : rssItems;

  const suggestBuckets = Array.from(new Set(suggestItems.map((i) => i.bucket)));
  const visibleSuggest =
    suggestBucketFilter === "ALL"
      ? suggestItems
      : suggestItems.filter((i) => i.bucket === suggestBucketFilter);

  return (
    <div className="space-y-3">
      {/* 1. Google Trends Official UK/DE Daily RSS Banner (shown prominently in Realtime mode, also accessible) */}
      {radarMode === "realtime" && (
        <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB]">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
            <button
              type="button"
              onClick={() => {
                const next = !rssOpen;
                setRssOpen(next);
                if (next && rssItems.length === 0) void loadDailyRss(false);
              }}
              className="flex items-center gap-2 text-left cursor-pointer"
            >
              <Flame className="h-4 w-4 text-orange-500 shrink-0" />
              <span className="text-xs font-semibold text-[#111827]">
                🔥 今日英德本土热搜风向标（Google Trends 官方每日 RSS · 免 Key）
              </span>
              {rssItems.length > 0 && (
                <span className="rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#374151] tabular-nums">
                  {rssItems.length} 条飙升词
                </span>
              )}
              {rssOpen ? (
                <ChevronUp className="h-3.5 w-3.5 text-[#6B7280]" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 text-[#6B7280]" />
              )}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={rssLoading || rssAiFiltering}
                onClick={() => {
                  setRssOpen(true);
                  void loadDailyRss(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3 w-3 ${rssLoading ? "animate-spin" : ""}`}
                />
                <span>拉取今日 RSS</span>
              </button>
              <button
                type="button"
                disabled={rssLoading || rssAiFiltering}
                onClick={() => {
                  setRssOpen(true);
                  void loadDailyRss(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#374151] cursor-pointer disabled:opacity-50"
              >
                {rssAiFiltering ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                <span>✨ 消耗 AI 分析 · 过滤实体商品词</span>
              </button>
            </div>
          </div>

          {rssOpen && (
            <div className="border-t border-[#E5E7EB] bg-white px-4 py-3.5 rounded-b-xl space-y-3">
              {rssNotice && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#4B5563]">
                  <span>{rssNotice}</span>
                  {rssItems.some((it) => it.isPhysicalProduct) && (
                    <button
                      type="button"
                      onClick={() => setRssOnlyPhysical((v) => !v)}
                      className="rounded-lg border border-[#E5E7EB] px-2 py-0.5 text-[10.5px] font-medium text-[#111827] hover:bg-[#F3F4F6] cursor-pointer"
                    >
                      {rssOnlyPhysical ? "显示全部热搜" : "仅看实体商品机会"}
                    </button>
                  )}
                </div>
              )}

              {rssLoading ? (
                <div className="flex items-center gap-2 py-4 text-xs text-[#6B7280]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>正在直连 Google Trends UK/DE 官方 RSS...</span>
                </div>
              ) : visibleRss.length === 0 ? (
                <p className="text-xs text-[#6B7280] py-2">
                  暂未拉取到可展示的今日飙升热搜词（请检查本地网络代理或点击「拉取今日 RSS」）。
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 max-h-[280px] overflow-y-auto pr-1">
                  {visibleRss.map((item) => {
                    const key = `rss-${item.id}`;
                    const done = adoptedKeys.has(key);
                    return (
                      <div
                        key={item.id}
                        className={`rounded-xl border p-2.5 flex flex-col justify-between gap-2 ${
                          item.isPhysicalProduct
                            ? "border-emerald-200 bg-emerald-50/40"
                            : "border-[#E5E7EB] bg-[#F9FAFB]/60"
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="rounded bg-white border border-[#E5E7EB] px-1.5 py-0.5 text-[10px] font-semibold text-[#374151]">
                              {item.site === "DE" ? "🇩🇪 DE" : "🇬🇧 UK"}
                            </span>
                            <span className="text-[10.5px] font-medium text-emerald-700 tabular-nums">
                              {item.approxTraffic}
                            </span>
                          </div>
                          <div className="mt-1.5 text-xs font-semibold text-[#111827]">
                            {item.term}
                          </div>
                          {item.zhTerm && item.zhTerm !== item.term && (
                            <div className="text-[11px] text-[#6B7280]">
                              {item.zhTerm}
                            </div>
                          )}
                          {item.productAngle && (
                            <div className="mt-1 text-[10.5px] text-emerald-800 bg-emerald-50 rounded px-1.5 py-0.5">
                              选品切入：{item.productAngle}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-[#E5E7EB]/70">
                          <button
                            type="button"
                            onClick={() => {
                              setSuggestPrefix(item.term);
                              onFillSeed?.(item.term);
                              void runAmazonSuggest("quick", item.term);
                            }}
                            className="text-[10.5px] font-medium text-[#0071E3] hover:underline cursor-pointer"
                          >
                            联想拓词
                          </button>
                          <button
                            type="button"
                            disabled={adoptingKey === key || done}
                            onClick={() =>
                              void handleAdopt(key, {
                                name: item.zhTerm || item.term,
                                ukKeyword: item.site === "UK" ? item.term : "",
                                deKeyword: item.site === "DE" ? item.term : "",
                                targetSite: item.site,
                                sellingPoint: item.productAngle || item.newsTitle,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#111827] hover:bg-[#111827] hover:text-white transition cursor-pointer disabled:opacity-60"
                          >
                            {done ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                            <span>{done ? "已立项" : "填入调研"}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2. Amazon Official Autocomplete (Quick + Free a-z Deep Expansion 100+ long-tail) */}
      <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5 space-y-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-[#0071E3] shrink-0" />
            <span className="text-xs font-semibold text-[#111827]">
              亚马逊英德官方下拉联想引擎（免 Key · 支持 a-z 免费深度裂变 100+ 长尾词）
            </span>
          </div>
          {suggestItems.length > 0 && (
            <button
              type="button"
              onClick={() => setSuggestOpen((v) => !v)}
              className="text-[11px] font-medium text-[#6B7280] hover:text-[#111827] cursor-pointer self-end lg:self-auto"
            >
              {suggestOpen ? "收起词表 ▲" : `展开已裂变 ${suggestItems.length} 词 ▼`}
            </button>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="text"
              value={suggestPrefix}
              onChange={(e) => setSuggestPrefix(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void runAmazonSuggest("quick");
                }
              }}
              placeholder="输入英/德文核心词根，如 draught excluder / klemmträger / radiator key..."
              className="w-full rounded-xl border border-[#E5E7EB] bg-white py-2 pl-8 pr-3 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!suggestPrefix.trim() || suggestLoadingMode !== null}
              onClick={() => void runAmazonSuggest("quick")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition cursor-pointer disabled:opacity-50"
            >
              {suggestLoadingMode === "quick" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              <span>快速联想 Top 10</span>
            </button>
            <button
              type="button"
              disabled={!suggestPrefix.trim() || suggestLoadingMode !== null}
              onClick={() => void runAmazonSuggest("az")}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#374151] transition cursor-pointer disabled:opacity-50"
            >
              {suggestLoadingMode === "az" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              <span>
                {suggestLoadingMode === "az"
                  ? "a-z 裂变与翻译中..."
                  : "⚡ 免费深度裂变 (a-z)"}
              </span>
            </button>
          </div>
        </div>

        {suggestMeta && (
          <div className="text-[11px] text-[#4B5563]">{suggestMeta}</div>
        )}

        {suggestOpen && suggestItems.length > 0 && (
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-3 space-y-2.5">
            {suggestBuckets.length > 2 && (
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSuggestBucketFilter("ALL")}
                  className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium cursor-pointer ${
                    suggestBucketFilter === "ALL"
                      ? "bg-[#111827] text-white"
                      : "bg-[#F3F4F6] text-[#4B5563] hover:bg-[#E5E7EB]"
                  }`}
                >
                  全部 ({suggestItems.length})
                </button>
                {suggestBuckets.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setSuggestBucketFilter(b)}
                    className={`rounded-md px-2 py-0.5 text-[10.5px] font-medium cursor-pointer ${
                      suggestBucketFilter === b
                        ? "bg-[#111827] text-white"
                        : "bg-[#F3F4F6] text-[#4B5563] hover:bg-[#E5E7EB]"
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>
            )}

            <div className="max-h-[260px] overflow-y-auto divide-y divide-[#F3F4F6]">
              {visibleSuggest.map((item) => {
                const key = `sug-${item.id}`;
                const done = adoptedKeys.has(key);
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-1.5 px-1 text-xs hover:bg-[#F9FAFB]"
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="rounded border border-[#E5E7EB] bg-[#F9FAFB] px-1.5 py-0.5 text-[10px] font-semibold text-[#374151]">
                        {item.site}
                      </span>
                      <span className="font-medium text-[#111827]">
                        {item.keyword}
                      </span>
                      {item.zhMeaning && item.zhMeaning !== item.keyword && (
                        <span className="text-[11px] text-[#6B7280]">
                          · {item.zhMeaning}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={build1688SearchUrl(item.zhMeaning || item.keyword)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[10.5px] text-[#6B7280] hover:text-[#111827] inline-flex items-center gap-0.5"
                      >
                        <span>1688</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                      <button
                        type="button"
                        disabled={adoptingKey === key || done}
                        onClick={() =>
                          void handleAdopt(key, {
                            name: item.zhMeaning || item.keyword,
                            ukKeyword: item.site === "UK" ? item.keyword : "",
                            deKeyword: item.site === "DE" ? item.keyword : "",
                            targetSite: item.site,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#111827] hover:bg-[#111827] hover:text-white transition cursor-pointer disabled:opacity-60"
                      >
                        {done ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                        <span>{done ? "已纳入" : "纳入调研"}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 3. European Local Brand Replacement Accessories (Pure Physical, Non-Electric, High-Repurchase) */}
      <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-[#111827] shrink-0" />
            <span className="text-xs font-semibold text-[#111827]">
              🔧 欧洲本土大牌配件裂变（纯物理结构 · 无电无磁 · 高复购易损件）
            </span>
          </div>
          {accItems.length > 0 && (
            <button
              type="button"
              onClick={() => setAccOpen((v) => !v)}
              className="text-[11px] font-medium text-[#6B7280] hover:text-[#111827] cursor-pointer"
            >
              {accOpen ? "收起配件方案 ▲" : `展开 ${accItems.length} 套配件方案 ▼`}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {EU_BRAND_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              disabled={accLoading}
              onClick={() => void runBrandAccessories(chip.query)}
              className={`rounded-full border px-3 py-1 text-[11px] font-medium transition cursor-pointer disabled:opacity-60 ${
                accSeed === chip.query
                  ? "border-[#111827] bg-[#111827] text-white"
                  : "border-[#E5E7EB] bg-white text-[#374151] hover:border-[#111827] hover:text-[#111827]"
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {accLoading && (
          <div className="flex items-center gap-2 text-xs text-[#6B7280]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>正在调用 gemini-4-hydrogen 裂变「{accSeed}」纯物理易损替换配件...</span>
          </div>
        )}

        {accNotice && (
          <div className="flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50/75 px-3 py-2 text-[11px] text-amber-800">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>{accNotice}</span>
          </div>
        )}

        {accOpen && accItems.length > 0 && (
          <div className="space-y-2.5">
            {accSummary && (
              <p className="text-[11.5px] text-[#4B5563]">{accSummary}</p>
            )}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {accItems.map((acc) => {
                const key = `acc-${acc.id}`;
                const done = adoptedKeys.has(key);
                return (
                  <div
                    key={acc.id}
                    className="rounded-xl border border-[#E5E7EB] bg-white p-3.5 flex flex-col justify-between gap-2.5"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          无电无磁配件
                        </span>
                        <span className="text-[10.5px] text-[#6B7280] tabular-nums">
                          {acc.ukPriceHint} / {acc.dePriceHint}
                        </span>
                      </div>
                      <h4 className="text-xs font-semibold text-[#111827] leading-snug">
                        {acc.zhName}
                      </h4>
                      <div className="space-y-0.5 text-[10.5px] text-[#4B5563]">
                        <div>
                          <span className="text-[#9CA3AF]">UK:</span> {acc.ukKeyword}
                        </div>
                        <div>
                          <span className="text-[#9CA3AF]">DE:</span> {acc.deKeyword}
                        </div>
                        <div className="text-[#6B7280]">
                          适配：{acc.compatibleModels}
                        </div>
                      </div>
                      <p className="text-[11px] text-[#374151] leading-relaxed">
                        <strong>复购逻辑：</strong>
                        {acc.whyHighRepurchase}
                      </p>
                      <p className="text-[10.5px] text-emerald-700">
                        ✓ {acc.complianceAdvantage}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#F3F4F6] pt-2.5">
                      <a
                        href={build1688SearchUrl(acc.sourcing1688Keyword)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1 text-[11px] font-medium text-[#374151] hover:bg-[#F3F4F6] hover:text-[#111827] transition"
                      >
                        <span>1688 搜货源</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      <button
                        type="button"
                        disabled={adoptingKey === key || done}
                        onClick={() =>
                          void handleAdopt(key, {
                            name: acc.zhName,
                            ukKeyword: acc.ukKeyword,
                            deKeyword: acc.deKeyword,
                            targetSite: market,
                            sellingPoint: `${acc.whyHighRepurchase}；${acc.complianceAdvantage}`,
                            ukSuggestedPrice: acc.ukSuggestedPrice,
                            deSuggestedPrice: acc.deSuggestedPrice,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-3 py-1 text-[11px] font-medium text-white hover:bg-[#374151] transition cursor-pointer disabled:opacity-60"
                      >
                        {done ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                        <span>{done ? "已纳入" : "+ 纳入调研"}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
