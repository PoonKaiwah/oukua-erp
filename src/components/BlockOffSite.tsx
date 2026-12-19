"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ExternalLink,
  Upload,
  Sparkles,
  Loader2,
  Download,
  SlidersHorizontal,
  RefreshCw,
  Check,
  Minus,
  Radar,
  TrendingUp,
  ArrowRightLeft,
  Globe,
  Target,
} from "lucide-react";
import {
  OFFSITE_SOURCE_OPTIONS,
  TREND_LABELS,
  type ResearchFormInput,
  type TrendStatus,
} from "@/lib/evaluation";
import {
  generateSampleGoogleTrendsCsv,
  parseGoogleTrendsCsv,
  type TrendDataset,
} from "@/lib/trends";
import {
  getCompetitorPriceDistributionBySite,
  parseOffsiteNotesToStructured,
  type OffsiteSignalResult,
  type OffsiteSourceName,
  type PriceDistributionStats,
  type ProbeMethodLabel,
  type SourceProbeDetail,
} from "@/lib/offsite-insights-shared";
import {
  calculateDaysToPeak,
  inferSeasonality,
} from "@/lib/seasonality";
import { TrendLineChart } from "./TrendLineChart";
import { NumberInput } from "./NumberInput";
import type { SettingsStatus } from "./ApiSettingsModal";
import {
  useBilingualTranslations,
  useTranslationContext,
} from "./TranslationProvider";

interface Props {
  researchId?: string | null;
  form: ResearchFormInput;
  onChange: <K extends keyof ResearchFormInput>(
    key: K,
    value: ResearchFormInput[K]
  ) => void;
  onApplyTrendDataset: (
    patch: Partial<ResearchFormInput>,
    syncMessage?: string
  ) => void;
  onApplyOffsiteSignals: (
    patch: Partial<ResearchFormInput>,
    syncMessage?: string,
    alreadyPersisted?: boolean
  ) => void;
}

const TREND_CYCLE_HINTS: Record<TrendStatus, string> = {
  RISING: "需求扩张",
  STEADY: "常青刚需",
  SEASONAL: "周期窗口",
  DECLINING: "萎缩风险",
};

