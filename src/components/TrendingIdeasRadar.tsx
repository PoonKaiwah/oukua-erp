"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Plus,
  Check,
  Loader2,
  Radar,
  ArrowUpRight,
  Search,
  Sparkles,
  Shuffle,
  X,
  CalendarClock,
  Ship,
  Flame,
  SlidersHorizontal,
  AlertTriangle,
  Lightbulb,
} from "lucide-react";
import { RadarKeywordTools } from "./RadarKeywordTools";
import {
  RADAR_CATEGORY_LABELS,
  RADAR_WINDOW_OPTIONS,
  TERM_INTENT_META,
  type RadarCategory,
  type RadarMarket,
  type RadarTimeWindow,
  type RecommendedProductIdea,
  type TrendingIdeaCard,
  type TrendingIdeasResponse,
} from "@/lib/trending-engine";
import {
  QUICK_SEED_TAGS,
  type KeywordExpandResponse,
} from "@/lib/keyword-expand";
import type { SerializedResearch } from "@/lib/research-serializer";
import {
  extractMaxPriceFromRange,
  serializeStructuredOffsiteNotes,
} from "@/lib/offsite-insights-shared";
import { build1688SearchUrl } from "@/lib/sourcing";
import { inferSeasonality, calculateDaysToPeak } from "@/lib/seasonality";
import {
  buildCardCycleMeta,
  computeForwardWindow,
  resolveForwardWindow,
  FORWARD_WINDOW_PRESETS,
} from "@/lib/cycle-meta";
import type { AiConfigSummary } from "@/lib/ai-config";
import type { AiForecastResponse } from "@/lib/ai-forecast";
import type { SettingsStatus } from "./ApiSettingsModal";
import { SiteBadge } from "./Badges";
import { CustomSelect } from "./CustomSelect";
import { IntentMicroBadge, RadarAnalyticsBoard } from "./RadarAnalyticsBoard";
import {
  BilingualText,
  useBilingualTranslations,
  useTranslationContext,
} from "./TranslationProvider";

interface Props {
  existingNames: Set<string>;
  onAdopted: (created: SerializedResearch) => void;
}

type RadarViewMode = "forward" | "realtime";

const MARKET_OPTIONS: Array<{ value: RadarMarket; label: string }> = [
  { value: "UK", label: "英国站 (UK)" },
  { value: "DE", label: "德国站 (DE)" },
  { value: "UK_DE", label: "英德双站共振" },
];