export function BlockOffSite({
  researchId,
  form,
  onChange,
  onApplyTrendDataset,
  onApplyOffsiteSignals,
}: Props) {
  const trendsCsvRef = useRef<HTMLInputElement>(null);
  const lastProbedKeywordsRef = useRef<string>(
    `${form.ukKeyword.trim()}||${form.deKeyword.trim()}`
  );
  const lastPeakMonthsRef = useRef<string>(form.peakMonths.trim());
  const seasonalityInitDoneRef = useRef(false);

  const [fetchingSerp, setFetchingSerp] = useState(false);
  const [detectingSignals, setDetectingSignals] = useState(false);
  const [editingEurPrice, setEditingEurPrice] = useState(false);
  const [liveNow, setLiveNow] = useState<Date>(() => new Date());
  const [probeDetails, setProbeDetails] = useState<SourceProbeDetail[]>([]);

  // Live runtime clock
  useEffect(() => {
    setLiveNow(new Date());
    const onFocus = () => setLiveNow(new Date());
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
    };
  }, []);
  const [liveGbpStats, setLiveGbpStats] =
    useState<PriceDistributionStats | null>(null);
  const [liveEurStats, setLiveEurStats] =
    useState<PriceDistributionStats | null>(null);
  const [seasonalityHint, setSeasonalityHint] = useState<string | null>(null);
  const [signalNotice, setSignalNotice] = useState<{
    type: "success" | "info" | "error";
    text: string;
  } | null>(null);
  const [trendNotice, setTrendNotice] = useState<{
    type: "success" | "info" | "error";
    text: string;
    showConfigLink?: boolean;
  } | null>(null);
  const [checkingUsTrend, setCheckingUsTrend] = useState(false);
  const [usCheckNotice, setUsCheckNotice] = useState<string | null>(null);

  const ukKw = form.ukKeyword.trim();
  const deKw = form.deKeyword.trim();
  const { bilingualEnabled, getTranslation } = useTranslationContext();
  useBilingualTranslations(ukKw ? [ukKw] : [], "en");
  useBilingualTranslations(deKw ? [deKw] : [], "de");
  const ukKwZh = ukKw ? getTranslation(ukKw) : null;
  const deKwZh = deKw ? getTranslation(deKw) : null;

  const quickLinks: Array<{
    label: string;
    href: string;
    enabled: boolean;
    hint: string;
  }> = [
    {
      label: "Google Trends (UK · 5年)",
      href: `https://trends.google.com/trends/explore?date=today%205-y&geo=GB&q=${encodeURIComponent(
        ukKw
      )}`,
      enabled: Boolean(ukKw),
      hint: "需先填写英国站核心词",
    },
    {
      label: "Google Trends (DE · 5年)",
      href: `https://trends.google.com/trends/explore?date=today%205-y&geo=DE&q=${encodeURIComponent(
        deKw
      )}`,
      enabled: Boolean(deKw),
      hint: "需先填写德国站核心词",
    },
    {
      label: "idealo.de 德国比价",
      href: `https://www.idealo.de/preisvergleich/MainSearchProductCategory.html?q=${encodeURIComponent(
        deKw
      )}`,
      enabled: Boolean(deKw),
      hint: "需先填写德国站核心词",
    },
    {
      label: "mydealz.de 德国社区",
      href: `https://www.mydealz.de/search?q=${encodeURIComponent(deKw)}`,
      enabled: Boolean(deKw),
      hint: "需先填写德国站核心词",
    },
    {
      label: "HotUKDeals 英国社区",
      href: `https://www.hotukdeals.com/search?q=${encodeURIComponent(ukKw)}`,
      enabled: Boolean(ukKw),
      hint: "需先填写英国站核心词",
    },
  ];

  // Parse stored offsiteNotes into 4 read-only structured insight sections
  const structuredInsights = useMemo(
    () =>
      parseOffsiteNotesToStructured(form.offsiteNotes, {
        name: form.name,
        ukKeyword: form.ukKeyword,
        deKeyword: form.deKeyword,
        trendStatus: form.trendStatus,
        peakMonths: form.peakMonths,
        offsiteSources: form.offsiteSources,
        offsiteMaxPriceGbp: form.offsiteMaxPriceGbp,
        offsiteMaxPriceEur: form.offsiteMaxPriceEur,
        competitors: form.competitors,
      }),
    [
      form.offsiteNotes,
      form.name,
      form.ukKeyword,
      form.deKeyword,
      form.trendStatus,
      form.peakMonths,
      form.offsiteSources,
      form.offsiteMaxPriceGbp,
      form.offsiteMaxPriceEur,
      form.competitors,
    ]
  );

  const probeBySource = useMemo(() => {
    const map = new Map<string, SourceProbeDetail>();
    for (const p of probeDetails) {
      map.set(p.source, p);
    }
    return map;
  }, [probeDetails]);

  // Live seasonality preview from current peakMonths text & real runtime Date
  const liveSeasonCalc = useMemo(
    () => calculateDaysToPeak(form.peakMonths, liveNow),
    [form.peakMonths, liveNow]
  );

  // One-time auto-inference on load when peakMonths is empty (or daysToPeak missing for non-steady range)
  useEffect(() => {
    if (seasonalityInitDoneRef.current) return;
    const hasSeedText = Boolean(
      form.name.trim() ||
        form.ukKeyword.trim() ||
        form.deKeyword.trim() ||
        (form.trendData?.points?.length ?? 0) > 0
    );
    if (!hasSeedText && !form.peakMonths.trim()) return;

    seasonalityInitDoneRef.current = true;
    if (!form.peakMonths.trim()) {
      const inferred = inferSeasonality({
        trendPoints: form.trendData?.points,
        name: form.name,
        ukKeyword: form.ukKeyword,
        deKeyword: form.deKeyword,
      });
      lastPeakMonthsRef.current = inferred.peakMonths;
      onChange("peakMonths", inferred.peakMonths);
      onChange("daysToPeak", inferred.daysToPeak);
      setSeasonalityHint(`${inferred.reason} · ${inferred.statusText}`);
    } else {
      const calc = calculateDaysToPeak(form.peakMonths);
      if (form.daysToPeak === null && !calc.isSteadyAllYear && calc.daysToPeak !== null) {
        onChange("daysToPeak", calc.daysToPeak);
        setSeasonalityHint(`已按当前日期自动推算：${calc.statusText}`);
      }
    }
  }, [
    form.name,
    form.ukKeyword,
    form.deKeyword,
    form.peakMonths,
    form.daysToPeak,
    form.trendData,
    onChange,
  ]);

  const handleRecalculateSeasonality = () => {
    const inferred = inferSeasonality({
      trendPoints: form.trendData?.points,
      name: form.name,
      ukKeyword: form.ukKeyword,
      deKeyword: form.deKeyword,
    });
    lastPeakMonthsRef.current = inferred.peakMonths;
    onChange("peakMonths", inferred.peakMonths);
    onChange("daysToPeak", inferred.daysToPeak);
    setSeasonalityHint(`${inferred.reason} · ${inferred.statusText}`);
  };

  const handlePeakMonthsBlur = () => {
    const trimmed = form.peakMonths.trim();
    if (trimmed === lastPeakMonthsRef.current) return;
    lastPeakMonthsRef.current = trimmed;
    if (!trimmed) return;
    const calc = calculateDaysToPeak(trimmed);
    onChange("daysToPeak", calc.daysToPeak);
    setSeasonalityHint(`已按旺季「${trimmed}」与今日日期更新：${calc.statusText}`);
  };

  // Concrete UK & DE retail MEDIAN + AVERAGE + RANGE stats (excluding < £3 / < €3 accessory outliers)
  const ukCompStats = useMemo(
    () => getCompetitorPriceDistributionBySite(form.competitors, "UK"),
    [form.competitors]
  );
  const deCompStats = useMemo(
    () => getCompetitorPriceDistributionBySite(form.competitors, "DE"),
    [form.competitors]
  );

  const resolvedGbpPrice = useMemo(() => {
    const stats = liveGbpStats ?? structuredInsights.gbpPriceStats ?? null;
    if (stats && stats.median > 0) {
      return {
        median: stats.median,
        stats,
        source: structuredInsights.gbpPriceSource || "来自站外实测/竞品样本",
      };
    }
    if (
      form.offsiteMaxPriceGbp !== null &&
      Number.isFinite(Number(form.offsiteMaxPriceGbp)) &&
      Number(form.offsiteMaxPriceGbp) >= 3
    ) {
      const val = Number(form.offsiteMaxPriceGbp);
      return {
        median: val,
        stats: ukCompStats,
        source: structuredInsights.gbpPriceSource || "来自站外实测/参考价带",
      };
    }
    if (ukCompStats) {
      return {
        median: ukCompStats.median,
        stats: ukCompStats,
        source: `参考英国站内竞品样本（${ukCompStats.sampleCount} 款）`,
      };
    }
    if (form.ukTargetPriceGbp >= 3) {
      return {
        median: Number(form.ukTargetPriceGbp),
        stats: null,
        source: "参考英国预期售价",
      };
    }
    return {
      median: null as number | null,
      stats: null as PriceDistributionStats | null,
      source: "暂无英国参考价（请检测站外信号或录入英国竞品）",
    };
  }, [
    liveGbpStats,
    structuredInsights.gbpPriceStats,
    structuredInsights.gbpPriceSource,
    form.offsiteMaxPriceGbp,
    ukCompStats,
    form.ukTargetPriceGbp,
  ]);

  const resolvedEurPrice = useMemo(() => {
    const stats = liveEurStats ?? structuredInsights.eurPriceStats ?? null;
    if (stats && stats.median > 0) {
      return {
        median: stats.median,
        stats,
        source: structuredInsights.eurPriceSource || "来自站外实测/竞品样本",
      };
    }
    if (
      form.offsiteMaxPriceEur !== null &&
      Number.isFinite(Number(form.offsiteMaxPriceEur)) &&
      Number(form.offsiteMaxPriceEur) >= 3
    ) {
      const val = Number(form.offsiteMaxPriceEur);
      return {
        median: val,
        stats: deCompStats,
        source: structuredInsights.eurPriceSource || "来自站外实测/参考价带",
      };
    }
    if (deCompStats) {
      return {
        median: deCompStats.median,
        stats: deCompStats,
        source: `参考德国站内竞品样本（${deCompStats.sampleCount} 款）`,
      };
    }
    if (form.deTargetPriceEur >= 3) {
      return {
        median: Number(form.deTargetPriceEur),
        stats: null,
        source: "参考德国预期售价",
      };
    }
    return {
      median: null as number | null,
      stats: null as PriceDistributionStats | null,
      source: "暂无德国参考价（请检测站外信号或录入德国竞品）",
    };
  }, [
    liveEurStats,
    structuredInsights.eurPriceStats,
    structuredInsights.eurPriceSource,
    form.offsiteMaxPriceEur,
    deCompStats,
    form.deTargetPriceEur,
  ]);

  const runAutoOffsiteSignalDetection = async (opts?: {
    preserveRadarContext?: boolean;
    triggerLabel?: string;
    forceRefresh?: boolean;
  }) => {
    if (!ukKw && !deKw) {
      setSignalNotice({
        type: "info",
        text: "请先在上方填写至少一个英国站或德国站核心词，再自动探测站外信号。",
      });
      return;
    }

    const kwSig = `${ukKw}||${deKw}`;
    lastProbedKeywordsRef.current = kwSig;
    setDetectingSignals(true);
    setSignalNotice(null);

    try {
      const res = await fetch("/api/offsite-signals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          researchId: researchId || undefined,
          ukKeyword: ukKw,
          deKeyword: deKw,
          productName: form.name,
          trendStatus: form.trendStatus,
          peakMonths: form.peakMonths,
          existingSources: form.offsiteSources,
          existingMaxPriceGbp: form.offsiteMaxPriceGbp,
          existingMaxPriceEur: form.offsiteMaxPriceEur,
          existingNotes: form.offsiteNotes,
          ukTargetPriceGbp: form.ukTargetPriceGbp,
          deTargetPriceEur: form.deTargetPriceEur,
          competitors: form.competitors,
          preserveRadarContext: opts?.preserveRadarContext ?? true,
          forceRefresh: Boolean(opts?.forceRefresh),
        }),
      });

      const data = (await res.json()) as OffsiteSignalResult & {
        error?: string;
      };

      if (!res.ok) {
        setSignalNotice({
          type: "error",
          text: data.error || "站外信号自动探测失败，请稍后重试。",
        });
        return;
      }

      setProbeDetails(Array.isArray(data.probeDetails) ? data.probeDetails : []);
      setLiveGbpStats(data.gbpPriceStats ?? null);
      setLiveEurStats(data.eurPriceStats ?? null);

      onApplyOffsiteSignals(
        {
          offsiteSources: data.offsiteSources,
          offsiteMaxPriceGbp: data.offsiteMaxPriceGbp,
          offsiteMaxPriceEur: data.offsiteMaxPriceEur,
          offsiteNotes: data.offsiteNotes,
        },
        "已自动刷新站外热度与中位数价格参考",
        Boolean(researchId)
      );

      const details = Array.isArray(data.probeDetails) ? data.probeDetails : [];
      const shoppingNames = details
        .filter((p) => p.hit && p.probeMethod === "local_shopping")
        .map((p) => `${p.source}(${p.methodLabel})`);
      const directNames = details
        .filter((p) => p.hit && p.probeMethod === "direct")
        .map((p) => `${p.source}(实测抓取)`);
      const indexNames = details
        .filter((p) => p.hit && p.probeMethod === "search_index")
        .map((p) => `${p.source}(搜索索引命中)`);
      const hitLabels = [...shoppingNames, ...directNames, ...indexNames];
      const missCount = details.filter((p) => !p.hit).length;
      const proxyHint = data.proxyUsed ? "（已启用本地代理）" : "";
      const priceHintParts: string[] = [];
      if (data.offsiteMaxPriceGbp && data.offsiteMaxPriceGbp > 0) {
        priceHintParts.push(
          `UK 中位数 £${Number(data.offsiteMaxPriceGbp).toFixed(2)}（${data.gbpPriceSource}）`
        );
      }
      if (data.offsiteMaxPriceEur && data.offsiteMaxPriceEur > 0) {
        priceHintParts.push(
          `DE 中位数 €${Number(data.offsiteMaxPriceEur).toFixed(2)}（${data.eurPriceSource}）`
        );
      }

      setSignalNotice({
        type: hitLabels.length > 0 ? "success" : "info",
        text: `${opts?.triggerLabel || "站外信号检测完成"}${proxyHint}：${
          hitLabels.length > 0
            ? `命中 ${hitLabels.join("、")}，其余 ${missCount} 项暂未收录`
            : `${OFFSITE_SOURCE_OPTIONS.length} 项来源均暂未收录（启动本地 8002 免费开源服务可增强 Google Shopping 实测）`
        }${
          priceHintParts.length > 0
            ? `；零售中位数已更新：${priceHintParts.join(" / ")}`
            : ""
        }。`,
      });
    } catch {
      setSignalNotice({
        type: "error",
        text: "调用 /api/offsite-signals 网络异常，请稍后重试。",
      });
    } finally {
      setDetectingSignals(false);
    }
  };

  const handleKeywordBlur = () => {
    const currentSig = `${form.ukKeyword.trim()}||${form.deKeyword.trim()}`;
    if (
      (form.ukKeyword.trim() || form.deKeyword.trim()) &&
      currentSig !== lastProbedKeywordsRef.current &&
      !detectingSignals
    ) {
      if (!form.peakMonths.trim()) {
        const inferred = inferSeasonality({
          trendPoints: form.trendData?.points,
          name: form.name,
          ukKeyword: form.ukKeyword,
          deKeyword: form.deKeyword,
        });
        lastPeakMonthsRef.current = inferred.peakMonths;
        onChange("peakMonths", inferred.peakMonths);
        onChange("daysToPeak", inferred.daysToPeak);
        setSeasonalityHint(`${inferred.reason} · ${inferred.statusText}`);
      }
      void runAutoOffsiteSignalDetection({
        preserveRadarContext: false,
        triggerLabel: "核心词变更已自动触发检测",
      });
    }
  };

  const applyDataset = (dataset: TrendDataset, originLabel: string) => {
    const inferred = inferSeasonality({
      trendPoints: dataset.points,
      name: form.name,
      ukKeyword: form.ukKeyword,
      deKeyword: form.deKeyword,
    });
    const patch: Partial<ResearchFormInput> = {
      trendData: dataset,
      trendStatus: dataset.analysis.detectedStatus,
      trendFiveYearClass: dataset.analysis.fiveYearClass || "",
      peakMonths: inferred.peakMonths,
      daysToPeak: inferred.daysToPeak,
    };
    lastPeakMonthsRef.current = inferred.peakMonths;
    setSeasonalityHint(`${inferred.reason} · ${inferred.statusText}`);
    onApplyTrendDataset(patch, `${originLabel}已同步写入数据库`);
    setTrendNotice({
      type: "success",
      text: `${originLabel}完成（${dataset.points.length} 个周期），已自动将趋势状态更新为「${
        TREND_LABELS[dataset.analysis.detectedStatus]
      }」${
        dataset.analysis.fiveYearBadge
          ? ` · 5年周期校验：${dataset.analysis.fiveYearBadge}`
          : ""
      }，旺季推算为「${inferred.peakMonths}」（${inferred.statusText}）。`,
    });
  };

  const handleCheckUsTrend = async () => {
    if (!ukKw) {
      setUsCheckNotice("请先填写英国站英文核心词再一键验证北美 US 趋势。");
      return;
    }
    setCheckingUsTrend(true);
    setUsCheckNotice(null);
    try {
      const res = await fetch("/api/offsite-trends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "US_CHECK",
          usKeyword: ukKw,
          ukKeyword: ukKw,
          timeframe: "today 5-y",
        }),
      });
      const data = await res.json();
      if (data.ok) {
        onChange("usValidated", Boolean(data.validated));
        onChange("usTrendSummary", String(data.summary || ""));
        setUsCheckNotice(String(data.summary || "北美 US 趋势验证完成"));
      } else {
        setUsCheckNotice(
          data.message || data.error || "未能拉取北美 US 趋势，您可直接手动勾选。"
        );
      }
    } catch {
      setUsCheckNotice("请求北美 US 趋势校验网络异常，您可手动勾选验证状态。");
    } finally {
      setCheckingUsTrend(false);
    }
  };

  const handleUploadTrendsCsv = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setTrendNotice(null);
    try {
      const text = await file.text();
      const { dataset, error } = parseGoogleTrendsCsv(text);
      if (error || !dataset) {
        setTrendNotice({
          type: "error",
          text: error || "解析 Google Trends CSV 失败，请检查文件格式。",
        });
      } else {
        applyDataset(dataset, "谷歌趋势 CSV 导入");
      }
    } catch {
      setTrendNotice({
        type: "error",
        text: "读取 CSV 文件失败，请确认文件为 UTF-8 编码。",
      });
    } finally {
      if (trendsCsvRef.current) {
        trendsCsvRef.current.value = "";
      }
    }
  };

  const handleDownloadSampleTrendsCsv = () => {
    const csv = generateSampleGoogleTrendsCsv(
      ukKw || "insulated stainless steel water bottle 750ml",
      deKw || "Edelstahl Trinkflasche 750ml"
    );
    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "multiTimeline.csv";
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleFetchTrends = async (forceRefresh = false) => {
    if (!ukKw && !deKw) {
      setTrendNotice({
        type: "error",
        text: "请先在上方填写至少一个英国站或德国站核心关键词。",
      });
      return;
    }

    setFetchingSerp(true);
    setTrendNotice(null);
    try {
      const res = await fetch("/api/offsite-trends", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ukKeyword: ukKw,
          deKeyword: deKw,
          forceRefresh,
        }),
      });
      const data = await res.json();

      if (data.configured === false) {
        setTrendNotice({
          type: "info",
          text:
            data.message ||
            "本地免费 Google 开源采集服务（localhost:8002）未启动。请点击右上角「API 设置」查看启动命令，或直接导入 Google Trends 官方 CSV。",
          showConfigLink: true,
        });
        return;
      }

      if (!res.ok || !data.dataset) {
        setTrendNotice({
          type: "error",
          text: data.error || "自动获取谷歌趋势失败，请稍后重试。",
        });
        return;
      }

      const engineLabel =
        data.engine === "local_scraper"
          ? "本地 8002 免费服务 · 过去 5 年谷歌趋势"
          : data.engine === "direct_google_trends"
          ? "内置免 Key 直连 · 过去 5 年谷歌趋势"
          : "过去 5 年趋势抓取";
      applyDataset(data.dataset as TrendDataset, engineLabel);
    } catch {
      setTrendNotice({
        type: "error",
        text: "请求 /api/offsite-trends 失败，请检查网络连接或改用官方 CSV 导入。",
      });
    } finally {
      setFetchingSerp(false);
    }
  };

  const seasonalVetoWarning =
    form.trendStatus === "SEASONAL" &&
    form.daysToPeak !== null &&
    form.daysToPeak < 45;

  const insightCards: Array<{
    key: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    content: string;
  }> = [
    {
      key: "searchStrength",
      label: "核心搜索强度",
      icon: TrendingUp,
      content: structuredInsights.searchStrength,
    },
    {
      key: "conversionLogic",
      label: "衍生转化逻辑",
      icon: ArrowRightLeft,
      content: structuredInsights.conversionLogic,
    },
    {
      key: "marketContext",
      label: "市场需求背景",
      icon: Globe,
      content: structuredInsights.marketContext,
    },
    {
      key: "sellingPoint",
      label: "建议切入卖点",
      icon: Target,
      content: structuredInsights.sellingPoint,
    },
  ];

  return (
    <section
      id="section-block-a"
      className="scroll-mt-[176px] xl:scroll-mt-[132px] rounded-2xl border border-[#E5E7EB] bg-white p-6 sm:p-7"
    >
      <div className="border-b border-[#E5E7EB] pb-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-[#111827]">
              区块 A · 站外数据分析（需求与趋势）
            </h2>
            <p className="mt-1 text-xs text-[#6B7280]">
              支持一键直达英德站外调研站点、拉取 5 年历史趋势校验并自动探测英德社区热度、类目退货率与北美先行验证
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-0.5 text-[11px] font-medium text-[#6B7280]">
            需求周期与站外锚点
          </span>
        </div>
      </div>

      <div className="mt-6 space-y-6">
        {/* Core Keywords UK & DE (triggers automatic off-site signal detection onBlur when changed) */}
        <div
          id="section-a-keywords"
          className="scroll-mt-[176px] xl:scroll-mt-[132px] space-y-6"
        >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#374151]">
              <span>英国站核心词（en-GB）</span>
              <span className="text-[11px] font-normal text-[#9CA3AF]">
                修改失焦自动探测站外信号
              </span>
            </label>
            <input
              type="text"
              value={form.ukKeyword}
              onChange={(e) => onChange("ukKeyword", e.target.value)}
              onBlur={handleKeywordBlur}
              placeholder="例如：insulated stainless steel sports water bottle 750ml"
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
            {bilingualEnabled && ukKw && ukKwZh && ukKwZh !== ukKw && (
              <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#4B5563]">
                <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 text-[10px] font-medium text-[#6B7280]">
                  中文译文
                </span>
                <span className="truncate font-medium text-[#111827]">
                  {ukKwZh}
                </span>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#374151]">
              <span>德国站核心词（de-DE 复合词）</span>
              <span className="text-[11px] font-normal text-[#9CA3AF]">
                修改失焦自动探测站外信号
              </span>
            </label>
            <input
              type="text"
              value={form.deKeyword}
              onChange={(e) => onChange("deKeyword", e.target.value)}
              onBlur={handleKeywordBlur}
              placeholder="例如：Edelstahl Trinkflasche Isolierflasche 750ml auslaufsicher"
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
            {bilingualEnabled && deKw && deKwZh && deKwZh !== deKw && (
              <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-[#4B5563]">
                <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 text-[10px] font-medium text-[#6B7280]">
                  中文译文
                </span>
                <span className="truncate font-medium text-[#111827]">
                  {deKwZh}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* One-Click Off-site Research Launch Toolbar */}
        <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="text-xs font-medium text-[#111827]">
              站外调研一键直达工具栏
            </span>
            <span className="text-[11px] text-[#6B7280]">
              填写上方英/德核心词后自动激活，点击新标签页直达
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {quickLinks.map((item) =>
              item.enabled ? (
                <a
                  key={item.label}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:border-[#111827] hover:bg-[#111827] hover:text-white transition"
                >
                  <span>{item.label}</span>
                  <ExternalLink className="h-3 w-3 opacity-70" />
                </a>
              ) : (
                <span
                  key={item.label}
                  title={item.hint}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-[#E5E7EB] bg-[#F3F4F6]/60 px-3 py-1.5 text-xs text-[#9CA3AF] cursor-not-allowed"
                >
                  <span>{item.label}</span>
                  <ExternalLink className="h-3 w-3 opacity-40" />
                </span>
              )
            )}
          </div>
        </div>

        {/* Google Trends CSV Upload + SerpApi Auto-fetch */}
        </div>
        <div
          id="section-a-trends"
          className="scroll-mt-[176px] xl:scroll-mt-[132px] space-y-3.5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#111827]">
                <span>Google Trends 过去 5 年趋势周期校验（today 5-y）</span>
                {(form.trendFiveYearClass ||
                  form.trendData?.analysis?.fiveYearClass) && (
                  <span
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold ${
                      (form.trendFiveYearClass ||
                        form.trendData?.analysis?.fiveYearClass) ===
                      "SHORT_TERM_FAD"
                        ? "border-red-200 bg-red-50 text-red-700"
                        : (form.trendFiveYearClass ||
                            form.trendData?.analysis?.fiveYearClass) ===
                          "CONFIRMED_SEASONAL"
                        ? "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3]"
                        : "border-emerald-200 bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    {(form.trendFiveYearClass ||
                      form.trendData?.analysis?.fiveYearClass) ===
                    "SHORT_TERM_FAD"
                      ? "⚠️ 短周期网红预警（慎发海运）"
                      : (form.trendFiveYearClass ||
                          form.trendData?.analysis?.fiveYearClass) ===
                        "CONFIRMED_SEASONAL"
                      ? "高确定性季节品"
                      : "长青抗周期刚需"}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-[#6B7280]">
                调用本地零成本开源服务（localhost:8002 · omkarcloud/google-scraper）并发拉取英德过去 5 年趋势，自动识别多年规律季节品 vs 短周期网红；也支持直接导入官方 <code>multiTimeline.csv</code>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadSampleTrendsCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                示例趋势 CSV
              </button>

              <input
                ref={trendsCsvRef}
                type="file"
                accept=".csv,text/csv"
                onChange={handleUploadTrendsCsv}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => trendsCsvRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 text-[#6B7280]" />
                导入谷歌趋势 CSV
              </button>

              <button
                type="button"
                onClick={() => void handleFetchTrends(false)}
                disabled={fetchingSerp}
                title="调用本地免费开源服务（localhost:8002）拉取英德过去 5 年 Google Trends 曲线"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071E3] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0077ED] transition disabled:opacity-60 cursor-pointer"
              >
                {fetchingSerp ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>{fetchingSerp ? "正在抓取..." : "获取 5 年谷歌趋势"}</span>
              </button>
            </div>
          </div>

          {trendNotice && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                trendNotice.type === "success"
                  ? "border-emerald-200 bg-emerald-50/80 text-emerald-800"
                  : trendNotice.type === "error"
                  ? "border-red-200 bg-red-50/80 text-red-700"
                  : "border-[#E5E7EB] bg-[#F9FAFB] text-[#374151]"
              }`}
            >
              <span className="leading-relaxed">{trendNotice.text}</span>
              {trendNotice.showConfigLink && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => trendsCsvRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111827] hover:bg-[#F3F4F6] transition cursor-pointer"
                  >
                    <Upload className="h-3 w-3" />
                    导入官方 CSV
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      window.dispatchEvent(new CustomEvent("erp-open-api-settings"))
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#374151] transition cursor-pointer"
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                    检查代理设置
                  </button>
                </div>
              )}
            </div>
          )}

          {form.trendData && (
            <TrendLineChart
              dataset={form.trendData}
              onClear={() =>
                onApplyTrendDataset(
                  { trendData: null },
                  "已清除趋势图表数据并同步数据库"
                )
              }
            />
          )}
        </div>

        {/* Google Trends Radio Status */}
        <div>
          <label className="mb-2 block text-xs font-medium text-[#374151]">
            Google Trends 趋势判定（导入 CSV / 自动抓取后自动填充，也可手动调整）
          </label>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {(Object.keys(TREND_LABELS) as TrendStatus[]).map((status) => {
              const selected = form.trendStatus === status;
              return (
                <button
                  key={status}
                  type="button"
                  onClick={() => onChange("trendStatus", status)}
                  className={`flex flex-col items-start rounded-xl border px-3.5 py-2.5 text-left transition cursor-pointer ${
                    selected
                      ? "border-[#111827] bg-[#111827] text-white"
                      : "border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F9FAFB]"
                  }`}
                >
                  <span className="text-sm font-medium">
                    {TREND_LABELS[status]}
                  </span>
                  <span
                    className={`mt-0.5 text-[11px] tabular-nums ${
                      selected ? "text-[#D1D5DB]" : "text-[#9CA3AF]"
                    }`}
                  >
                    {TREND_CYCLE_HINTS[status]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Peak Months & Days to Peak (Auto-inferred from Trends / Keywords + Real Date, Editable) */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#374151]">
              旺季周期与备货窗口推算（支持手动修改）
            </span>
            <button
              type="button"
              onClick={handleRecalculateSeasonality}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#374151] hover:border-[#111827] hover:text-[#111827] transition cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              <span>重新推算</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-[#374151]">
                <span>旺季月份标记</span>
                {liveSeasonCalc.isSteadyAllYear && (
                  <span className="text-[11px] font-normal text-[#6B7280]">
                    全年平稳无单季依赖
                  </span>
                )}
              </label>
              <input
                type="text"
                value={form.peakMonths}
                onChange={(e) => onChange("peakMonths", e.target.value)}
                onBlur={handlePeakMonthsBlur}
                placeholder="例如：10-2月、5-8月 或 全年平稳"
                className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1.5 flex items-center justify-between gap-2 text-xs font-medium text-[#374151]">
                <span>距离旺季天数（天）</span>
                {form.daysToPeak === 0 ? (
                  <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700">
                    当前正值旺季
                  </span>
                ) : liveSeasonCalc.isSteadyAllYear ? (
                  <span className="text-[11px] font-normal text-[#9CA3AF]">
                    全年平稳可留空
                  </span>
                ) : liveSeasonCalc.daysToPeak !== null ? (
                  <span className="text-[11px] font-normal text-[#6B7280] tabular-nums">
                    {liveSeasonCalc.statusText}
                  </span>
                ) : null}
              </label>
              <NumberInput
                nullable
                allowDecimal={false}
                min={0}
                max={365}
                value={form.daysToPeak}
                onChange={(v) => onChange("daysToPeak", v)}
                placeholder={
                  liveSeasonCalc.isSteadyAllYear
                    ? "全年平稳，无需填写"
                    : "例如：0（正值旺季）或 120（季节性波动需 ≥ 45 天）"
                }
                className={`w-full rounded-xl border px-3.5 py-2.5 text-sm tabular-nums focus:outline-none ${
                  seasonalVetoWarning
                    ? "border-red-300 bg-red-50/50 text-red-800 focus:border-red-500"
                    : "border-[#E5E7EB] bg-[#F9FAFB] text-[#111827] focus:border-[#111827] focus:bg-white"
                }`}
              />
              {seasonalVetoWarning && (
                <p className="mt-1.5 flex items-center gap-1 text-xs font-medium text-red-600">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  季节性波动且距旺季 &lt; 45 天（含当前正值旺季），已触发一票否决红线
                </p>
              )}
            </div>
          </div>

          {/* Category Return Rate (Linked to Block C Profit Matrix) & North America US Pre-Validation */}
          <div className="mt-4 grid grid-cols-1 gap-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 lg:grid-cols-12">
            <div className="lg:col-span-6 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#111827]">
                  类目退货率（% · 实时联动区块 C 利润测算）
                </span>
                <span className="text-[10.5px] text-[#6B7280]">
                  可填商机探测器真实退货率
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#4B5563]">
                    🇬🇧 英国站退货率（默认 5%）
                  </label>
                  <NumberInput
                    min={0}
                    max={45}
                    value={form.ukReturnRatePct ?? 5}
                    onChange={(v) => onChange("ukReturnRatePct", v)}
                    className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs sm:text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#4B5563]">
                    🇩🇪 德国站退货率（默认 10%）
                  </label>
                  <NumberInput
                    min={0}
                    max={45}
                    value={form.deReturnRatePct ?? 10}
                    onChange={(v) => onChange("deReturnRatePct", v)}
                    className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs sm:text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 space-y-2 border-t border-[#E5E7EB] pt-3 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#111827]">
                  🇺🇸 北美（US）先行验证状态
                </span>
                <button
                  type="button"
                  disabled={checkingUsTrend || !ukKw}
                  onClick={() => void handleCheckUsTrend()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#111827] hover:border-[#111827] transition cursor-pointer disabled:opacity-50"
                >
                  {checkingUsTrend ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  <span>查询北美 (geo=US) 趋势</span>
                </button>
              </div>

              <label className="flex items-center gap-2.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(form.usValidated)}
                  onChange={(e) => onChange("usValidated", e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 accent-[#111827] cursor-pointer"
                />
                <span className="text-xs font-medium text-[#111827]">
                  北美已验证热销（先行市场需求确认）
                </span>
              </label>

              {(usCheckNotice || form.usTrendSummary) && (
                <p className="text-[11px] leading-relaxed text-[#4B5563]">
                  {usCheckNotice || form.usTrendSummary}
                </p>
              )}
            </div>
          </div>

          {seasonalityHint && (
            <p className="text-[11px] text-[#6B7280] leading-relaxed">
              {seasonalityHint}
            </p>
          )}
        </div>

        {/* ============================================================ */}
        {/* Automated Read-Only Off-Site Signals, Max Retail Prices & Insights */}
        {/* ============================================================ */}
        <div
          id="section-a-signals"
          className="scroll-mt-[176px] xl:scroll-mt-[132px] border-t border-[#E5E7EB] pt-6 space-y-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#111827] text-white">
                <Radar className="h-3.5 w-3.5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-semibold text-[#111827]">
                    站外信号自动监测与价格带研判
                  </h3>
                  <span className="rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 text-[10.5px] font-medium text-[#6B7280]">
                    全自动 · 只读
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#6B7280]">
                  接入本地开源 Google Shopping（8002）与英德社区免费探测，自动计算英德零售中位数/均价（剔除 &lt; £3 / &lt; €3 低价配件，0 付费额度）
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  void runAutoOffsiteSignalDetection({
                    preserveRadarContext: true,
                    triggerLabel: "站外信号与价格带检测完成",
                    forceRefresh: false,
                  })
                }
                disabled={detectingSignals}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#111827] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#374151] transition disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${detectingSignals ? "animate-spin" : ""}`}
                />
                <span>
                  {detectingSignals ? "正在探测英德站外..." : "手动检测站外信号"}
                </span>
              </button>
            </div>
          </div>

          {signalNotice && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                signalNotice.type === "success"
                  ? "border-emerald-200 bg-emerald-50/80 text-emerald-800"
                  : signalNotice.type === "error"
                  ? "border-red-200 bg-red-50/80 text-red-700"
                  : "border-[#E5E7EB] bg-[#F9FAFB] text-[#374151]"
              }`}
            >
              {signalNotice.text}
            </div>
          )}

          {/* 1. Read-Only Off-Site Buzz Source Badges */}
          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-medium text-[#374151]">
                站外热度来源（自动探测，用于验证需求存在性与价格天花板）
              </span>
              <span className="tabular-nums text-[#6B7280]">
                已命中{" "}
                <strong className="text-[#111827]">
                  {form.offsiteSources.length}
                </strong>{" "}
                / {OFFSITE_SOURCE_OPTIONS.length} 项
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              {OFFSITE_SOURCE_OPTIONS.map((source) => {
                const hit = form.offsiteSources.includes(source);
                const probe = probeBySource.get(source);
                const persistedMethod =
                  structuredInsights.sourceMethods?.[
                    source as OffsiteSourceName
                  ];
                const methodLabel: ProbeMethodLabel | "已命中" =
                  probe?.methodLabel ??
                  persistedMethod ??
                  (hit ? "已命中" : "暂未收录");
                const isLocalShoppingHit =
                  hit && methodLabel === "本地开源 · Google Shopping 实测";
                const isSearchIndexHit =
                  hit && (methodLabel === "搜索索引命中" || isLocalShoppingHit);
                const tooltip = probe
                  ? `${source}（${methodLabel}）：${probe.note}`
                  : hit
                  ? `${source}：${methodLabel}`
                  : `${source}：暂未收录`;

                return (
                  <div
                    key={source}
                    title={tooltip}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium select-none ${
                      isSearchIndexHit
                        ? "border-[#0071E3] bg-[#0071E3] text-white"
                        : hit
                        ? "border-[#111827] bg-[#111827] text-white"
                        : "border-dashed border-[#E5E7EB] bg-[#F9FAFB] text-[#9CA3AF]"
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded-full ${
                        isSearchIndexHit
                          ? "bg-white text-[#0071E3]"
                          : hit
                          ? "bg-white text-[#111827]"
                          : "bg-[#E5E7EB]/70 text-[#9CA3AF]"
                      }`}
                    >
                      {hit ? (
                        <Check className="h-2.5 w-2.5 stroke-[3]" />
                      ) : (
                        <Minus className="h-2.5 w-2.5" />
                      )}
                    </span>
                    <span>{source}</span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                        hit
                          ? "bg-white/15 text-white"
                          : "bg-[#E5E7EB]/60 text-[#6B7280]"
                      }`}
                    >
                      {methodLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. Read-Only Auto-Filled Retail Median & Average Reference (GBP £ / EUR €) */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 tabular-nums">
            <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
              <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[#6B7280]">
                <span>站外零售中位数参考（英国站 GBP £）</span>
                <span className="rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#374151]">
                  中位数
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                {resolvedGbpPrice.median !== null ? (
                  <span className="text-2xl font-semibold tracking-tight text-[#111827]">
                    £{resolvedGbpPrice.median.toFixed(2)}
                  </span>
                ) : (
                  <span className="text-base font-medium text-[#9CA3AF]">
                    暂无参考价
                  </span>
                )}
              </div>
              {resolvedGbpPrice.stats && resolvedGbpPrice.stats.sampleCount > 1 && (
                <div className="mt-1 text-[11.5px] font-medium text-[#374151]">
                  样本均价 £{resolvedGbpPrice.stats.average.toFixed(2)} · 区间 £
                  {resolvedGbpPrice.stats.min.toFixed(0)}–£
                  {resolvedGbpPrice.stats.max.toFixed(0)}
                </div>
              )}
              <div
                className="mt-1 text-[11px] text-[#6B7280] truncate"
                title={resolvedGbpPrice.source}
              >
                {resolvedGbpPrice.source}
              </div>
            </div>

            <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-[#6B7280]">
                <span>站外零售中位数参考（德国站 EUR €）</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditingEurPrice((v) => !v)}
                    className="rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#374151] hover:border-[#111827] hover:text-[#111827] transition cursor-pointer"
                  >
                    {editingEurPrice ? "完成修正" : "手动修正"}
                  </button>
                  {form.offsiteMaxPriceEur !== null &&
                    Number(form.offsiteMaxPriceEur) > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setLiveEurStats(null);
                          setEditingEurPrice(false);
                          onChange("offsiteMaxPriceEur", null);
                        }}
                        className="rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-medium text-red-700 hover:bg-red-100 transition cursor-pointer"
                      >
                        一键清空
                      </button>
                    )}
                </div>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                {editingEurPrice ? (
                  <div className="flex items-center gap-2 w-full">
                    <span className="text-sm font-semibold text-[#111827]">€</span>
                    <NumberInput
                      value={form.offsiteMaxPriceEur ?? 0}
                      min={0}
                      onChange={(val) => {
                        setLiveEurStats(null);
                        onChange("offsiteMaxPriceEur", val > 0 ? val : null);
                      }}
                      className="w-32 rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1 text-sm font-semibold text-[#111827] focus:border-[#111827] focus:outline-none tabular-nums"
                    />
                    <span className="text-[11px] text-[#6B7280]">
                      填 0 即清空锚点
                    </span>
                  </div>
                ) : resolvedEurPrice.median !== null ? (
                  <span className="text-2xl font-semibold tracking-tight text-[#111827]">
                    €{resolvedEurPrice.median.toFixed(2)}
                  </span>
                ) : (
                  <span className="text-base font-medium text-[#9CA3AF]">
                    暂无参考价
                  </span>
                )}
              </div>
              {form.offsiteMaxPriceEur !== null &&
                Number(form.offsiteMaxPriceEur) > 0 &&
                form.deTargetPriceEur > 0 &&
                Number(form.offsiteMaxPriceEur) > form.deTargetPriceEur * 2.5 && (
                  <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 leading-relaxed">
                    ⚠️ idealo 均价（€{Number(form.offsiteMaxPriceEur).toFixed(2)}）偏离目标价（€
                    {form.deTargetPriceEur.toFixed(2)}）超过 2.5 倍，疑似抓偏品类，已暂停用作锚点；可点击上方「一键清空」或「手动修正」。
                  </div>
                )}
              {resolvedEurPrice.stats && resolvedEurPrice.stats.sampleCount > 1 && (
                <div className="mt-1 text-[11.5px] font-medium text-[#374151]">
                  样本均价 €{resolvedEurPrice.stats.average.toFixed(2)} · 区间 €
                  {resolvedEurPrice.stats.min.toFixed(0)}–€
                  {resolvedEurPrice.stats.max.toFixed(0)}
                </div>
              )}
              <div
                className="mt-1 text-[11px] text-[#6B7280] truncate"
                title={resolvedEurPrice.source}
              >
                {resolvedEurPrice.source}
              </div>
            </div>
          </div>

          {/* 3. Read-Only Structured Off-Site Insights Card (replaces manual textarea) */}
          <div className="rounded-2xl border border-[#E5E7EB] bg-[#F9FAFB] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-[#E5E7EB]">
              <div className="text-xs font-semibold text-[#111827]">
                站外趋势与价格带分析（系统自动生成）
              </div>
              <span className="text-[11px] text-[#9CA3AF] tabular-nums">
                {structuredInsights.checkedAt
                  ? `最近检测：${structuredInsights.checkedAt}`
                  : "随雷达立项或自动探测实时更新"}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
              {insightCards.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.key}
                    className="rounded-xl border border-[#E5E7EB] bg-white p-4"
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                      <Icon className="h-3.5 w-3.5 text-[#6B7280]" />
                      <span>{item.label}</span>
                    </div>
                    <p className="mt-2 text-[11.5px] leading-relaxed text-[#4B5563]">
                      {item.content}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