function formatTime(iso: string | null): string {
  if (!iso) return "--:--:--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--:--";
  return d.toLocaleTimeString("zh-CN", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function extractMidpointPrice(
  rangeText?: string | null,
  suggested?: number | null
): number | null {
  if (typeof suggested === "number" && Number.isFinite(suggested) && suggested > 0) {
    return Math.round(suggested * 100) / 100;
  }
  if (rangeText) {
    const nums = Array.from(String(rangeText).matchAll(/(\d+(?:[.,]\d{1,2})?)/g))
      .map((m) => Number.parseFloat(m[1].replace(",", ".")))
      .filter((n) => Number.isFinite(n) && n >= 3);
    if (nums.length > 0) {
      const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
      return Math.round(avg * 100) / 100;
    }
  }
  return extractMaxPriceFromRange(rangeText, suggested);
}

export function TrendingIdeasRadar({ existingNames, onAdopted }: Props) {
  const [collapsed, setCollapsed] = useState(false);

  // Default to Zero-Cost Real-Time Mode (first empty DB fetches once from Google RSS + Amazon official suggest -> cached in SQLite)
  const [radarMode, setRadarMode] = useState<RadarViewMode>("realtime");
  const [market, setMarket] = useState<RadarMarket>("UK_DE");
  const [timeWindow, setTimeWindow] = useState<RadarTimeWindow>("24h");
  const [category, setCategory] = useState<RadarCategory>("ALL");
  const [evergreenOnly, setEvergreenOnly] = useState(false);

  // Live runtime system clock (refreshed on mount & tab focus so dates/windows are never frozen)
  const [liveNow, setLiveNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const syncClock = () => setLiveNow(new Date());
    syncClock();
    const onVisibility = () => {
      if (document.visibilityState === "visible") syncClock();
    };
    window.addEventListener("focus", syncClock);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", syncClock);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // Forward window, SQLite pool stats & AI status
  const [targetWindowKey, setTargetWindowKey] = useState<string>("auto");
  const [originFilter, setOriginFilter] = useState<"ALL" | "AI" | "BUILTIN">("ALL");
  const autoForwardWindow = useMemo(
    () => computeForwardWindow(liveNow),
    [liveNow]
  );
  const forwardWindow = useMemo(
    () => resolveForwardWindow(targetWindowKey, liveNow),
    [targetWindowKey, liveNow]
  );
  const [aiPoolCount, setAiPoolCount] = useState(0);
  const [builtinCount, setBuiltinCount] = useState(0);
  const [totalStoredCount, setTotalStoredCount] = useState(0);
  const [aiConfig, setAiConfig] = useState<AiConfigSummary>({
    configured: false,
    provider: "gemini",
    providerLabel: "未配置 AI 引擎",
    model: "gemini-4-hydrogen",
    baseUrl: "",
    maskedApiKey: "",
    source: "none",
  });
  const [aiForecasting, setAiForecasting] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);

  // Seed expansion controls (Realtime mode)
  const [seedInput, setSeedInput] = useState("");
  const [activeSeed, setActiveSeed] = useState<string | null>(null);
  const [expandBatch, setExpandBatch] = useState(0);

  // Full dataset for analytics board + progressive visible count for card grid
  const [allItems, setAllItems] = useState<TrendingIdeaCard[]>([]);
  const [visibleCount, setVisibleCount] = useState(8);
  const [selectedTermId, setSelectedTermId] = useState<string | null>(null);
  const cardGridRef = useRef<HTMLDivElement>(null);

  const [sourceMode, setSourceMode] = useState<
    | "ai_live"
    | "sqlite_pool"
    | "sqlite_cache"
    | "builtin_kb"
    | "amazon_live"
    | "google_live"
    | "empty"
    | "fallback"
  >("sqlite_cache");
  const [dataFreshness, setDataFreshness] = useState<"live" | "cache" | "empty">("cache");
  const [fetchedAtLabel, setFetchedAtLabel] = useState<string>("");
  const [sourceSummary, setSourceSummary] = useState("");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [adoptingKey, setAdoptingKey] = useState<string | null>(null);
  const [adoptedMap, setAdoptedMap] = useState<Record<string, string>>({});

  // Load current AI engine status & subscribe to API Settings Modal updates
  useEffect(() => {
    let active = true;
    fetch("/api/settings", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SettingsStatus | null) => {
        if (active && data?.ai) {
          setAiConfig(data.ai);
        }
      })
      .catch(() => {});

    const onSettingsUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<SettingsStatus>).detail;
      if (detail?.ai) {
        setAiConfig(detail.ai);
      }
    };
    window.addEventListener("erp-settings-updated", onSettingsUpdated);
    return () => {
      active = false;
      window.removeEventListener("erp-settings-updated", onSettingsUpdated);
    };
  }, []);

  // Load local SQLite inspiration pool + built-in seasonal KB for the target window (zero API quota burn)
  const fetchBuiltInForwardForecast = useCallback(async () => {
    setLoading(true);
    setError(null);
    setAiNotice(null);
    try {
      const qs = new URLSearchParams({
        market,
        targetWindow: targetWindowKey,
      });
      const res = await fetch(`/api/ai-forecast?${qs.toString()}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as AiForecastResponse & { error?: string };
      if (!res.ok) {
        setError(json.error || "读取本地前瞻灵感池失败，请稍后重试");
        return;
      }
      setAllItems(json.items);
      setVisibleCount(8);
      setSelectedTermId(null);
      setLiveNow(new Date());
      setAiPoolCount(json.aiPoolCount ?? 0);
      setBuiltinCount(json.builtinCount ?? 0);
      setTotalStoredCount(json.totalStoredCount ?? 0);
      setSourceMode(json.mode);
      setDataFreshness(json.items.length > 0 ? "cache" : "empty");
      setFetchedAtLabel(
        json.updatedAt ? json.updatedAt.replace("T", " ").slice(0, 16) : ""
      );
      setSourceSummary(json.summary);
      setUpdatedAt(json.updatedAt);
    } catch {
      setError("网络异常，无法连接到前瞻选品灵感池接口");
    } finally {
      setLoading(false);
    }
  }, [market, targetWindowKey]);

  // Explicit user click: 「✨ AI 前瞻推演下季潜力品」 or 「💡 结构微创新推演」
  const handleRunAiForecast = async (
    strategyMode: "seasonal" | "micro_innovation" = "seasonal"
  ) => {
    setAiForecasting(true);
    setError(null);
    setAiNotice(null);
    try {
      const res = await fetch("/api/ai-forecast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          market,
          targetWindow: targetWindowKey,
          strategyMode,
        }),
      });
      const json = (await res.json()) as AiForecastResponse & { error?: string };
      if (!res.ok) {
        setError(json.error || "AI 前瞻推演请求失败，请稍后重试");
        return;
      }
      setAllItems(json.items);
      setVisibleCount(Math.max(8, (json.aiPoolCount ?? 0) + 4));
      setSelectedTermId(null);
      setCategory("ALL");
      setOriginFilter("ALL");
      setLiveNow(new Date());
      setAiPoolCount(json.aiPoolCount ?? 0);
      setBuiltinCount(json.builtinCount ?? 0);
      setTotalStoredCount(json.totalStoredCount ?? 0);
      setSourceMode(json.mode);
      setDataFreshness(json.mode === "ai_live" ? "live" : json.items.length > 0 ? "cache" : "empty");
      setFetchedAtLabel(
        new Date().toISOString().replace("T", " ").slice(0, 16)
      );
      setSourceSummary(json.summary);
      setUpdatedAt(json.updatedAt);
      window.dispatchEvent(new Event("erp-ai-usage-updated"));
      if (json.notice) {
        setAiNotice(json.notice);
      } else if (json.mode === "ai_live") {
        setAiNotice(
          `已由 ${json.providerLabel}（${json.model}）推演并自动写入本地 SQLite 灵感池：新增 ${
            json.addedCount ?? 0
          } 条、更新 ${json.updatedCount ?? 0} 条，当前池内共 ${
            json.items.length
          } 条。`
        );
      }
    } catch {
      setError("网络异常，调用 /api/ai-forecast 失败");
    } finally {
      setAiForecasting(false);
    }
  };

  // Fetch Realtime Trending Mode (/api/trending-ideas)
  const fetchTrendingMode = useCallback(
    async (opts?: { forceRefresh?: boolean }) => {
      setLoading(true);
      setError(null);
      setAiNotice(null);
      try {
        const params = new URLSearchParams({
          market,
          window: timeWindow,
          category: "ALL",
        });
        if (opts?.forceRefresh) {
          params.set("refresh", "1");
        }
        const res = await fetch(`/api/trending-ideas?${params.toString()}`, {
          cache: "no-store",
        });
        const json = await res.json();
        if (!res.ok) {
          setError(json.error || "拉取实时热词失败，请稍后重试");
          return;
        }
        const data = json as TrendingIdeasResponse;
        setAllItems(data.items);
        setVisibleCount(6);
        setSelectedTermId(null);
        setSourceMode(data.dataSourceMode);
        setDataFreshness(data.dataFreshness || (data.items.length > 0 ? "cache" : "empty"));
        setFetchedAtLabel(data.fetchedAt || "");
        setSourceSummary(data.dataSourceSummary);
        setUpdatedAt(data.updatedAt);
        setExpandBatch(0);
      } catch {
        setError("网络异常，无法连接到实时热词接口");
      } finally {
        setLoading(false);
      }
    },
    [market, timeWindow]
  );

  // Fetch live Amazon UK/DE keyword expansion (/api/keyword-expand) — FREE by default, AI ONLY when manualAi === true
  const fetchKeywordExpand = useCallback(
    async (params: {
      seed: string;
      batch: number;
      append?: boolean;
      targetMarket?: RadarMarket;
      manualAi?: boolean;
    }) => {
      const {
        seed,
        batch,
        append = false,
        targetMarket = market,
        manualAi = false,
      } = params;
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      setAiNotice(null);

      try {
        const res = manualAi
          ? await fetch("/api/keyword-expand", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                seed,
                market: targetMarket,
                batch,
                manualAiTrigger: true,
              }),
            })
          : await fetch(
              `/api/keyword-expand?${new URLSearchParams({
                seed,
                market: targetMarket,
                batch: String(batch),
              }).toString()}`,
              { cache: "no-store" }
            );
        const json = await res.json();
        if (!res.ok) {
          setError(json.error || "英德搜索联想裂变失败，请稍后重试");
          return;
        }

        const data = json as KeywordExpandResponse;
        setSourceMode(data.dataSourceMode);
        setDataFreshness("live");
        setFetchedAtLabel(
          new Date().toISOString().replace("T", " ").slice(0, 16)
        );
        setSourceSummary(data.dataSourceSummary);
        setUpdatedAt(data.updatedAt);
        setExpandBatch(batch);
        if (manualAi) {
          window.dispatchEvent(new Event("erp-ai-usage-updated"));
        }
        if (data.notice) {
          setAiNotice(data.notice);
        }

        if (append) {
          setAllItems((prev) => {
            const seenTerms = new Set(prev.map((c) => c.term.toLowerCase()));
            const fresh = data.items.filter(
              (c) => !seenTerms.has(c.term.toLowerCase())
            );
            return [...prev, ...(fresh.length > 0 ? fresh : data.items)];
          });
          setVisibleCount((prev) => prev + 6);
        } else {
          setAllItems(data.items);
          setVisibleCount(8);
          setSelectedTermId(null);
        }
      } catch {
        setError("网络异常，无法连接英德搜索联想接口");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [market]
  );

  // React to mode / market / timeWindow / activeSeed
  useEffect(() => {
    if (radarMode === "forward") {
      void fetchBuiltInForwardForecast();
    } else if (activeSeed) {
      void fetchKeywordExpand({ seed: activeSeed, batch: 0, append: false });
    } else {
      void fetchTrendingMode();
    }
  }, [
    radarMode,
    activeSeed,
    market,
    timeWindow,
    fetchBuiltInForwardForecast,
    fetchTrendingMode,
    fetchKeywordExpand,
  ]);

  const handleSwitchMode = (nextMode: RadarViewMode) => {
    if (nextMode === radarMode) return;
    setRadarMode(nextMode);
    setCategory("ALL");
    setSelectedTermId(null);
    if (nextMode === "forward") {
      setEvergreenOnly(false);
    }
  };

  const handleCategoryChange = (nextCategory: RadarCategory) => {
    setCategory(nextCategory);
    setSelectedTermId(null);
    setVisibleCount(radarMode === "forward" ? 8 : 6);
  };

  const handleSeedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = seedInput.trim();
    if (!cleaned) {
      setActiveSeed(null);
      setCategory("ALL");
      return;
    }
    setRadarMode("realtime");
    setActiveSeed(cleaned);
    setCategory("ALL");
    setExpandBatch(0);
  };

  const handleQuickTagClick = (tag: string) => {
    setRadarMode("realtime");
    setSeedInput(tag);
    setActiveSeed(tag);
    setCategory("ALL");
    setExpandBatch(0);
  };

  const handleClearSeed = () => {
    setSeedInput("");
    setActiveSeed(null);
    setCategory("ALL");
    setExpandBatch(0);
  };

  const getEffectiveSeedForBatch = (nextBatch: number): string => {
    if (activeSeed) return activeSeed;
    return QUICK_SEED_TAGS[nextBatch % QUICK_SEED_TAGS.length];
  };

  // Filtered items for the bottom card grid
  const filteredCards = useMemo(() => {
    return allItems.filter((item) => {
      if (category !== "ALL" && item.category !== category) return false;
      if (radarMode === "forward" && originFilter !== "ALL") {
        const isAiOrigin =
          item.originType === "gemini" ||
          item.originType === "openai" ||
          item.originType === "custom";
        if (originFilter === "AI" && !isAiOrigin) return false;
        if (originFilter === "BUILTIN" && isAiOrigin) return false;
      }
      if (radarMode === "realtime" && evergreenOnly) {
        const cycle =
          item.cycleType ??
          buildCardCycleMeta({
            peakMonths: item.peakMonths,
            trendStatus: item.trendStatus,
          }).cycleType;
        if (cycle !== "EVERGREEN") return false;
      }
      return true;
    });
  }, [allItems, category, radarMode, originFilter, evergreenOnly]);

  const evergreenCountInRealtime = useMemo(() => {
    if (radarMode !== "realtime") return 0;
    return allItems.filter((item) => {
      const cycle =
        item.cycleType ??
        buildCardCycleMeta({
          peakMonths: item.peakMonths,
          trendStatus: item.trendStatus,
        }).cycleType;
      return cycle === "EVERGREEN";
    }).length;
  }, [allItems, radarMode]);

  // Cards currently visible in the bottom 3-column grid
  const visibleCards = useMemo(() => {
    if (selectedTermId) {
      const target = filteredCards.find((c) => c.id === selectedTermId);
      if (target) {
        const rest = filteredCards
          .filter((c) => c.id !== selectedTermId)
          .slice(0, Math.max(5, visibleCount - 1));
        return [target, ...rest];
      }
    }
    return filteredCards.slice(0, visibleCount);
  }, [filteredCards, selectedTermId, visibleCount]);

  const { bilingualEnabled } = useTranslationContext();
  const visibleRadarTranslatables = useMemo(() => {
    const out: string[] = [];
    for (const c of visibleCards) {
      if (c.term) out.push(c.term);
      for (const p of c.recommendedProducts) {
        if (p.name) out.push(p.name);
      }
    }
    return out;
  }, [visibleCards]);
  useBilingualTranslations(
    visibleRadarTranslatables,
    market === "DE" ? "de" : market === "UK" ? "en" : "auto"
  );

  const selectedCard = useMemo(
    () => allItems.find((c) => c.id === selectedTermId) ?? null,
    [allItems, selectedTermId]
  );

  // Clicking a specific term bar in the Top 30 leaderboard: highlight & smoothly scroll to its card
  const handleSelectTermFromBoard = (card: TrendingIdeaCard) => {
    if (selectedTermId === card.id) {
      setSelectedTermId(null);
      return;
    }
    setSelectedTermId(card.id);
    requestAnimationFrame(() => {
      const el =
        document.getElementById(`radar-card-${card.id}`) || cardGridRef.current;
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  };

  const handleRotateBatch = () => {
    if (radarMode === "forward") {
      void handleRunAiForecast();
      return;
    }
    const nextBatch = expandBatch + 1;
    const seed = getEffectiveSeedForBatch(nextBatch);
    if (!activeSeed) {
      setSeedInput(seed);
      setActiveSeed(seed);
      setCategory("ALL");
    }
    void fetchKeywordExpand({ seed, batch: nextBatch, append: false });
  };

  const handleLoadMore = () => {
    if (visibleCount < filteredCards.length) {
      setVisibleCount((prev) => prev + 6);
      return;
    }
    if (radarMode === "forward") {
      void handleRunAiForecast();
      return;
    }
    const nextBatch = expandBatch + 1;
    const seed = getEffectiveSeedForBatch(nextBatch);
    void fetchKeywordExpand({ seed, batch: nextBatch, append: true });
  };

  const handleRefresh = () => {
    if (radarMode === "forward") {
      void fetchBuiltInForwardForecast();
    } else if (activeSeed) {
      void fetchKeywordExpand({
        seed: activeSeed,
        batch: expandBatch,
        append: false,
      });
    } else {
      void fetchTrendingMode({ forceRefresh: true });
    }
  };

  const handleAdoptProduct = async (
    card: TrendingIdeaCard,
    product: RecommendedProductIdea
  ) => {
    const key = `${card.id}:${product.id}`;
    setAdoptingKey(key);
    try {
      const offsiteSources: string[] = [];

      const medianGbp = extractMidpointPrice(
        product.ukPriceRange,
        product.ukSuggestedPrice
      );
      const medianEur = extractMidpointPrice(
        product.dePriceRange,
        product.deSuggestedPrice
      );

      const cycleMeta = buildCardCycleMeta({
        cycleType: card.cycleType,
        targetSalesMonths: card.targetSalesMonths,
        latestShipMonth: card.latestShipMonth,
        peakMonths: card.peakMonths,
        trendStatus: card.trendStatus,
      });

      const marketContextText = [
        card.historicalRiseLogic ? `历史上升逻辑：${card.historicalRiseLogic}` : null,
        card.contextNote,
        `海运周期：${cycleMeta.cycleBadge}；雷达参考价带：英国 ${product.ukPriceRange} / 德国 ${product.dePriceRange}`,
      ]
        .filter(Boolean)
        .join(" ");

      const offsiteNotes = serializeStructuredOffsiteNotes({
        searchStrength: `${TERM_INTENT_META[card.termIntent].label}「${card.term}」（${card.zhTitle}）· 综合热度 ${card.heatIndex}分（UK ${card.ukHeatIndex} / DE ${card.deHeatIndex}）· ${card.volumeLabel} · ${card.surgeLabel}`,
        conversionLogic: product.buyingReason,
        marketContext: marketContextText,
        sellingPoint: product.sellingPoint,
        gbpPriceSource: `来自雷达参考价带 (${product.ukPriceRange})`,
        eurPriceSource: `来自雷达参考价带 (${product.dePriceRange})`,
      });

      // Fetch latest cached GBP/EUR live rates for newly adopted research (falls back to 9.2 / 7.8)
      let liveGbpRate = 9.2;
      let liveEurRate = 7.8;
      try {
        const rateRes = await fetch("/api/exchange-rates", { cache: "no-store" });
        if (rateRes.ok) {
          const rateData = await rateRes.json();
          if (Number(rateData?.gbpToCny) > 0) liveGbpRate = Number(rateData.gbpToCny);
          if (Number(rateData?.eurToCny) > 0) liveEurRate = Number(rateData.eurToCny);
        }
      } catch {
        // Fallback silently to 9.2 / 7.8
      }

      // Compute dynamic peakMonths & daysToPeak from real calendar date
      const targetMonths = (card.targetSalesMonths || card.peakMonths || "").trim();
      const inferredSeason = targetMonths
        ? {
            peakMonths: targetMonths,
            daysToPeak: calculateDaysToPeak(targetMonths).daysToPeak,
          }
        : inferSeasonality({
            name: product.name,
            ukKeyword: product.ukKeyword,
            deKeyword: product.deKeyword,
          });

      // Block D compliance checks & physical attributes default to false
      // Always inherit the currently selected radar market (UK / DE / UK_DE)
      const payload = {
        name: product.name,
        imageUrl: "",
        targetSite: market,
        status: "RESEARCHING",
        dataOrigin: "站外雷达",
        fbaSizeTier: "",
        ukKeyword: product.ukKeyword,
        deKeyword: product.deKeyword,
        trendStatus: card.trendStatus,
        peakMonths: inferredSeason.peakMonths,
        daysToPeak: inferredSeason.daysToPeak,
        offsiteSources,
        offsiteMaxPriceGbp: medianGbp,
        offsiteMaxPriceEur: medianEur,
        offsiteNotes,
        painPoints: `建议差异化切入方向：${product.sellingPoint}`,
        competitors: [],
        purchasePriceRmb: 25,
        packagingCostRmb: 2.5,
        lengthCm: 22,
        widthCm: 14,
        heightCm: 8,
        weightG: 360,
        shippingRateRmbPerKg: 18,
        ukTargetPriceGbp: product.ukSuggestedPrice,
        ukExchangeRate: liveGbpRate,
        deTargetPriceEur: product.deSuggestedPrice,
        deExchangeRate: liveEurRate,
        commissionRate: 15,
        ukFbaFeeGbp: 3.4,
        deFbaFeeEur: 3.95,
        fbaFeeAutoSync: true,
        adRate: 12,
        attrHasBattery: false,
        attrFoodOrChild: false,
        attrHasBrandOrDesign: false,
        patentChecked: false,
        ukcaChecked: false,
        ceEprChecked: false,
      };

      const res = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "纳入选品调研失败，请重试");
        return;
      }

      const created = json.item as SerializedResearch;
      setAdoptedMap((prev) => ({ ...prev, [key]: created.id }));
      onAdopted(created);

      // Background live off-site signal enrichment
      void fetch("/api/offsite-signals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          researchId: created.id,
          ukKeyword: product.ukKeyword,
          deKeyword: product.deKeyword,
          preserveRadarContext: true,
        }),
      }).catch(() => {});
    } catch {
      setError("网络异常，纳入选品调研失败");
    } finally {
      setAdoptingKey(null);
    }
  };

  const sourceBadge =
    sourceMode === "ai_live"
      ? {
          text: `${aiConfig.providerLabel} · 已入库沉淀`,
          cls: "border-[#BFDBFE]/80 bg-[#F0F7FF] text-[#0071E3]",
        }
      : sourceMode === "sqlite_pool"
      ? {
          text: `SQLite 灵感池 · ${forwardWindow.windowLabel}`,
          cls: "border-[#BFDBFE]/80 bg-[#F0F7FF] text-[#0071E3]",
        }
      : sourceMode === "amazon_live"
      ? {
          text: "Amazon 英德官方联想",
          cls: "border-emerald-200/80 bg-emerald-50/80 text-emerald-700",
        }
      : sourceMode === "google_live"
      ? {
          text: "🟢 实时免费接口",
          cls: "border-emerald-200/80 bg-emerald-50/80 text-emerald-700",
        }
      : sourceMode === "sqlite_cache"
      ? {
          text: "📦 SQLite 本地缓存",
          cls: "border-[#E5E7EB] bg-[#F9FAFB] text-[#374151]",
        }
      : {
          text: activeSeed ? "免费联想模式" : "等待拉取真实数据",
          cls: "border-[#E5E7EB] bg-[#F9FAFB] text-[#6B7280]",
        };

  return (
    <section className="rounded-2xl border border-[#E5E7EB] bg-white">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          className="flex items-center gap-3 text-left cursor-pointer"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] text-[#111827]">
            <Radar className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[15px] font-semibold tracking-tight text-[#111827]">
                英德选品灵感与前瞻周期雷达
              </h2>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${sourceBadge.cls}`}
              >
                {sourceBadge.text}
              </span>
              <span className="rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-0.5 text-[11px] font-medium text-[#374151] tabular-nums">
                池内 {allItems.length} 条
                {radarMode === "forward" && aiPoolCount > 0
                  ? ` · AI沉淀 ${aiPoolCount}`
                  : ""}
              </span>
              {radarMode === "realtime" && activeSeed && (
                <span className="rounded-full border border-[#E5E7EB] bg-[#F3F4F6] px-2.5 py-0.5 text-[11px] font-medium text-[#374151]">
                  种子词：{activeSeed}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[#6B7280]">
              {sourceSummary ||
                "支持提前 3–6 个月海运前瞻布局（内置周期图谱 + 多模型 AI 推演）及实时热词常青品筛选"}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-2.5">
          {fetchedAtLabel && (
            <span
              className={`hidden items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium tabular-nums md:inline-flex ${
                dataFreshness === "live"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : "border-[#E5E7EB] bg-[#F9FAFB] text-[#4B5563]"
              }`}
            >
              {dataFreshness === "live"
                ? `🟢 实时接口抓取 · 更新于 ${fetchedAtLabel}`
                : `📦 本地缓存数据 · 抓取于 ${fetchedAtLabel}`}
            </span>
          )}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading || aiForecasting}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] hover:text-[#111827] transition disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-[#6B7280] ${
                loading ? "animate-spin" : ""
              }`}
            />
            <span>{radarMode === "forward" ? "🔄 刷新本地灵感池" : "🔄 手动更新数据"}</span>
          </button>

          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1.5 text-xs font-medium text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
          >
            <span>{collapsed ? "展开" : "收起"}</span>
            {collapsed ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Body */}
      {!collapsed && (
        <div className="border-t border-[#E5E7EB] px-6 py-5 space-y-5">
          {/* Row 0: Dual-Mode Switcher (Forward Ocean-Freight Layout vs Realtime Evergreen Hot Search) */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="inline-flex flex-wrap rounded-2xl border border-[#E5E7EB] bg-[#F3F4F6] p-1 gap-1">
              <button
                type="button"
                onClick={() => handleSwitchMode("forward")}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition cursor-pointer ${
                  radarMode === "forward"
                    ? "bg-[#111827] text-white"
                    : "text-[#4B5563] hover:text-[#111827]"
                }`}
              >
                <Ship className="h-3.5 w-3.5" />
                <span>前瞻布局模式（提前 3–6 个月海运窗口）</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                    radarMode === "forward"
                      ? "bg-[#0071E3] text-white"
                      : "bg-white text-[#0071E3] border border-[#BFDBFE]"
                  }`}
                >
                  推荐
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleSwitchMode("realtime")}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition cursor-pointer ${
                  radarMode === "realtime"
                    ? "bg-white text-[#111827] border border-[#E5E7EB]"
                    : "border border-transparent text-[#6B7280] hover:text-[#111827]"
                }`}
              >
                <Flame className="h-3.5 w-3.5" />
                <span>实时热搜模式（适合全年常青品）</span>
              </button>
            </div>

            {/* Market Switcher (shared across both modes) */}
            <div className="inline-flex rounded-xl border border-[#E5E7EB] bg-[#F3F4F6] p-0.5 self-start lg:self-auto">
              {MARKET_OPTIONS.map((opt) => {
                const active = market === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setMarket(opt.value)}
                    className={`rounded-[10px] px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                      active
                        ? "bg-white text-[#111827] border border-[#E5E7EB]"
                        : "border border-transparent text-[#6B7280] hover:text-[#111827]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Mode A: Forward Ocean-Freight Layout Panel (+3 to +6 Months + AI Forecast CTA) */}
          {radarMode === "forward" ? (
            <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 space-y-3">
              <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                      <CalendarClock className="h-4 w-4 text-[#0071E3]" />
                      <span>{forwardWindow.bannerSummary}</span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                        forwardWindow.isUrgentShipping
                          ? "border-amber-200 bg-amber-50 text-amber-800"
                          : "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3]"
                      }`}
                    >
                      {forwardWindow.isUrgentShipping && (
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                      )}
                      <span>{forwardWindow.recommendedShipLabel}</span>
                    </span>
                  </div>
                  <p className="text-[11.5px] leading-relaxed text-[#6B7280]">
                    海运头程 + 上架测款通常需要 60–90 天。系统已按今日日期自动跳过当前已入尾声的季节品，聚焦 3–6 个月后即将爆发的英德气候与节日品类。
                  </p>
                </div>

                {/* AI Engine Status + Forecast Trigger */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      window.dispatchEvent(
                        new CustomEvent("erp-open-api-settings")
                      )
                    }
                    title="点击切换 Gemini / ChatGPT / 自定义 OpenAI 兼容模型"
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[11.5px] font-medium transition cursor-pointer ${
                      aiConfig.configured
                        ? "border-emerald-200 bg-emerald-50/80 text-emerald-800 hover:bg-emerald-100/70"
                        : "border-[#E5E7EB] bg-white text-[#4B5563] hover:border-[#111827] hover:text-[#111827]"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        aiConfig.configured ? "bg-emerald-500" : "bg-[#9CA3AF]"
                      }`}
                    />
                    <span>
                      {aiConfig.configured
                        ? `${aiConfig.providerLabel} · ${aiConfig.model}`
                        : "内置周期知识库 · 配置 AI"}
                    </span>
                    <SlidersHorizontal className="h-3 w-3 opacity-60" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleRunAiForecast("seasonal")}
                    disabled={aiForecasting || loading}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071E3] px-4 py-2 text-xs font-medium text-white hover:bg-[#0077ED] transition disabled:opacity-60 cursor-pointer"
                  >
                    {aiForecasting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {aiForecasting
                        ? `正在推演${
                            market === "UK"
                              ? "英国站"
                              : market === "DE"
                              ? "德国站"
                              : "英德双站"
                          } ${forwardWindow.windowLabel} 潜力品...`
                        : market === "UK"
                        ? "✨ 消耗 AI 分析 · 推演英国站"
                        : market === "DE"
                        ? "✨ 消耗 AI 分析 · 推演德国站"
                        : "✨ 消耗 AI 分析 · AI 周期推演"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleRunAiForecast("micro_innovation")}
                    disabled={aiForecasting || loading}
                    title="手动消耗 AI 分析：挖掘北美众筹验证的可折叠/可嵌套/免打孔/模块化收纳物理微创新，自动附带欧盟/英国外观专利排查提醒"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 hover:bg-amber-100/80 transition disabled:opacity-60 cursor-pointer"
                  >
                    <Lightbulb className="h-3.5 w-3.5 text-amber-600" />
                    <span>✨ 消耗 AI 分析 · 结构微创新</span>
                  </button>
                </div>
              </div>

              {/* Target Sales Month Window Switcher + Local SQLite Origin Filter (Zero API Burn) */}
              <div className="flex flex-col gap-2.5 border-t border-[#E5E7EB] pt-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-[#6B7280] mr-1">
                    目标销售月份：
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTargetWindowKey("auto");
                      setOriginFilter("ALL");
                    }}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                      targetWindowKey === "auto"
                        ? "border-[#111827] bg-[#111827] text-white"
                        : "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F3F4F6]"
                    }`}
                  >
                    自动海运窗口 ({autoForwardWindow.shortRangeLabel})
                  </button>
                  {FORWARD_WINDOW_PRESETS.map((preset) => {
                    const active = targetWindowKey === preset.key;
                    return (
                      <button
                        key={preset.key}
                        type="button"
                        title={preset.label}
                        onClick={() => {
                          setTargetWindowKey(preset.key);
                          setOriginFilter("ALL");
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                          active
                            ? "border-[#111827] bg-[#111827] text-white"
                            : "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F3F4F6]"
                        }`}
                      >
                        {preset.shortLabel}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                  <button
                    type="button"
                    onClick={() => setOriginFilter("ALL")}
                    className={`rounded-lg border px-2 py-1 font-medium transition cursor-pointer ${
                      originFilter === "ALL"
                        ? "border-[#111827] bg-white text-[#111827]"
                        : "border-transparent text-[#6B7280] hover:text-[#111827]"
                    }`}
                  >
                    全部 ({allItems.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOriginFilter("AI")}
                    className={`rounded-lg border px-2 py-1 font-medium transition cursor-pointer ${
                      originFilter === "AI"
                        ? "border-[#0071E3] bg-[#F0F7FF] text-[#0071E3]"
                        : "border-transparent text-[#6B7280] hover:text-[#111827]"
                    }`}
                  >
                    ✨ AI 沉淀 ({aiPoolCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOriginFilter("BUILTIN")}
                    className={`rounded-lg border px-2 py-1 font-medium transition cursor-pointer ${
                      originFilter === "BUILTIN"
                        ? "border-[#111827] bg-white text-[#111827]"
                        : "border-transparent text-[#6B7280] hover:text-[#111827]"
                    }`}
                  >
                    内置周期库 ({builtinCount})
                  </button>
                  {totalStoredCount > 0 && (
                    <span className="ml-1 text-[10.5px] text-[#9CA3AF]">
                      本地库总沉淀 {totalStoredCount} 条
                    </span>
                  )}
                </div>
              </div>

              {aiNotice && (
                <div className="rounded-xl border border-[#BFDBFE]/80 bg-white px-3.5 py-2.5 text-xs text-[#374151] leading-relaxed">
                  {aiNotice}
                </div>
              )}
            </div>
          ) : (
            /* Mode B: Realtime Hot Search & Evergreen Filter + Seed Keyword Expansion */
            <div className="space-y-3">
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 space-y-3">
                <form
                  onSubmit={handleSeedSubmit}
                  className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
                >
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
                    <input
                      type="text"
                      value={seedInput}
                      onChange={(e) => setSeedInput(e.target.value)}
                      placeholder="种子词实时拓展：输入生活痛点/场景或常青品类词（如 收纳、厨房小工具、露营、宠物、air fryer）直连英德搜索联想..."
                      className="w-full rounded-xl border border-[#E5E7EB] bg-white py-2 pl-9 pr-8 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:outline-none"
                    />
                    {seedInput && (
                      <button
                        type="button"
                        onClick={handleClearSeed}
                        title="清空种子词，返回热词模式"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#9CA3AF] hover:text-[#111827] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition disabled:opacity-60 cursor-pointer"
                  >
                    <span>免费联想裂变</span>
                  </button>

                  <button
                    type="button"
                    disabled={loading || !seedInput.trim()}
                    onClick={() => {
                      const trimmed = seedInput.trim();
                      if (!trimmed) return;
                      setActiveSeed(trimmed);
                      void fetchKeywordExpand({
                        seed: trimmed,
                        batch: 0,
                        append: false,
                        manualAi: true,
                      });
                    }}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0071E3] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0077ED] transition disabled:opacity-60 cursor-pointer"
                  >
                    {loading && activeSeed ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>✨ 消耗 AI 分析 · 智能拓词</span>
                  </button>
                </form>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-medium text-[#6B7280]">
                    常用常青类目快筛：
                  </span>
                  {QUICK_SEED_TAGS.map((tag) => {
                    const isSelected = activeSeed === tag;
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => handleQuickTagClick(tag)}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                          isSelected
                            ? "border-[#111827] bg-[#111827] text-white"
                            : "border-[#E5E7EB] bg-white text-[#374151] hover:border-[#D1D5DB] hover:bg-[#F3F4F6]"
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                  <span className="ml-auto inline-flex items-center gap-2">
                    <span className="text-[11px] text-[#6B7280]">
                      {aiConfig.configured
                        ? `✨ 拓词引擎：${aiConfig.providerLabel} · ${aiConfig.model}（自动沉淀入库）`
                        : "当前使用亚马逊/谷歌联想（配置 AI Key 可升级智能拓词）"}
                    </span>
                    {activeSeed && (
                      <button
                        type="button"
                        onClick={handleClearSeed}
                        className="text-[11px] font-medium text-[#111827] underline hover:opacity-75 cursor-pointer"
                      >
                        返回全景模式
                      </button>
                    )}
                  </span>
                </div>

                {aiNotice && (
                  <div className="rounded-xl border border-[#BFDBFE]/80 bg-white px-3.5 py-2.5 text-xs text-[#374151] leading-relaxed">
                    {aiNotice}
                  </div>
                )}
              </div>

              {/* Realtime secondary filter row: Category + Evergreen Toggle + Time Window */}
              <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
                <div className="flex flex-wrap items-center gap-2.5">
                  <CustomSelect<RadarCategory>
                    ariaLabel="领域过滤"
                    size="sm"
                    prefix="领域："
                    showPrefixAlways
                    unfilteredValue="ALL"
                    value={category}
                    onChange={handleCategoryChange}
                    options={(
                      Object.keys(RADAR_CATEGORY_LABELS) as RadarCategory[]
                    ).map((key) => ({
                      value: key,
                      label: RADAR_CATEGORY_LABELS[key],
                      dotClassName:
                        key === "ALL" ? "bg-[#9CA3AF]" : "bg-[#111827]",
                    }))}
                    menuClassName="min-w-[180px]"
                  />

                  <button
                    type="button"
                    onClick={() => setEvergreenOnly((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                      evergreenOnly
                        ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                        : "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F3F4F6]"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        evergreenOnly ? "bg-emerald-600" : "bg-[#9CA3AF]"
                      }`}
                    />
                    <span>
                      仅看全年常青品（{evergreenCountInRealtime} 词）
                    </span>
                  </button>
                </div>

                {!activeSeed && (
                  <div className="inline-flex flex-wrap rounded-xl border border-[#E5E7EB] bg-[#F3F4F6] p-0.5">
                    {RADAR_WINDOW_OPTIONS.map((opt) => {
                      const active = timeWindow === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          title={opt.desc}
                          onClick={() => setTimeWindow(opt.value)}
                          className={`rounded-[10px] px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                            active
                              ? "bg-white text-[#111827] border border-[#E5E7EB]"
                              : "border border-transparent text-[#6B7280] hover:text-[#111827]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Zero-Key Official Tools: Google Trends Daily RSS + Amazon a-z Deep Suggest + EU Brand Accessories */}
          <RadarKeywordTools
            market={market}
            radarMode={radarMode}
            onFillSeed={(seed) => {
              setRadarMode("realtime");
              setSeedInput(seed);
              setActiveSeed(seed);
              setExpandBatch(0);
            }}
            onQuickAdoptKeyword={async (p) => {
              const payload = {
                name: p.name,
                imageUrl: "",
                targetSite: p.targetSite,
                status: "RESEARCHING",
                dataOrigin: "站外雷达",
                fbaSizeTier: "",
                ukKeyword: p.ukKeyword,
                deKeyword: p.deKeyword,
                trendStatus: "STEADY",
                peakMonths: "全年平稳",
                daysToPeak: null,
                offsiteSources: [],
                offsiteMaxPriceGbp: p.ukSuggestedPrice ?? null,
                offsiteMaxPriceEur: p.deSuggestedPrice ?? null,
                offsiteNotes: p.sellingPoint || "",
                painPoints: p.sellingPoint || "",
                competitors: [],
                purchasePriceRmb: 20,
                packagingCostRmb: 2.5,
                lengthCm: 22,
                widthCm: 14,
                heightCm: 6,
                weightG: 320,
                shippingRateRmbPerKg: 18,
                ukTargetPriceGbp: p.ukSuggestedPrice ?? 15.99,
                ukExchangeRate: 9.2,
                deTargetPriceEur: p.deSuggestedPrice ?? 17.99,
                deExchangeRate: 7.8,
                commissionRate: 15,
                ukFbaFeeGbp: 3.05,
                deFbaFeeEur: 3.75,
                fbaFeeAutoSync: true,
                adRate: 12,
                attrHasBattery: false,
                attrFoodOrChild: false,
                attrHasBrandOrDesign: false,
                patentChecked: false,
                ukcaChecked: false,
                ceEprChecked: false,
              };
              const res = await fetch("/api/research", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
              });
              if (res.ok) {
                const json = await res.json();
                if (json?.item) onAdopted(json.item as SerializedResearch);
              }
            }}
          />

          {/* Dual-Column Interactive Analytics Board (Synchronized with active market UK / DE / UK_DE) */}
          {!loading && allItems.length > 0 && (
            <RadarAnalyticsBoard
              allItems={allItems}
              market={market}
              selectedCategory={category}
              selectedTermId={selectedTermId}
              dataFreshness={dataFreshness}
              fetchedAtLabel={fetchedAtLabel}
              onManualRefresh={handleRefresh}
              onSelectCategory={handleCategoryChange}
              onSelectTerm={handleSelectTermFromBoard}
              onClearSelectedTerm={() => setSelectedTermId(null)}
            />
          )}

          {/* Error Notice */}
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50/70 px-4 py-3 text-xs text-red-700">
              {error}
            </div>
          )}

          {/* Selected Term Active Banner */}
          {selectedCard && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#BFDBFE] bg-[#F0F7FF] px-4 py-2.5 text-xs text-[#0071E3]">
              <span>
                已定位词条：
                <strong className="ml-1 font-semibold">
                  {selectedCard.term}
                </strong>{" "}
                （{selectedCard.zhTitle}）—— 已置顶高亮下方对应选品卡片，可直接点击「+ 纳入调研」
              </span>
              <button
                type="button"
                onClick={() => setSelectedTermId(null)}
                className="font-medium underline hover:opacity-80 cursor-pointer"
              >
                取消定位
              </button>
            </div>
          )}

          {/* Bottom 3-Column Product Inspiration Card Grid */}
          {loading || aiForecasting ? (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <div
                  key={n}
                  className="h-64 animate-pulse rounded-2xl border border-[#E5E7EB] bg-[#F9FAFB] p-5"
                />
              ))}
            </div>
          ) : visibleCards.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-6 py-10 text-center space-y-3">
              <p className="text-sm font-medium text-[#111827]">
                {allItems.length === 0
                  ? radarMode === "forward"
                    ? "本地前瞻灵感池当前为空（已彻底清除所有演示假数据）"
                    : "当前暂无真实热词数据"
                  : "当前筛选条件下暂无匹配词条"}
              </p>
              <p className="text-xs text-[#6B7280]">
                {allItems.length === 0
                  ? radarMode === "forward"
                    ? "可点击上方「✨ 消耗 AI 分析 · AI 周期推演」手动生成并沉淀至 SQLite，或切换至「实时热搜模式」零成本拉取 Google RSS 与亚马逊官方联想词。"
                    : "系统绝不填充假数字。点击下方按钮立即从 Google Trends 官方 RSS 与 Amazon 英德官方联想接口抓取真实数据并缓存入 SQLite。"
                  : "请尝试取消「仅看全年常青品」或切换「全部领域」。"}
              </p>
              {allItems.length === 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (radarMode === "forward") {
                        setRadarMode("realtime");
                        void fetchTrendingMode({ forceRefresh: true });
                      } else {
                        void fetchTrendingMode({ forceRefresh: true });
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2 text-xs font-medium text-white hover:bg-[#374151] cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>立即从免费接口获取真实数据</span>
                  </button>
                  {radarMode === "forward" && (
                    <button
                      type="button"
                      onClick={() => void handleRunAiForecast("seasonal")}
                      disabled={aiForecasting}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071E3] px-4 py-2 text-xs font-medium text-white hover:bg-[#0077ED] cursor-pointer disabled:opacity-60"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>✨ 消耗 AI 分析 · 生成前瞻选品</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              <div
                ref={cardGridRef}
                className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
              >
                {visibleCards.map((card) => {
                  const isFocused = selectedTermId === card.id;
                  const displayTerm =
                    market === "UK"
                      ? card.ukTerm || card.term
                      : market === "DE"
                      ? card.deTerm || card.term
                      : card.term;
                  const displayHeat =
                    market === "UK"
                      ? card.ukHeatIndex
                      : market === "DE"
                      ? card.deHeatIndex
                      : card.heatIndex;
                  const heatLabel =
                    market === "UK"
                      ? `UK 热度 ${displayHeat} / 100`
                      : market === "DE"
                      ? `DE 热度 ${displayHeat} / 100`
                      : `双站热度 ${displayHeat} / 100`;
                  const cycleMeta = buildCardCycleMeta(
                    {
                      cycleType: card.cycleType,
                      targetSalesMonths: card.targetSalesMonths,
                      peakMonths: card.peakMonths,
                      trendStatus: card.trendStatus,
                    },
                    liveNow
                  );

                  return (
                    <article
                      key={card.id}
                      id={`radar-card-${card.id}`}
                      className={`flex flex-col justify-between rounded-2xl border p-5 transition ${
                        isFocused
                          ? "border-[#0071E3] bg-[#F0F7FF]/40 ring-2 ring-[#0071E3]/20"
                          : "border-[#E5E7EB] bg-[#F9FAFB]/70 hover:border-[#D1D5DB]"
                      }`}
                    >
                      <div>
                        {/* Card Top Row: Site + Category + Volume/Surge */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <SiteBadge site={market} />
                            <span className="rounded-md border border-[#E5E7EB] bg-white px-2 py-0.5 text-[11px] text-[#6B7280]">
                              {RADAR_CATEGORY_LABELS[card.category]}
                            </span>
                          </div>
                          <span className="shrink-0 rounded-full border border-emerald-200/80 bg-emerald-50/80 px-2 py-0.5 text-[11px] font-medium text-emerald-700 tabular-nums">
                            {card.volumeLabel} · {card.surgeLabel}
                          </span>
                        </div>

                        {/* Lifecycle Attribute Badge + Understated Origin Attribution Badge */}
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium ${
                              cycleMeta.cycleType === "EVERGREEN"
                                ? "border-emerald-200/80 bg-emerald-50/70 text-emerald-800"
                                : cycleMeta.isUrgentShipping
                                ? "border-amber-200 bg-amber-50/90 text-amber-800"
                                : "border-[#BFDBFE]/90 bg-[#F0F7FF] text-[#0071E3]"
                            }`}
                          >
                            {cycleMeta.isUrgentShipping ? (
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                            ) : (
                              <Ship className="h-3 w-3 shrink-0" />
                            )}
                            <span>{cycleMeta.cycleBadge}</span>
                          </span>
                          {card.originBadge && (
                            <span
                              title={
                                card.originModel
                                  ? `来源：${card.originBadge} (${card.originModel})`
                                  : `来源：${card.originBadge}`
                              }
                              className={`inline-flex items-center rounded-lg border px-2 py-1 text-[10.5px] font-medium ${
                                card.originType === "gemini" ||
                                card.originType === "openai" ||
                                card.originType === "custom"
                                  ? "border-[#E5E7EB] bg-[#111827] text-white"
                                  : "border-emerald-200 bg-emerald-50 text-emerald-800"
                              }`}
                            >
                              {card.originBadge}
                            </span>
                          )}
                          {(card.fetchedAt || fetchedAtLabel) && (
                            <span className="inline-flex items-center rounded-lg border border-[#E5E7EB] bg-white px-2 py-1 text-[10px] font-medium text-[#6B7280] tabular-nums">
                              {(card.dataFreshness || dataFreshness) === "live"
                                ? `🟢 实时抓取 · ${card.fetchedAt || fetchedAtLabel}`
                                : `📦 本地缓存 · ${card.fetchedAt || fetchedAtLabel}`}
                            </span>
                          )}
                        </div>

                        {/* Term & Bilingual Title (Chinese primary + subtle original subtitle when toggle ON) */}
                        <div className="mt-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <IntentMicroBadge
                              intent={card.termIntent}
                              compact={false}
                            />
                            {bilingualEnabled && card.zhTitle ? (
                              <h3
                                className="text-[14px] font-semibold leading-snug text-[#111827] line-clamp-1"
                                title={card.zhTitle}
                              >
                                {card.zhTitle}
                              </h3>
                            ) : (
                              <h3
                                className="text-[14px] font-semibold leading-snug text-[#111827] line-clamp-1"
                                title={displayTerm}
                              >
                                {displayTerm}
                              </h3>
                            )}
                          </div>
                          {bilingualEnabled && card.zhTitle && (
                            <p
                              className="mt-1 truncate text-xs text-[#6B7280]"
                              title={displayTerm}
                            >
                              {displayTerm}
                            </p>
                          )}
                        </div>

                        {/* Heat Progress Bar */}
                        <div className="mt-3">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-[#6B7280] truncate pr-2">
                              {card.sourceLabel}
                            </span>
                            <span className="font-semibold text-[#111827] tabular-nums shrink-0">
                              {heatLabel}
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                isFocused ? "bg-[#0071E3]" : "bg-[#111827]"
                              }`}
                              style={{ width: `${displayHeat}%` }}
                            />
                          </div>
                        </div>

                        {/* Historical Demand Rise Logic (Forward Layout & AI Forecast) */}
                        {card.historicalRiseLogic && (
                          <div className="mt-3 rounded-xl border border-[#E5E7EB] bg-white px-3 py-2.5 text-[11px] leading-relaxed text-[#4B5563]">
                            <span className="font-semibold text-[#111827]">
                              历史上升逻辑：
                            </span>
                            {card.historicalRiseLogic}
                          </div>
                        )}

                        {/* Derived Recommended Products */}
                        <div className="mt-3.5">
                          <div className="mb-2 text-[11px] font-medium text-[#6B7280]">
                            基于该搜索需求衍生的可售选品建议（
                            {card.recommendedProducts.length} 款）
                          </div>
                          <div className="space-y-2.5">
                            {card.recommendedProducts.map((prod) => {
                              const key = `${card.id}:${prod.id}`;
                              const isAdopting = adoptingKey === key;
                              const createdId = adoptedMap[key];
                              const alreadyInPool =
                                Boolean(createdId) ||
                                existingNames.has(prod.name);

                              return (
                                <div
                                  key={prod.id}
                                  className="w-full rounded-xl border border-[#E5E7EB] bg-white p-3.5"
                                >
                                  <div className="w-full space-y-1.5">
                                    <div className="w-full">
                                      <BilingualText
                                        text={prod.name}
                                        lang={market === "DE" ? "de" : "en"}
                                        primaryClassName="text-[13px] font-semibold text-[#111827] leading-snug"
                                        originalClassName="mt-0.5 text-[10.5px] text-[#9CA3AF]"
                                      />
                                    </div>
                                    <p className="w-full text-[11.5px] leading-relaxed text-[#374151]">
                                      <span className="font-medium text-[#111827]">
                                        购买逻辑：
                                      </span>
                                      {prod.buyingReason}
                                    </p>
                                    <p className="w-full text-[11.5px] leading-relaxed text-[#6B7280]">
                                      <span className="font-medium text-[#9CA3AF]">
                                        切入卖点：
                                      </span>
                                      {prod.sellingPoint}
                                    </p>
                                    <div className="w-full pt-0.5 flex flex-wrap items-center gap-2 text-[11.5px] font-medium text-[#374151] tabular-nums">
                                      {market === "UK" ? (
                                        <span className="inline-flex items-center rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 font-semibold text-[#111827]">
                                          英国参考价 {prod.ukPriceRange}
                                        </span>
                                      ) : market === "DE" ? (
                                        <span className="inline-flex items-center rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 font-semibold text-[#111827]">
                                          德国参考价 {prod.dePriceRange}
                                        </span>
                                      ) : (
                                        <>
                                          <span className="inline-flex items-center rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 text-[#111827]">
                                            UK {prod.ukPriceRange}
                                          </span>
                                          <span className="inline-flex items-center rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 text-[#111827]">
                                            DE {prod.dePriceRange}
                                          </span>
                                        </>
                                      )}
                                    </div>
                                  </div>

                                  <div className="border-t border-slate-100 pt-3 mt-3 flex items-center justify-between gap-2">
                                    <a
                                      href={build1688SearchUrl(prod.name)}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title={`在 1688 搜索货源：${prod.name}`}
                                      className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-1.5 text-[11.5px] font-medium text-[#4B5563] hover:border-[#D1D5DB] hover:bg-[#F3F4F6] hover:text-[#111827] transition"
                                    >
                                      <span>1688 搜货源</span>
                                      <ArrowUpRight className="h-3.5 w-3.5" />
                                    </a>

                                    {createdId ? (
                                      <Link
                                        href={`/research/${createdId}`}
                                        className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50/80 px-3 py-1.5 text-[11.5px] font-medium text-emerald-700 hover:bg-emerald-100/70 transition"
                                      >
                                        <Check className="h-3.5 w-3.5" />
                                        <span>进入工作台</span>
                                        <ArrowUpRight className="h-3.5 w-3.5" />
                                      </Link>
                                    ) : alreadyInPool ? (
                                      <span className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-1.5 text-[11.5px] font-medium text-[#6B7280]">
                                        <Check className="h-3.5 w-3.5" />
                                        <span>已在池中</span>
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        disabled={Boolean(adoptingKey)}
                                        onClick={() =>
                                          void handleAdoptProduct(card, prod)
                                        }
                                        className="inline-flex items-center gap-1 rounded-full bg-[#111827] px-3.5 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#374151] transition disabled:opacity-50 cursor-pointer"
                                      >
                                        {isAdopting ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                          <Plus className="h-3.5 w-3.5" />
                                        )}
                                        <span>纳入调研</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Bottom Batch / Load More Controls */}
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                {radarMode === "forward" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleRunAiForecast()}
                      disabled={loading || aiForecasting}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071E3] px-4 py-2 text-xs font-medium text-white hover:bg-[#0077ED] transition disabled:opacity-50 cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>AI 追加推演更多新品入库</span>
                    </button>
                    {visibleCards.length < filteredCards.length && (
                      <button
                        type="button"
                        onClick={handleLoadMore}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>
                          展开全部（当前 {visibleCards.length} / {filteredCards.length} 条）
                        </span>
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleRotateBatch}
                      disabled={loading || loadingMore}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-4 py-2 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition disabled:opacity-50 cursor-pointer"
                    >
                      <Shuffle className="h-3.5 w-3.5 text-[#6B7280]" />
                      <span>换一批实时灵感</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleLoadMore}
                      disabled={loading || loadingMore}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2 text-xs font-medium text-white hover:bg-[#374151] transition disabled:opacity-50 cursor-pointer"
                    >
                      {loadingMore ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {loadingMore
                          ? "正在裂变更多细分词..."
                          : `加载更多（当前卡片 ${visibleCards.length} / 池内 ${filteredCards.length} 条）`}
                      </span>
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
