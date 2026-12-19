"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Upload,
  Plus,
  AlertTriangle,
  CheckCircle2,
  X,
  Sparkles,
  Loader2,
  ExternalLink,
  Search,
  Chrome,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Lightbulb,
  Zap,
  Camera,
  ShieldCheck,
  Target,
} from "lucide-react";
import {
  calculateOnSiteMetrics,
  type CompetitorInput,
  type CompetitorSnapshotLike,
  type EvaluationResult,
  type ResearchFormInput,
} from "@/lib/evaluation";
import {
  competitorCompositeKey,
  normalizeCompetitorSite,
} from "@/lib/competitor-utils";
import { resolveLaunchDateAndDays } from "@/lib/listing-date-utils";
import { generateAutoPainPointInsights } from "@/lib/pain-point-insights";
import { parseCompetitorsCsv } from "@/lib/csv-parser";
import { CustomSelect } from "./CustomSelect";
import { NumberInput } from "./NumberInput";
import type { SettingsStatus } from "./ApiSettingsModal";
import { BlockVocAiPanel } from "./BlockVocAiPanel";
import { BlockBundleAnalyzer } from "./BlockBundleAnalyzer";
import {
  UnifiedProductTable,
  type UnifiedProductRow,
  type UnifiedSortDir,
  type UnifiedSortField,
} from "./UnifiedProductTable";

type SiteTab = "ALL" | "UK" | "DE";
type SortField = UnifiedSortField;
type SortDir = UnifiedSortDir;

const PAGE_SIZE = 15;

interface Props {
  researchId?: string | null;
  form: ResearchFormInput;
  evaluation: EvaluationResult;
  pushedSiteSignal?: {
    site: SiteTab;
    nonce: number;
  } | null;
  refreshing?: boolean;
  onRefreshCompetitors?: () => Promise<{
    ok: boolean;
    count: number;
    message: string;
  }>;
  onChangeField: <K extends keyof ResearchFormInput>(
    key: K,
    value: ResearchFormInput[K]
  ) => void;
  onAppliedVocResult?: (
    patch: Partial<ResearchFormInput>,
    noticeText: string
  ) => void;
  onChangeCompetitors: (
    next: CompetitorInput[],
    syncMessage?: string,
    alreadyPersisted?: boolean
  ) => void;
  onSnapshotsUpdated?: (snapshots: CompetitorSnapshotLike[]) => void;
}

const EMPTY_COMPETITOR: CompetitorInput = {
  site: "UK",
  asin: "",
  brand: "",
  title: "",
  imageUrl: "",
  price: 22.99,
  currency: "GBP",
  monthlySales: 500,
  reviewsCount: 150,
  rating: 4.2,
  sellersCount: 1,
  fbaFee: 3.35,
  weightG: 350,
  lengthCm: 25,
  widthCm: 8,
  heightCm: 8,
  listingDate: new Date().toISOString().slice(0, 10),
};

function defaultTabForTargetSite(
  targetSite: ResearchFormInput["targetSite"]
): SiteTab {
  if (targetSite === "UK") return "UK";
  if (targetSite === "DE") return "DE";
  return "ALL";
}

function buildPageNumbers(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("ellipsis");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

export function BlockOnSite({
  researchId,
  form,
  evaluation,
  pushedSiteSignal,
  refreshing = false,
  onRefreshCompetitors,
  onChangeField,
  onAppliedVocResult,
  onChangeCompetitors,
  onSnapshotsUpdated,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const prevTargetSiteRef = useRef(form.targetSite);

  // Zero-cost local open-source Amazon scraper (localhost:8001) capture loading state
  const [capturingLocalScraper, setCapturingLocalScraper] = useState(false);
  const [enrichingKey, setEnrichingKey] = useState<string | null>(null);
  const lastHandledPushNonceRef = useRef<number | null>(null);

  const [activeSiteTab, setActiveSiteTab] = useState<SiteTab>(() =>
    defaultTabForTargetSite(form.targetSite)
  );
  const [sortField, setSortField] = useState<SortField>("monthlySales");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [currentPage, setCurrentPage] = useState(1);

  const [asinInput, setAsinInput] = useState("");
  const [asinSite, setAsinSite] = useState<"UK" | "DE">(
    form.targetSite === "DE" ? "DE" : "UK"
  );
  const [fetchingAsin, setFetchingAsin] = useState(false);
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  const [savingSnapshot, setSavingSnapshot] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: "success" | "info" | "error";
    text: string;
    amazonUrl?: string;
    amazonUrlLabel?: string;
  } | null>(null);
  const [scrapeTargetCount, setScrapeTargetCount] = useState<30 | 60 | 100>(60);

  const [showAddForm, setShowAddForm] = useState(false);
  const [draft, setDraft] = useState<CompetitorInput>(() => ({
    ...EMPTY_COMPETITOR,
    site: form.targetSite === "DE" ? "DE" : "UK",
    currency: form.targetSite === "DE" ? "EUR" : "GBP",
  }));
  const [lookingUpSpApi, setLookingUpSpApi] = useState(false);
  const [spApiNotice, setSpApiNotice] = useState<{
    type: "success" | "info";
    text: string;
    calculatorUrl?: string;
  } | null>(null);

  // Sync default tab when user switches project targetSite (UK / DE / UK_DE)
  useEffect(() => {
    if (prevTargetSiteRef.current !== form.targetSite) {
      prevTargetSiteRef.current = form.targetSite;
      setActiveSiteTab(defaultTabForTargetSite(form.targetSite));
      setCurrentPage(1);
      if (form.targetSite === "UK" || form.targetSite === "DE") {
        setAsinSite(form.targetSite);
      }
    }
  }, [form.targetSite]);

  // Smart sync when Chrome extension pushes new competitors from amazon.co.uk / amazon.de
  useEffect(() => {
    if (
      !pushedSiteSignal ||
      pushedSiteSignal.nonce === lastHandledPushNonceRef.current
    ) {
      return;
    }
    lastHandledPushNonceRef.current = pushedSiteSignal.nonce;
    setActiveSiteTab(pushedSiteSignal.site);
    setCurrentPage(1);
    if (pushedSiteSignal.site === "UK" || pushedSiteSignal.site === "DE") {
      setAsinSite(pushedSiteSignal.site);
      setFeedback({
        type: "success",
        text: `已接收 Chrome 插件推送的${
          pushedSiteSignal.site === "DE" ? "德国站 (DE)" : "英国站 (UK)"
        }竞品数据，已自动切换至「${
          pushedSiteSignal.site === "DE" ? "德国站 DE" : "英国站 UK"
        }」视图。`,
      });
    }
  }, [pushedSiteSignal]);

  // Split competitors by site cleanly
  const { ukCompetitors, deCompetitors, filteredCompetitors } = useMemo(() => {
    const uk: CompetitorInput[] = [];
    const de: CompetitorInput[] = [];
    for (const c of form.competitors) {
      const site = normalizeCompetitorSite(c.site, c.currency);
      if (site === "DE") {
        de.push(c);
      } else {
        uk.push(c);
      }
    }
    const filtered =
      activeSiteTab === "UK"
        ? uk
        : activeSiteTab === "DE"
        ? de
        : form.competitors;
    return {
      ukCompetitors: uk,
      deCompetitors: de,
      filteredCompetitors: filtered,
    };
  }, [form.competitors, activeSiteTab]);

  // Sort filtered competitors by chosen field & direction
  const sortedCompetitors = useMemo(() => {
    const copy = [...filteredCompetitors];
    const dir = sortDir === "asc" ? 1 : -1;
    copy.sort((a, b) => {
      const getVal = (item: CompetitorInput): number => {
        switch (sortField) {
          case "price":
            return Number(item.price) || 0;
          case "monthlySales":
            return Number(item.monthlySales) || 0;
          case "rating":
            return Number(item.rating) || 0;
          case "reviewsCount":
            return Number(item.reviewsCount) || 0;
          case "daysSinceLaunch": {
            const d = resolveLaunchDateAndDays({
              listingDate: item.listingDate,
              daysSinceLaunch: item.daysSinceLaunch,
            }).daysSinceLaunch;
            return d ?? 99999;
          }
          case "sellersCount":
            return Math.max(1, Number(item.sellersCount) || 1);
          default:
            return 0;
        }
      };
      const diff = getVal(a) - getVal(b);
      if (diff !== 0) return diff * dir;
      return (Number(b.monthlySales) || 0) - (Number(a.monthlySales) || 0);
    });
    return copy;
  }, [filteredCompetitors, sortField, sortDir]);

  // Pagination calculations (15 rows per page)
  const totalPages = Math.max(1, Math.ceil(sortedCompetitors.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedCompetitors = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return sortedCompetitors.slice(start, start + PAGE_SIZE);
  }, [sortedCompetitors, safePage]);

  const competitorByRowKey = useMemo(() => {
    const map = new Map<string, CompetitorInput>();
    for (const c of paginatedCompetitors) {
      const normSite = normalizeCompetitorSite(c.site, c.currency);
      map.set(competitorCompositeKey(normSite, c.asin), c);
    }
    return map;
  }, [paginatedCompetitors]);

  const unifiedCompetitorRows: UnifiedProductRow[] = useMemo(
    () =>
      paginatedCompetitors.map((c) => {
        const normSite = normalizeCompetitorSite(c.site, c.currency);
        return {
          rowKey: competitorCompositeKey(normSite, c.asin),
          site: normSite,
          currency: normSite === "DE" ? "EUR" : "GBP",
          asin: c.asin,
          brand: c.brand,
          title: c.title,
          imageUrl: c.imageUrl || "",
          subCategory: c.subCategory || "",
          bsrRank: c.bsrRank ?? null,
          sellerOrigin: c.sellerOrigin || "",
          listingBadges: c.listingBadges || [],
          cycleType: c.cycleType || "",
          cycleBadge: c.cycleBadge || "",
          price: Number(c.price) || 0,
          fbaFee: Number(c.fbaFee) || 0,
          monthlySales: Number(c.monthlySales) || 0,
          salesGrowthRatePct: c.salesGrowthRatePct ?? null,
          monthlyNewReviews: Number(c.monthlyNewReviews) || 0,
          rating: Number(c.rating) || 0,
          reviewsCount: Number(c.reviewsCount) || 0,
          listingDate: c.listingDate || "",
          daysSinceLaunch: c.daysSinceLaunch ?? null,
          weightG: Number(c.weightG) || 0,
          lengthCm: Number(c.lengthCm) || 0,
          widthCm: Number(c.widthCm) || 0,
          heightCm: Number(c.heightCm) || 0,
          sizeTier: c.sizeTier || "",
          sellersCount: Math.max(1, Number(c.sellersCount) || 1),
        };
      }),
    [paginatedCompetitors]
  );

  // Calculate all 4 stat cards strictly from active site filter (no GBP/EUR mixing)
  const activeMetrics = useMemo(
    () =>
      calculateOnSiteMetrics(filteredCompetitors, new Date(), [
        form.ukKeyword,
        form.deKeyword,
        form.name,
      ]),
    [filteredCompetitors, form.ukKeyword, form.deKeyword, form.name]
  );

  // Active site quant analysis from Execution Pack A
  const activeQuantSite: "UK" | "DE" =
    activeSiteTab === "DE"
      ? "DE"
      : activeSiteTab === "UK"
      ? "UK"
      : evaluation.quantDecision.primarySite;
  const activeQuant =
    activeQuantSite === "DE"
      ? evaluation.quantDecision.de
      : evaluation.quantDecision.uk;

  const handleSaveSnapshot = async () => {
    if (!researchId) {
      setFeedback({
        type: "info",
        text: "请先点击顶部「保存调研数据」落库后，再保存竞品复采快照。",
      });
      return;
    }
    setSavingSnapshot(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/research/${researchId}/snapshot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          site: activeSiteTab === "ALL" ? "BOTH" : activeSiteTab,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        createdCount?: number;
        snapshots?: CompetitorSnapshotLike[];
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setFeedback({
          type: "error",
          text: json.error || "保存复采快照失败，请确认当前站点已有有效清洗样本。",
        });
        return;
      }
      if (Array.isArray(json.snapshots) && onSnapshotsUpdated) {
        onSnapshotsUpdated(json.snapshots);
      }
      setFeedback({
        type: "success",
        text: `已保存 ${json.createdCount ?? 1} 条清洗快照（T0 / T+14 漂移基线已更新，后续复采将自动计算中位价漂移与新链接增量）。`,
      });
    } catch {
      setFeedback({
        type: "error",
        text: "网络异常，保存竞品复采快照失败。",
      });
    } finally {
      setSavingSnapshot(false);
    }
  };

  // Auto-generated read-only pain-point & differentiation insights
  const autoInsights = useMemo(
    () =>
      generateAutoPainPointInsights({
        competitors: filteredCompetitors,
        siteScope: activeSiteTab,
        ukKeyword: form.ukKeyword,
        deKeyword: form.deKeyword,
        productName: form.name,
      }),
    [filteredCompetitors, activeSiteTab, form.ukKeyword, form.deKeyword, form.name]
  );

  const handleToggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortField(field);
      setSortDir(field === "daysSinceLaunch" ? "asc" : "desc");
    }
    setCurrentPage(1);
  };

  const handleManualRefresh = async () => {
    if (!onRefreshCompetitors) return;
    setRefreshNote(null);
    const result = await onRefreshCompetitors();
    setRefreshNote(result.message);
    setTimeout(() => {
      setRefreshNote((prev) => (prev === result.message ? null : prev));
    }, 3500);
  };

  // Zero-Cost Local Open-Source Channel: serial paginated capture (30 / 60 / 100) with partial-save protection
  const handleLocalScraperCapture = async () => {
    const captureSite: "UK" | "DE" | "UK_DE" =
      activeSiteTab === "UK"
        ? "UK"
        : activeSiteTab === "DE"
        ? "DE"
        : form.targetSite;

    setCapturingLocalScraper(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/competitors/local-scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          researchId: researchId || undefined,
          site: captureSite,
          ukKeyword: form.ukKeyword,
          deKeyword: form.deKeyword,
          targetCount: scrapeTargetCount,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        persisted?: boolean;
        competitors?: CompetitorInput[];
        sitesFetched?: Array<"UK" | "DE">;
        fallbackSite?: "UK" | "DE";
        fallbackSearchUrl?: string;
        notice?: string;
        error?: string;
      };

      const buildFallbackSearchUrl = (): { url?: string; label?: string } => {
        if (data.fallbackSearchUrl) {
          const s = data.fallbackSite || (captureSite === "DE" ? "DE" : "UK");
          return {
            url: data.fallbackSearchUrl,
            label: `打开 Amazon ${s} 搜索页（用插件一键采集）`,
          };
        }
        const kw =
          captureSite === "DE"
            ? form.deKeyword.trim()
            : form.ukKeyword.trim() || form.deKeyword.trim();
        if (!kw) return {};
        const siteCode = captureSite === "DE" ? "DE" : "UK";
        const dom = siteCode === "DE" ? "amazon.de" : "amazon.co.uk";
        return {
          url: `https://www.${dom}/s?k=${encodeURIComponent(kw)}`,
          label: `打开 Amazon ${siteCode} 搜索页（用插件一键采集）`,
        };
      };

      if (!res.ok || !data.ok) {
        const fb = buildFallbackSearchUrl();
        setFeedback({
          type: "error",
          text:
            data.error ||
            "本地开源采集失败，请确认 8001 服务已启动或打开搜索页用 Chrome 插件一键采集。",
          amazonUrl: fb.url,
          amazonUrlLabel: fb.label,
        });
        return;
      }

      if (data.persisted && Array.isArray(data.competitors)) {
        onChangeCompetitors(
          data.competitors,
          data.notice || "本地开源补采已完成并入库",
          true
        );
      } else if (Array.isArray(data.competitors)) {
        const mergedMap = new Map<string, CompetitorInput>();
        for (const c of form.competitors) {
          mergedMap.set(
            competitorCompositeKey(
              normalizeCompetitorSite(c.site, c.currency),
              c.asin
            ),
            c
          );
        }
        for (const c of data.competitors) {
          mergedMap.set(
            competitorCompositeKey(
              normalizeCompetitorSite(c.site, c.currency),
              c.asin
            ),
            c
          );
        }
        onChangeCompetitors(
          Array.from(mergedMap.values()),
          data.notice || "本地开源采集完成（草稿）",
          false
        );
      }

      if (data.sitesFetched?.length === 1) {
        setActiveSiteTab(data.sitesFetched[0]);
      }
      setCurrentPage(1);
      setFeedback({
        type: "success",
        text: data.notice || `本地开源采集已完成（目标 ${scrapeTargetCount} 条 · 0 成本）。`,
        amazonUrl: data.fallbackSearchUrl || undefined,
        amazonUrlLabel: data.fallbackSearchUrl
          ? `打开 Amazon ${data.fallbackSite || "UK"} 搜索页（用插件补采）`
          : undefined,
      });
    } catch {
      setFeedback({
        type: "error",
        text: "请求 /api/competitors/local-scrape 网络异常，请稍后重试。",
      });
    } finally {
      setCapturingLocalScraper(false);
    }
  };

  // Deduplicate/merge by composite key (site + asin) so UK & DE same ASIN coexist independently
  const upsertCompetitor = (incoming: CompetitorInput, msg: string) => {
    const normSite = normalizeCompetitorSite(incoming.site, incoming.currency);
    const normalizedIncoming: CompetitorInput = {
      ...incoming,
      site: normSite,
      currency: normSite === "DE" ? "EUR" : "GBP",
      asin: incoming.asin.trim().toUpperCase(),
      sellersCount: Math.max(1, Math.round(Number(incoming.sellersCount) || 1)),
    };
    const incomingKey = competitorCompositeKey(
      normalizedIncoming.site,
      normalizedIncoming.asin
    );

    const existsIdx = form.competitors.findIndex(
      (c) => competitorCompositeKey(c.site, c.asin) === incomingKey
    );

    let nextList: CompetitorInput[];
    if (existsIdx >= 0) {
      nextList = form.competitors.map((c, idx) =>
        idx === existsIdx
          ? {
              ...c,
              ...normalizedIncoming,
              sellersCount:
                (normalizedIncoming.sellersCount ?? 1) > 1
                  ? normalizedIncoming.sellersCount
                  : c.sellersCount ?? 1,
              weightG: normalizedIncoming.weightG || c.weightG,
              lengthCm: normalizedIncoming.lengthCm || c.lengthCm,
              widthCm: normalizedIncoming.widthCm || c.widthCm,
              heightCm: normalizedIncoming.heightCm || c.heightCm,
              fbaFee: normalizedIncoming.fbaFee || c.fbaFee,
              imageUrl: normalizedIncoming.imageUrl || c.imageUrl,
              listingDate: normalizedIncoming.listingDate || c.listingDate,
            }
          : c
      );
    } else {
      nextList = [normalizedIncoming, ...form.competitors];
    }
    onChangeCompetitors(nextList, msg);
  };

  const handleAsinSiteChange = (nextSite: "UK" | "DE") => {
    setAsinSite(nextSite);
    setActiveSiteTab(nextSite);
    setCurrentPage(1);
    setDraft((prev) => ({
      ...prev,
      site: nextSite,
      currency: nextSite === "DE" ? "EUR" : "GBP",
    }));
  };

  const handleFetchByAsinOrUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = asinInput.trim();
    if (!raw) {
      setFeedback({
        type: "info",
        text: "请输入 10 位亚马逊 ASIN 或粘贴英德站商品链接（如 amazon.co.uk/dp/B0...）。",
      });
      return;
    }

    setFetchingAsin(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/competitors/fetch-asin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: raw,
          site: asinSite,
          researchId: researchId || undefined,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "未能识别该 ASIN 或链接，请检查格式。",
        });
        return;
      }

      if (data.blocked) {
        setFeedback({
          type: "info",
          text:
            data.message ||
            "亚马逊限制服务端直连读取，请点击打开商品页后使用 Chrome 插件一键同步。",
          amazonUrl: data.amazonUrl,
        });
        return;
      }

      const comp = data.competitor as CompetitorInput;
      const compSite = normalizeCompetitorSite(comp.site, comp.currency);
      setAsinSite(compSite);
      setActiveSiteTab(compSite);
      setCurrentPage(1);
      if (data.persisted && Array.isArray(data.competitors)) {
        onChangeCompetitors(
          data.competitors,
          data.notice || `已获取 ${compSite} 竞品 ${comp.asin} 并写入数据库`,
          true
        );
      } else {
        upsertCompetitor(
          { ...comp, site: compSite, currency: compSite === "DE" ? "EUR" : "GBP" },
          `已获取 ${compSite} 竞品 ${comp.asin} 并写入数据库`
        );
      }
      setAsinInput("");
      const dimSummary =
        comp.weightG > 0 || comp.lengthCm > 0
          ? ` · ${comp.weightG > 0 ? `${comp.weightG}g` : "-"} / ${
              comp.lengthCm > 0
                ? `${comp.lengthCm}×${comp.widthCm}×${comp.heightCm}cm`
                : "-"
            }`
          : "";
      const fbaSummary =
        comp.fbaFee > 0
          ? ` · 预估 FBA ${compSite === "DE" ? "€" : "£"}${Number(
              comp.fbaFee
            ).toFixed(2)}`
          : "";
      setFeedback({
        type: "success",
        text: `${data.notice ? `${data.notice}：` : ""}已抓取 ${compSite} 竞品 ${
          comp.asin
        }（${comp.brand} · ${compSite === "DE" ? "€" : "£"}${Number(
          comp.price
        ).toFixed(2)}${dimSummary}${fbaSummary}），已同步切换至「${
          compSite === "DE" ? "德国站 DE" : "英国站 UK"
        }」视图。`,
      });
    } catch {
      setFeedback({
        type: "info",
        text: "服务端抓取受限，推荐直接在 Chrome 浏览器打开亚马逊页面点击「欧跨 ERP 采集助手」一键推送。",
      });
    } finally {
      setFetchingAsin(false);
    }
  };

  // On-demand single-row detail enrichment via dedicated /api/competitors/[id]/enrich (non-destructive merge + auto sizeTier)
  const handleEnrichRowDetail = async (comp: CompetitorInput) => {
    const rowSite = normalizeCompetitorSite(comp.site, comp.currency);
    const key = competitorCompositeKey(rowSite, comp.asin);
    setEnrichingKey(key);
    setFeedback(null);
    try {
      const endpoint = comp.id
        ? `/api/competitors/${encodeURIComponent(comp.id)}/enrich`
        : "/api/competitors/fetch-asin";
      const payload = comp.id
        ? {}
        : {
            input: comp.asin,
            site: rowSite,
            researchId: researchId || undefined,
          };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (data.blocked) {
        setFeedback({
          type: "info",
          text:
            data.message ||
            "本地 8001 免费采集服务未启动，可在「API 设置」查看 Docker 启动命令，或点击右侧链接用 Chrome 插件采集详情页。",
          amazonUrl: data.amazonUrl,
        });
        return;
      }

      if (!res.ok || !data.competitor) {
        setFeedback({
          type: "error",
          text: data.error || `补抓 ${comp.asin} 详情失败，请稍后重试。`,
        });
        return;
      }

      const enriched = data.competitor as CompetitorInput;
      if (data.persisted && Array.isArray(data.competitors)) {
        onChangeCompetitors(
          data.competitors,
          `已补抓 ${rowSite} ${comp.asin} 重量/尺寸并同步数据库`,
          true
        );
      } else {
        upsertCompetitor(
          enriched,
          `已补抓 ${rowSite} ${comp.asin} 重量/尺寸`
        );
      }

      const parts: string[] = [];
      if (enriched.weightG > 0) parts.push(`重量 ${enriched.weightG}g`);
      if (enriched.lengthCm > 0) {
        parts.push(
          `尺寸 ${enriched.lengthCm}×${enriched.widthCm}×${enriched.heightCm}cm`
        );
      }
      if (enriched.sizeTier) parts.push(`分段 ${enriched.sizeTier}`);
      if (enriched.fbaFee > 0) {
        parts.push(
          `预估 FBA ${rowSite === "DE" ? "€" : "£"}${enriched.fbaFee.toFixed(2)}`
        );
      }
      if (enriched.listingDate) parts.push(`上架 ${enriched.listingDate}`);

      setFeedback({
        type: "success",
        text: `${data.notice || "单品详情补抓成功"}（${comp.asin}）：${
          parts.length > 0
            ? parts.join(" · ")
            : "该商品详情页未披露重量/尺寸参数，已同步其余最新信息"
        }。`,
      });
    } catch {
      setFeedback({
        type: "error",
        text: `补抓 ${comp.asin} 详情时网络异常，请稍后重试。`,
      });
    } finally {
      setEnrichingKey(null);
    }
  };

  const handleCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const result = parseCompetitorsCsv(text);
      if (result.competitors.length === 0) {
        setFeedback({
          type: "error",
          text: result.errors[0] || "未能从 CSV 中解析出有效竞品行。",
        });
      } else {
        const mergedMap = new Map<string, CompetitorInput>();
        for (const c of form.competitors) {
          const s = normalizeCompetitorSite(c.site, c.currency);
          mergedMap.set(competitorCompositeKey(s, c.asin), {
            ...c,
            site: s,
            currency: s === "DE" ? "EUR" : "GBP",
          });
        }
        const importedSites = new Set<"UK" | "DE">();
        for (const incoming of result.competitors) {
          const s = normalizeCompetitorSite(incoming.site, incoming.currency);
          importedSites.add(s);
          const key = competitorCompositeKey(s, incoming.asin);
          const prev = mergedMap.get(key);
          mergedMap.set(key, {
            ...(prev ?? {}),
            ...incoming,
            site: s,
            currency: s === "DE" ? "EUR" : "GBP",
            asin: incoming.asin.trim().toUpperCase(),
            sellersCount: Math.max(1, Number(incoming.sellersCount) || 1),
          });
        }

        if (importedSites.size === 1) {
          const onlySite = Array.from(importedSites)[0];
          setActiveSiteTab(onlySite);
          setAsinSite(onlySite);
        }
        setCurrentPage(1);

        onChangeCompetitors(
          Array.from(mergedMap.values()),
          `已按站点联合去重导入 ${result.competitors.length} 条竞品并持久化`
        );
        setFeedback({
          type: "success",
          text: `成功导入 ${result.competitors.length} 条竞品记录（按 站点 + ASIN 联合去重）。`,
        });
      }
    } catch {
      setFeedback({ type: "error", text: "读取 CSV 文件失败。" });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSpApiLookup = async () => {
    const cleanAsin = draft.asin.trim().toUpperCase();
    if (!cleanAsin) {
      setSpApiNotice({
        type: "info",
        text: "请先在下方 ASIN 输入框填写 10 位亚马逊 ASIN 编号。",
      });
      return;
    }

    setLookingUpSpApi(true);
    setSpApiNotice(null);
    try {
      const res = await fetch("/api/sp-api/asin-lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          asin: cleanAsin,
          site: draft.site,
          price: draft.price,
        }),
      });
      const json = await res.json();

      if (json.configured === false || !res.ok || !json.data) {
        setSpApiNotice({
          type: "info",
          text: "Amazon SP-API 属于「未下店可跳过」选填项。未注册卖家账号时，推荐在商品详情页直接点击 Chrome 插件一键采集尺寸与重量，或使用免登录访客版 FBA 计算器核对。",
          calculatorUrl:
            json.calculatorUrl ||
            (draft.site === "DE"
              ? "https://sellercentral.amazon.de/hz/fba/profitabilitycalculator/index?lang=de_DE"
              : "https://sellercentral.amazon.co.uk/hz/fba/profitabilitycalculator/index?lang=en_GB"),
        });
        return;
      }

      const d = json.data;
      setDraft((prev) => ({
        ...prev,
        brand: d.brand || prev.brand,
        title: d.title || prev.title,
        weightG: d.weightG || prev.weightG,
        lengthCm: d.lengthCm || prev.lengthCm,
        widthCm: d.widthCm || prev.widthCm,
        heightCm: d.heightCm || prev.heightCm,
        fbaFee: d.fbaFee || prev.fbaFee,
      }));
      setSpApiNotice({
        type: "success",
        text: `已通过 SP-API 自动回填 ${cleanAsin} 的包装尺寸、重量与精确 FBA 费用。`,
      });
    } catch {
      setSpApiNotice({
        type: "info",
        text: "未下店阶段无需配置 SP-API，请优先使用本地 Chrome 采集插件同步单品详情页数据。",
      });
    } finally {
      setLookingUpSpApi(false);
    }
  };

  const handleAddManual = () => {
    if (!draft.asin.trim() || !draft.brand.trim()) {
      setFeedback({
        type: "error",
        text: "手动添加竞品请至少填写 ASIN 和品牌名称。",
      });
      return;
    }
    const itemSite = normalizeCompetitorSite(draft.site, draft.currency);
    const item: CompetitorInput = {
      ...draft,
      site: itemSite,
      asin: draft.asin.trim().toUpperCase(),
      brand: draft.brand.trim(),
      title: draft.title.trim() || `${draft.brand.trim()} ${draft.asin.trim()}`,
      currency: itemSite === "DE" ? "EUR" : "GBP",
      sellersCount: Math.max(1, Math.round(Number(draft.sellersCount) || 1)),
    };
    setActiveSiteTab(itemSite);
    setAsinSite(itemSite);
    setCurrentPage(1);
    upsertCompetitor(item, `已录入 ${itemSite} 竞品 ${item.asin} 并同步数据库`);
    setDraft({
      ...EMPTY_COMPETITOR,
      site: itemSite,
      currency: itemSite === "DE" ? "EUR" : "GBP",
    });
    setShowAddForm(false);
    setFeedback({
      type: "success",
      text: `已手动录入 ${itemSite} 竞品 ${item.asin}（${item.brand}），站内指标已自动重算。`,
    });
  };

  const handleRemoveCompetitor = (target: CompetitorInput) => {
    const targetKey = competitorCompositeKey(target.site, target.asin);
    const next = form.competitors.filter(
      (c) => competitorCompositeKey(c.site, c.asin) !== targetKey
    );
    onChangeCompetitors(
      next,
      `已移除 ${normalizeCompetitorSite(target.site, target.currency)} 竞品 ${
        target.asin
      } 并同步数据库`
    );
  };

  const handleClearActiveScope = () => {
    if (activeSiteTab === "ALL") {
      if (
        window.confirm("确定清空当前课题下全部站点（UK + DE）的竞品样本吗？")
      ) {
        onChangeCompetitors([], "已清空全部竞品样本并同步数据库");
        setCurrentPage(1);
      }
      return;
    }
    const siteLabel = activeSiteTab === "DE" ? "德国站 DE" : "英国站 UK";
    if (
      window.confirm(
        `确定仅清空「${siteLabel}」下的 ${filteredCompetitors.length} 条竞品样本吗？（另一站点数据将完整保留）`
      )
    ) {
      const next = form.competitors.filter(
        (c) => normalizeCompetitorSite(c.site, c.currency) !== activeSiteTab
      );
      onChangeCompetitors(next, `已清空${siteLabel}竞品样本并同步数据库`);
      setCurrentPage(1);
    }
  };

  const scopePrefix =
    activeSiteTab === "UK"
      ? "英国站 "
      : activeSiteTab === "DE"
      ? "德国站 "
      : "";

  const startRowNum =
    sortedCompetitors.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const endRowNum = Math.min(safePage * PAGE_SIZE, sortedCompetitors.length);

  return (
    <section
      id="section-block-b"
      className="scroll-mt-[176px] xl:scroll-mt-[132px] rounded-2xl border border-[#E5E7EB] bg-white p-6 sm:p-7"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-[#E5E7EB] pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight text-[#111827]">
              区块 B · 站内数据分析（竞争烈度）
            </h2>
            <span className="rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-0.5 text-[11px] font-medium text-[#6B7280]">
              竞争降噪与生态位
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#6B7280]">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/70 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <Chrome className="h-3 w-3" />
              已就绪：支持通过 Chrome 采集插件一键推送当前课题数据
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleCsvUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="备用：也可导入本地 CSV 文件"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-xs font-medium text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            备用 CSV
          </button>

          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            手动添加
          </button>
        </div>
      </div>

      {/* Quick ASIN / URL Fetch Input Bar */}
      <form
        onSubmit={handleFetchByAsinOrUrl}
        className="mt-5 flex flex-col gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5 sm:flex-row sm:items-center"
      >
        <div className="flex items-center gap-2 flex-1">
          <CustomSelect<"UK" | "DE">
            ariaLabel="抓取目标站点"
            size="sm"
            value={asinSite}
            onChange={handleAsinSiteChange}
            wrapperClassName="shrink-0"
            className="py-2"
            menuClassName="min-w-[152px]"
            options={[
              {
                value: "UK",
                label: "英国站",
                triggerLabel: "英国",
                hint: "GBP £",
                badge: "UK",
                badgeClassName:
                  "border-slate-200 bg-slate-50 text-[#374151]",
              },
              {
                value: "DE",
                label: "德国站",
                triggerLabel: "德国",
                hint: "EUR €",
                badge: "DE",
                badgeClassName:
                  "border-slate-200 bg-slate-50 text-[#374151]",
              },
            ]}
          />
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
            <input
              type="text"
              value={asinInput}
              onChange={(e) => setAsinInput(e.target.value)}
              placeholder="输入竞品 ASIN 或粘贴英德站商品链接自动获取（如 B0C7UK1001 或 amazon.de/dp/...）"
              className="w-full rounded-lg border border-[#E5E7EB] bg-white py-2 pl-8.5 pr-3 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:outline-none"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={fetchingAsin}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#111827] px-4 py-2 text-xs font-medium text-white hover:bg-[#374151] transition disabled:opacity-60 cursor-pointer"
        >
          {fetchingAsin ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span>{fetchingAsin ? "抓取中..." : "一键获取单品"}</span>
        </button>
      </form>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50/80 text-emerald-800"
              : feedback.type === "error"
              ? "border-red-200 bg-red-50/80 text-red-700"
              : "border-[#E5E7EB] bg-[#F9FAFB] text-[#374151]"
          }`}
        >
          <span className="leading-relaxed">{feedback.text}</span>
          <div className="flex items-center gap-2">
            {feedback.amazonUrl && (
              <a
                href={feedback.amazonUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#374151] transition"
              >
                <span>{feedback.amazonUrlLabel || "在 Chrome 打开商品页"}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Manual Add Competitor Form */}
      {showAddForm && (
        <div className="mt-5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[#111827]">
              手动录入单条竞品样本
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleSpApiLookup()}
                disabled={lookingUpSpApi}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] transition disabled:opacity-50 cursor-pointer"
              >
                {lookingUpSpApi ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                <span>SP-API 查尺寸/FBA（未下店可跳过）</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="text-xs text-[#6B7280] hover:text-[#111827] cursor-pointer"
              >
                收起
              </button>
            </div>
          </div>

          {spApiNotice && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                spApiNotice.type === "success"
                  ? "border-emerald-200 bg-emerald-50/80 text-emerald-800"
                  : "border-[#E5E7EB] bg-white text-[#4B5563]"
              }`}
            >
              <span className="leading-relaxed">{spApiNotice.text}</span>
              {spApiNotice.calculatorUrl && (
                <a
                  href={spApiNotice.calculatorUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1 text-[11px] font-medium text-[#111827] hover:bg-[#F3F4F6] transition"
                >
                  <span>访客版 FBA 计算器</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6B7280]">
                站点
              </label>
              <CustomSelect<"UK" | "DE">
                ariaLabel="手动录入站点"
                size="sm"
                fullWidth
                value={draft.site === "DE" ? "DE" : "UK"}
                onChange={(site) =>
                  setDraft({
                    ...draft,
                    site,
                    currency: site === "DE" ? "EUR" : "GBP",
                  })
                }
                menuClassName="min-w-[164px]"
                options={[
                  {
                    value: "UK",
                    label: "英国站 (GBP)",
                    triggerLabel: "GBP",
                    badge: "UK",
                    badgeClassName:
                      "border-slate-200 bg-slate-50 text-[#374151]",
                  },
                  {
                    value: "DE",
                    label: "德国站 (EUR)",
                    triggerLabel: "EUR",
                    badge: "DE",
                    badgeClassName:
                      "border-slate-200 bg-slate-50 text-[#374151]",
                  },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6B7280]">
                ASIN *
              </label>
              <input
                type="text"
                value={draft.asin}
                onChange={(e) => setDraft({ ...draft, asin: e.target.value })}
                placeholder="B0XXXXXXXX"
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs uppercase"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6B7280]">
                品牌 *
              </label>
              <input
                type="text"
                value={draft.brand}
                onChange={(e) => setDraft({ ...draft, brand: e.target.value })}
                placeholder="品牌名"
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div className="col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-[#6B7280]">
                Listing 标题
              </label>
              <input
                type="text"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="竞品标题"
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6B7280]">
                售价 ({draft.currency})
              </label>
              <NumberInput
                min={0}
                value={draft.price}
                onChange={(v) => setDraft({ ...draft, price: v })}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs tabular-nums focus:border-[#111827] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6B7280]">
                月销量
              </label>
              <NumberInput
                allowDecimal={false}
                min={0}
                value={draft.monthlySales}
                onChange={(v) => setDraft({ ...draft, monthlySales: v })}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs tabular-nums focus:border-[#111827] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6B7280]">
                评分数
              </label>
              <NumberInput
                allowDecimal={false}
                min={0}
                value={draft.reviewsCount}
                onChange={(v) => setDraft({ ...draft, reviewsCount: v })}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs tabular-nums focus:border-[#111827] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6B7280]">
                评分 (0-5)
              </label>
              <NumberInput
                min={0}
                max={5}
                value={draft.rating}
                onChange={(v) => setDraft({ ...draft, rating: v })}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs tabular-nums focus:border-[#111827] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6B7280]">
                跟卖商家数
              </label>
              <NumberInput
                allowDecimal={false}
                min={1}
                emptyFallback={1}
                value={draft.sellersCount ?? 1}
                onChange={(v) =>
                  setDraft({ ...draft, sellersCount: Math.max(1, v || 1) })
                }
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs tabular-nums focus:border-[#111827] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6B7280]">
                FBA 费 ({draft.currency})
              </label>
              <NumberInput
                min={0}
                value={draft.fbaFee}
                onChange={(v) => setDraft({ ...draft, fbaFee: v })}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs tabular-nums focus:border-[#111827] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6B7280]">
                重量 (g)
              </label>
              <NumberInput
                allowDecimal={false}
                min={0}
                value={draft.weightG}
                onChange={(v) => setDraft({ ...draft, weightG: v })}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs tabular-nums focus:border-[#111827] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6B7280]">
                长 / 宽 / 高 (cm)
              </label>
              <div className="grid grid-cols-3 gap-1">
                <NumberInput
                  min={0}
                  value={draft.lengthCm}
                  onChange={(v) => setDraft({ ...draft, lengthCm: v })}
                  placeholder="长"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-1.5 py-1.5 text-xs tabular-nums focus:border-[#111827] focus:outline-none"
                />
                <NumberInput
                  min={0}
                  value={draft.widthCm}
                  onChange={(v) => setDraft({ ...draft, widthCm: v })}
                  placeholder="宽"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-1.5 py-1.5 text-xs tabular-nums focus:border-[#111827] focus:outline-none"
                />
                <NumberInput
                  min={0}
                  value={draft.heightCm}
                  onChange={(v) => setDraft({ ...draft, heightCm: v })}
                  placeholder="高"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-1.5 py-1.5 text-xs tabular-nums focus:border-[#111827] focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#6B7280]">
                上架日期
              </label>
              <input
                type="date"
                value={draft.listingDate}
                onChange={(e) =>
                  setDraft({ ...draft, listingDate: e.target.value })
                }
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#6B7280] hover:bg-[#F3F4F6] cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleAddManual}
              className="rounded-lg bg-[#111827] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#374151] cursor-pointer"
            >
              确认添加
            </button>
          </div>
        </div>
      )}

      {/* Site Segmented Control + Manual Refresh Button Row */}
      <div
        id="section-b-metrics"
        className="scroll-mt-[176px] xl:scroll-mt-[132px] mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7280]">
          <span className="font-semibold text-[#111827]">已收录竞品</span>
          <span className="text-[#D1D5DB]">·</span>
          <span>
            {activeSiteTab === "UK"
              ? `仅统计英国站 UK（${ukCompetitors.length} 条 · GBP £）`
              : activeSiteTab === "DE"
              ? `仅统计德国站 DE（${deCompetitors.length} 条 · EUR €）`
              : `全部站点汇总（共 ${form.competitors.length} 条 · 双币种独立展示）`}
          </span>
          {refreshNote && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
              {refreshNote}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Apple-style Minimalist Segmented Control */}
          <div
            role="tablist"
            aria-label="站点分栏切换"
            className="inline-flex w-fit items-center rounded-xl border border-[#E5E7EB] bg-[#F3F4F6] p-1 tabular-nums"
          >
            {(
              [
                {
                  key: "ALL" as SiteTab,
                  label: "全部站点",
                  count: form.competitors.length,
                },
                {
                  key: "UK" as SiteTab,
                  label: "英国站 UK",
                  count: ukCompetitors.length,
                },
                {
                  key: "DE" as SiteTab,
                  label: "德国站 DE",
                  count: deCompetitors.length,
                },
              ]
            ).map((tab) => {
              const active = activeSiteTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setActiveSiteTab(tab.key);
                    setCurrentPage(1);
                    if (tab.key === "UK" || tab.key === "DE") {
                      setAsinSite(tab.key);
                      setDraft((prev) => ({
                        ...prev,
                        site: tab.key as "UK" | "DE",
                        currency: tab.key === "DE" ? "EUR" : "GBP",
                      }));
                    }
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition cursor-pointer ${
                    active
                      ? "bg-white font-semibold text-[#111827] border border-[#E5E7EB]/80"
                      : "font-medium text-[#6B7280] hover:text-[#111827] border border-transparent"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[11px] leading-none ${
                      active
                        ? "bg-[#111827] text-white"
                        : "bg-[#E5E7EB]/80 text-[#6B7280]"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Manual Refresh Button */}
          {onRefreshCompetitors && (
            <button
              type="button"
              onClick={() => void handleManualRefresh()}
              disabled={refreshing}
              title="立即从 SQLite 数据库重新拉取最新竞品数据"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] hover:text-[#111827] transition disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              <span>{refreshing ? "刷新中..." : "刷新列表"}</span>
            </button>
          )}

          {/* Zero-Cost Local Open-Source Amazon Scraper (30 / 60 / 100 serial pagination) */}
          <div className="inline-flex items-center rounded-xl border border-[#E5E7EB] bg-white p-0.5 tabular-nums">
            {([30, 60, 100] as const).map((cnt) => {
              const active = scrapeTargetCount === cnt;
              return (
                <button
                  key={cnt}
                  type="button"
                  disabled={capturingLocalScraper}
                  onClick={() => setScrapeTargetCount(cnt)}
                  className={`rounded-lg px-2 py-1.5 text-[11px] font-medium transition cursor-pointer disabled:opacity-50 ${
                    active
                      ? "bg-[#111827] text-white"
                      : "text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
                  }`}
                >
                  {cnt}条
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => void handleLocalScraperCapture()}
              disabled={capturingLocalScraper}
              title={`零成本本地开源引擎（localhost:8001）串行翻页采集${
                activeSiteTab === "UK"
                  ? "英国站 (amazon.co.uk)"
                  : activeSiteTab === "DE"
                  ? "德国站 (amazon.de)"
                  : form.targetSite === "UK"
                  ? "英国站 (amazon.co.uk)"
                  : form.targetSite === "DE"
                  ? "德国站 (amazon.de)"
                  : "英德双站"
              }自然搜索前 ${scrapeTargetCount} 名（含页间随机防反爬间隔与部分落库保护）`}
              className="ml-0.5 inline-flex items-center gap-1.5 rounded-lg bg-[#F9FAFB] px-2.5 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition cursor-pointer disabled:opacity-60"
            >
              {capturingLocalScraper ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0071E3]" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              <span>
                {capturingLocalScraper
                  ? `串行翻页采集中 (${scrapeTargetCount}条)...`
                  : activeSiteTab === "UK"
                  ? "开源补采 UK"
                  : activeSiteTab === "DE"
                  ? "开源补采 DE"
                  : "开源补采"}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Data Cleaning Health Strip + Snapshot Drift Action */}
      <div className="mt-4 flex flex-col gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-3 text-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 tabular-nums">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#111827]">
            <ShieldCheck className="h-3.5 w-3.5 text-[#0071E3]" />
            <span>
              {activeQuantSite === "DE" ? "🇩🇪 DE" : "🇬🇧 UK"} 数据降噪体检
            </span>
          </span>
          <span className="text-[#4B5563]">
            已过滤{" "}
            <strong className="text-[#111827]">
              {activeQuant.cleanResult.removedSummary.totalRemoved}
            </strong>{" "}
            条噪点（广告 {activeQuant.cleanResult.removedSummary.sponsored} · 僵尸{" "}
            {activeQuant.cleanResult.removedSummary.zombie} · 不相关{" "}
            {activeQuant.cleanResult.removedSummary.irrelevant} · IQR异常{" "}
            {activeQuant.cleanResult.removedSummary.priceOutliers}）
          </span>
          <span className="text-[#D1D5DB]">·</span>
          <span className="text-[#4B5563]">
            有效样本{" "}
            <strong className="text-[#111827]">
              {activeQuant.cleanResult.cleanSamples.length}
            </strong>{" "}
            条
          </span>
          <span className="text-[#D1D5DB]">·</span>
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
              activeQuant.cleanResult.dataConfidencePct >= 80
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : activeQuant.cleanResult.dataConfidencePct >= 55
                ? "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3]"
                : "border-amber-200 bg-amber-50 text-amber-800"
            }`}
          >
            数据置信度 {activeQuant.cleanResult.dataConfidencePct}% ·{" "}
            {activeQuant.cleanResult.confidenceLabel}
          </span>
          {activeQuant.cleanResult.driftMetrics && (
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                activeQuant.cleanResult.driftMetrics.driftWarning
                  ? "border-amber-300 bg-amber-50 text-amber-900"
                  : "border-[#E5E7EB] bg-white text-[#374151]"
              }`}
              title={activeQuant.cleanResult.driftMetrics.driftSummary}
            >
              较上次复采价格漂移{" "}
              {activeQuant.cleanResult.driftMetrics.priceDriftPct >= 0 ? "+" : ""}
              {activeQuant.cleanResult.driftMetrics.priceDriftPct.toFixed(1)}% ·
              新链接{" "}
              {activeQuant.cleanResult.driftMetrics.newListingsDelta >= 0
                ? "+"
                : ""}
              {activeQuant.cleanResult.driftMetrics.newListingsDelta}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleSaveSnapshot()}
          disabled={savingSnapshot || activeQuant.cleanResult.cleanSamples.length === 0}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition disabled:opacity-50 cursor-pointer self-start lg:self-auto"
        >
          {savingSnapshot ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Camera className="h-3.5 w-3.5 text-[#4B5563]" />
          )}
          <span>{savingSnapshot ? "保存中..." : "📸 保存当前快照"}</span>
        </button>
      </div>

      {/* 4 Key Analytics Cards (Strictly Isolated by Selected Site Tab) */}
      <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Monthly Sales & Site-Isolated Average Price */}
        <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 tabular-nums">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#6B7280]">
            <span>{scopePrefix}样本总月销量 &amp; 均价</span>
            <span className="rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#374151]">
              {activeSiteTab === "UK"
                ? "GBP £"
                : activeSiteTab === "DE"
                ? "EUR €"
                : "双币种"}
            </span>
          </div>
          <div className="mt-2 text-xl font-semibold text-[#111827]">
            {activeMetrics.totalMonthlySales.toLocaleString()}{" "}
            <span className="text-xs font-normal text-[#6B7280]">件/月</span>
          </div>
          <div className="mt-1 text-xs text-[#6B7280]">
            {activeSiteTab === "UK" ? (
              activeMetrics.ukAvgPriceGbp !== null ? (
                <span>
                  英国站均价{" "}
                  <strong className="font-semibold text-[#111827]">
                    £{activeMetrics.ukAvgPriceGbp.toFixed(2)}
                  </strong>
                </span>
              ) : (
                <span>暂无 UK 售价样本</span>
              )
            ) : activeSiteTab === "DE" ? (
              activeMetrics.deAvgPriceEur !== null ? (
                <span>
                  德国站均价{" "}
                  <strong className="font-semibold text-[#111827]">
                    €{activeMetrics.deAvgPriceEur.toFixed(2)}
                  </strong>
                </span>
              ) : (
                <span>暂无 DE 售价样本</span>
              )
            ) : activeMetrics.ukAvgPriceGbp !== null ||
              activeMetrics.deAvgPriceEur !== null ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>
                  UK{" "}
                  <strong className="font-semibold text-[#111827]">
                    {activeMetrics.ukAvgPriceGbp !== null
                      ? `£${activeMetrics.ukAvgPriceGbp.toFixed(2)}`
                      : "--"}
                  </strong>
                </span>
                <span className="text-[#D1D5DB]">/</span>
                <span>
                  DE{" "}
                  <strong className="font-semibold text-[#111827]">
                    {activeMetrics.deAvgPriceEur !== null
                      ? `€${activeMetrics.deAvgPriceEur.toFixed(2)}`
                      : "--"}
                  </strong>
                </span>
              </div>
            ) : (
              <span>待采集英德售价样本</span>
            )}
          </div>
        </div>

        {/* Card 2: Top 3 Brand Monopoly */}
        <div
          className={`rounded-xl border p-4 tabular-nums ${
            activeMetrics.monopolyWarning
              ? "border-amber-200 bg-amber-50/70"
              : "border-[#E5E7EB] bg-[#F9FAFB]"
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-medium">
            <span
              className={
                activeMetrics.monopolyWarning
                  ? "text-amber-800"
                  : "text-[#6B7280]"
              }
            >
              {scopePrefix}Top 3 品牌垄断度
            </span>
            {activeMetrics.monopolyWarning && (
              <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                <AlertTriangle className="h-3 w-3" />
                &gt;60%警告
              </span>
            )}
          </div>
          <div
            className={`mt-2 text-xl font-semibold ${
              activeMetrics.monopolyWarning
                ? "text-amber-900"
                : "text-[#111827]"
            }`}
          >
            {activeMetrics.identifiedBrandCount >= 3
              ? `${activeMetrics.top3MonopolyPct.toFixed(1)}%`
              : activeMetrics.sampleCount > 0
              ? "待识别品牌"
              : "0.0%"}
          </div>
          <div className="mt-1 truncate text-[11px] text-[#6B7280]">
            {activeMetrics.identifiedBrandCount >= 3 &&
            activeMetrics.top3Brands.length > 0
              ? `${activeMetrics.top3Brands
                  .map((b) => `${b.brand} ${b.sharePct}%`)
                  .join(" · ")}（品牌覆盖 ${activeMetrics.identifiedBrandCoveragePct}%）`
              : activeMetrics.sampleCount > 0
              ? `已识别品牌 ${activeMetrics.identifiedBrandCount}/${activeMetrics.sampleCount} 条（覆盖率 ${activeMetrics.identifiedBrandCoveragePct}%，补采详情可识别品牌）`
              : activeSiteTab === "DE"
              ? "等待德国站竞品数据"
              : activeSiteTab === "UK"
              ? "等待英国站竞品数据"
              : "等待插件推送或录入竞品"}
          </div>
        </div>

        {/* Card 3: Average Rating & Reviews */}
        <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 tabular-nums">
          <div className="flex items-center justify-between text-[11px] font-medium text-[#6B7280]">
            <span>{scopePrefix}平均评分数 &amp; 星级</span>
            {activeMetrics.sampleCount > 0 && activeMetrics.ratingSweetSpot && (
              <span className="rounded bg-emerald-50 border border-emerald-200/80 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                痛点易超越
              </span>
            )}
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-xl font-semibold text-[#111827]">
              {activeMetrics.avgRating.toFixed(2)} ★
            </span>
            <span className="text-xs text-[#6B7280]">
              {activeMetrics.avgReviewsCount.toLocaleString()} 条
            </span>
          </div>
          <div className="mt-1 text-[11px] text-[#9CA3AF]">
            3.8~4.4 区间易微创新超越
          </div>
        </div>

        {/* Card 4: True Weak Competitor Vulnerabilities vs 90-Day Stampede Alert */}
        <div
          className={`rounded-xl border p-4 tabular-nums ${
            activeQuant.cleanResult.stampedeRisk
              ? "border-red-200 bg-red-50/55"
              : activeQuant.cleanResult.trueWeakCompetitorCount >= 2
              ? "border-emerald-200/80 bg-emerald-50/50"
              : "border-[#E5E7EB] bg-[#F9FAFB]"
          }`}
        >
          <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-[#6B7280]">
            <span>{activeQuantSite} 真弱竞品漏洞 &amp; 抄款潮</span>
            {activeQuant.cleanResult.stampedeRisk ? (
              <span className="rounded border border-red-200 bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">
                ⚠️ 近90天抄款扎堆
              </span>
            ) : (
              <span className="rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#374151]">
                90天新链 {activeQuant.cleanResult.recent90dListings.length} 条
              </span>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span
              className={`inline-flex items-center gap-1 text-base font-semibold ${
                activeQuant.cleanResult.trueWeakCompetitorCount >= 2
                  ? "text-emerald-800"
                  : activeQuant.cleanResult.trueWeakCompetitorCount === 1
                  ? "text-[#111827]"
                  : "text-[#6B7280]"
              }`}
            >
              {activeQuant.cleanResult.trueWeakCompetitorCount >= 2 && (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              )}
              <span>
                真弱竞品漏洞 {activeQuant.cleanResult.trueWeakCompetitorCount} 条
              </span>
            </span>
          </div>
          <div className="mt-1 truncate text-[11px] text-[#6B7280]">
            {activeQuant.cleanResult.stampedeRisk ? (
              <span className="text-red-700 font-medium">
                {activeQuant.cleanResult.stampedeListings.length} 条同价段抄款新链涌入，红海前夜预警
              </span>
            ) : activeQuant.cleanResult.trueWeakCompetitors.length > 0 ? (
              <span>
                老弱代表{" "}
                <strong className="font-mono text-[#111827]">
                  {activeQuant.cleanResult.trueWeakCompetitors[0].asin}
                </strong>{" "}
                ({activeQuant.cleanResult.trueWeakCompetitors[0].reviewsCount}评 ·{" "}
                {activeQuant.cleanResult.trueWeakCompetitors[0].rating}★ ·{" "}
                {activeQuant.cleanResult.trueWeakCompetitors[0].monthlySales}/月)
              </span>
            ) : activeQuant.cleanResult.cleanSamples.length === 0 ? (
              "待采集清洗有效样本（>180天老弱残兵）"
            ) : (
              `评论 P50: ${activeQuant.pocketResult.medianReviews} 条 · 暂无真弱竞品`
            )}
          </div>
        </div>
      </div>

      {/* Deep Structural Metrics Strip */}
      {activeQuant.cleanResult.cleanSamples.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5 tabular-nums">
          <div className="rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5">
            <div className="text-[10.5px] text-[#6B7280]">销量评论比 (S/R)</div>
            <div className="mt-0.5 text-sm font-semibold text-[#111827]">
              {activeQuant.pocketResult.salesToReviewRatio.toFixed(2)}x
            </div>
            <div className="text-[10px] text-[#9CA3AF]">月销 / max(评,10)</div>
          </div>
          <div className="rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5">
            <div className="text-[10.5px] text-[#6B7280]">腰部长尾存活率 (#6–#15)</div>
            <div
              className={`mt-0.5 text-sm font-semibold ${
                activeQuant.pocketResult.tailSurvivalRatePct < 20
                  ? "text-red-600"
                  : "text-emerald-700"
              }`}
            >
              {activeQuant.pocketResult.tailSurvivalRatePct.toFixed(1)}%
            </div>
            <div className="text-[10px] text-[#9CA3AF]">
              月销 ≥150 占比（样本 {activeQuant.pocketResult.tailSampleSize}）
            </div>
          </div>
          <div className="rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5">
            <div className="text-[10.5px] text-[#6B7280]">平均变体数 / 自营占位</div>
            <div
              className={`mt-0.5 text-sm font-semibold ${
                activeQuant.pocketResult.variationSpreadWarning
                  ? "text-amber-700"
                  : "text-[#111827]"
              }`}
            >
              {activeQuant.pocketResult.avgVariationCount.toFixed(1)} 个
              <span className="ml-1.5 text-xs font-normal text-[#6B7280]">
                · 自营 {activeQuant.pocketResult.amazonSelfCount}
              </span>
            </div>
            <div className="text-[10px] text-[#9CA3AF]">
              {activeQuant.pocketResult.variationSpreadWarning
                ? "⚠️ >6 提示压货分散"
                : `CN 卖家占比 ${activeQuant.pocketResult.cnSellerRatioPct}%`}
            </div>
          </div>
          <div className="rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5">
            <div className="text-[10.5px] text-[#6B7280]">页面质量代差率</div>
            <div className="mt-0.5 text-sm font-semibold text-[#111827]">
              {activeQuant.pocketResult.pageQualityGapRatePct.toFixed(1)}%
            </div>
            <div className="text-[10px] text-[#9CA3AF]">缺A+/视频或低星仍出单</div>
          </div>
          <div className="rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5">
            <div className="text-[10.5px] text-[#6B7280]">评论追赶周期</div>
            <div
              className={`mt-0.5 text-sm font-semibold ${
                activeQuant.pocketResult.moatIrreversible
                  ? "text-red-600"
                  : "text-[#111827]"
              }`}
            >
              {activeQuant.pocketResult.reviewCatchupMonths >= 36
                ? "36+ 月"
                : `${activeQuant.pocketResult.reviewCatchupMonths} 个月`}
            </div>
            <div className="text-[10px] text-[#9CA3AF]">
              {activeQuant.pocketResult.moatIrreversible
                ? "⚠️ 评论鸿沟不可逆"
                : `Vine30+月增${activeQuant.pocketResult.entrantMonthlyReviewsEst}`}
            </div>
          </div>
        </div>
      )}

      {/* Compact Visualization Row: 3-Band Price Niche Pockets + PPC Break-Even CPC Matrix */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left 7 cols: 3-Band Ecological Price Pocket Analyzer */}
        <div className="xl:col-span-7 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
              <Target className="h-3.5 w-3.5 text-[#0071E3]" />
              <span>
                {activeQuantSite} 3 段价格生态位空洞分析
              </span>
            </div>
            {activeQuant.pocketResult.recommendedPocket && (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                推荐切入：{activeQuant.pocketResult.recommendedPocket.label.split("（")[0]} (
                {activeQuant.pocketResult.recommendedPocket.priceRangeLabel})
              </span>
            )}
          </div>

          {activeQuant.pocketResult.pockets.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#D1D5DB] bg-white px-4 py-6 text-center text-xs text-[#6B7280]">
              采集或导入至少 3 条 {activeQuantSite} 站点有效竞品后，系统将自动切分低价/主流/溢价三段价格生态位。
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 tabular-nums">
              {activeQuant.pocketResult.pockets.map((pocket) => (
                <div
                  key={pocket.bandKey}
                  className={`rounded-xl border p-3 transition ${
                    pocket.isRecommended
                      ? "border-[#0071E3] bg-white ring-1 ring-[#0071E3]/15"
                      : "border-[#E5E7EB] bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-[#111827] truncate">
                      {pocket.label.split("（")[0]}
                    </span>
                    {pocket.isRecommended && (
                      <span className="shrink-0 rounded bg-[#0071E3] px-1.5 py-0.5 text-[9.5px] font-semibold text-white">
                        推荐
                      </span>
                    )}
                  </div>
                  <div className="mt-1 font-mono text-xs font-semibold text-[#111827]">
                    {pocket.priceRangeLabel}
                  </div>
                  <div className="mt-2 space-y-1 text-[10.5px] text-[#6B7280]">
                    <div className="flex justify-between">
                      <span>链接 / 均月销</span>
                      <strong className="text-[#111827]">
                        {pocket.listingCount} / {pocket.avgMonthlySales}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>中位评 / 评分</span>
                      <strong className="text-[#111827]">
                        {pocket.medianReviews} / {pocket.medianRating || "-"}★
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>A+/Video 覆盖</span>
                      <strong className="text-[#111827]">
                        {pocket.aplusVideoCoveragePct}%
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span>防御硬度</span>
                      <strong className="text-[#111827]">
                        {pocket.defenseHardness}
                      </strong>
                    </div>
                  </div>
                  <div className="mt-2 border-t border-gray-100 pt-1.5 flex items-center justify-between text-[10.5px]">
                    <span className="text-[#6B7280]">空洞机会指数</span>
                    <span
                      className={`font-bold ${
                        pocket.isRecommended
                          ? "text-[#0071E3]"
                          : "text-[#111827]"
                      }`}
                    >
                      {pocket.pocketOpportunityIndex} / 100
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right 5 cols: PPC First-Principles Break-Even CPC Survival Matrix */}
        <div className="xl:col-span-5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#111827]">
              {activeQuantSite} PPC 保本 CPC 生存矩阵
            </span>
            <span className="rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[10px] font-medium text-[#6B7280]">
              {activeQuant.cpcSurvivalMatrix[0]?.dataSource === "CALIBRATED"
                ? "实盘校准"
                : "推算"}
            </span>
          </div>

          <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
            <table className="w-full text-left text-[11px] tabular-nums">
              <thead>
                <tr className="border-b border-gray-100 bg-[#F9FAFB] text-[10px] text-[#6B7280]">
                  <th className="py-2 pl-3 pr-1.5">转化率 CVR</th>
                  <th className="px-1.5 py-2 text-right">保本最大 CPC</th>
                  <th className="px-1.5 py-2 text-right">理论 ACOS 地板</th>
                  <th className="py-2 pl-1.5 pr-3 text-right">判定</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {activeQuant.cpcSurvivalMatrix.map((row) => (
                  <tr key={row.cvrPct}>
                    <td className="py-2 pl-3 pr-1.5 font-semibold text-[#111827]">
                      {row.cvrPct}%
                    </td>
                    <td className="px-1.5 py-2 text-right font-semibold text-[#111827]">
                      {activeQuant.currencySymbol}
                      {row.maxBreakEvenCpcLocal.toFixed(2)}
                    </td>
                    <td className="px-1.5 py-2 text-right text-[#4B5563]">
                      {row.theoreticalAcosFloorPct.toFixed(1)}%
                    </td>
                    <td className="py-2 pl-1.5 pr-3 text-right">
                      <span
                        className={`inline-flex rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                          row.isSurvivable
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-red-50 text-red-700"
                        }`}
                      >
                        {row.isSurvivable ? "可存活" : "易倒挂"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[10.5px] leading-relaxed text-[#6B7280] tabular-nums">
            参考点击单价 {activeQuant.currencySymbol}
            {activeQuant.cpcSurvivalMatrix[0]?.referenceCpcLocal.toFixed(2) ?? "--"}
            ；当保本最大 CPC 低于行业点击均价时，新品冷启动广告将陷入负循环。
          </p>
        </div>
      </div>

      {/* Sortable & Paginated Competitor Table */}
      <div
        id="section-b-table"
        className="scroll-mt-[176px] xl:scroll-mt-[132px] mt-5"
      >
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280]">
          <span>
            点击表头可跨页按售价、月销量、评分、评论数、上架天数或跟卖数升降序排列（按站点 + ASIN 联合去重）
          </span>
          {filteredCompetitors.length > 0 && (
            <button
              type="button"
              onClick={handleClearActiveScope}
              className="text-[#6B7280] hover:text-red-600 transition cursor-pointer"
            >
              {activeSiteTab === "UK"
                ? "清空英国站样本"
                : activeSiteTab === "DE"
                ? "清空德国站样本"
                : "清空全部样本"}
            </button>
          )}
        </div>

        <UnifiedProductTable
          mode="competitors"
          rows={unifiedCompetitorRows}
          sortField={sortField}
          sortDir={sortDir}
          onToggleSort={handleToggleSort}
          emptyTitle={
            activeSiteTab === "UK"
              ? "暂未采集到英国站 (UK) 竞品样本"
              : activeSiteTab === "DE"
              ? "暂未采集到德国站 (DE) 竞品样本"
              : "暂未采集到站内竞品样本"
          }
          emptyDescription={
            activeSiteTab === "DE"
              ? "在 Chrome 打开 amazon.de 搜索页或单品页，点击右上角「欧跨 ERP 采集助手」一键推送，或直接在上方输入德国站 ASIN/链接。"
              : activeSiteTab === "UK"
              ? "在 Chrome 打开 amazon.co.uk 搜索页或单品页，点击右上角「欧跨 ERP 采集助手」一键推送，或直接在上方输入英国站 ASIN/链接。"
              : "在 Chrome 浏览器打开亚马逊英国站 / 德国站搜索页或单品页，点击右上角「欧跨 ERP 采集助手」即可一键推送至此（切回本页即可同步最新数据）。"
          }
          enrichingKey={enrichingKey}
          onEnrichRow={(row) => {
            const comp = competitorByRowKey.get(row.rowKey);
            if (comp) void handleEnrichRowDetail(comp);
          }}
          onDeleteRow={(row) => {
            const comp = competitorByRowKey.get(row.rowKey);
            if (comp) handleRemoveCompetitor(comp);
          }}
        />

        {/* Pagination Footer (Fixed 15 items per page) */}
        {sortedCompetitors.length > 0 && (
          <div className="mt-2.5 flex flex-col gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-2.5 text-xs text-[#6B7280] sm:flex-row sm:items-center sm:justify-between tabular-nums">
            <div>
              共 <strong className="text-[#111827]">{sortedCompetitors.length}</strong> 条竞品
              <span className="mx-1.5 text-[#D1D5DB]">·</span>
              当前显示第 {startRowNum}–{endRowNum} 条（每页 {PAGE_SIZE} 条）
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>上一页</span>
              </button>

              {buildPageNumbers(safePage, totalPages).map((item, index) =>
                item === "ellipsis" ? (
                  <span key={`e-${index}`} className="px-1.5 text-[#9CA3AF]">
                    ...
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setCurrentPage(item)}
                    className={`min-w-[28px] rounded-lg border px-2 py-1 text-xs font-medium transition cursor-pointer ${
                      item === safePage
                        ? "border-[#111827] bg-[#111827] text-white"
                        : "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F3F4F6]"
                    }`}
                  >
                    {item}
                  </button>
                )
              )}

              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() =>
                  setCurrentPage((p) => Math.min(totalPages, p + 1))
                }
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition"
              >
                <span>下一页</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Auto-Generated Read-Only Pain-Point & Differentiation Insights Panel */}
      <div
        id="section-b-insights"
        className="scroll-mt-[176px] xl:scroll-mt-[132px] mt-6 rounded-2xl border border-[#E5E7EB] bg-[#F9FAFB] p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-[#E5E7EB]">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#111827] text-white">
              <Lightbulb className="h-3.5 w-3.5" />
            </div>
            <div>
              <h3 className="text-xs font-semibold text-[#111827]">
                系统自动洞察 · 差异化切入建议
              </h3>
              <p className="text-[11px] text-[#6B7280]">
                基于当前{activeSiteTab === "UK" ? "英国站 UK" : activeSiteTab === "DE" ? "德国站 DE" : "全部站点"}竞品的星级分布、价格带断层、跟卖密度与核心词实时生成（只读，随数据自动更新）
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {activeMetrics.cnSellerCount > 0 && (
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                  activeMetrics.cnSellerRatioPct >= 65
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-[#E5E7EB] bg-white text-[#374151]"
                }`}
              >
                CN 卖家占比 {activeMetrics.cnSellerRatioPct.toFixed(1)}%（
                {activeMetrics.cnSellerCount}/{activeMetrics.sampleCount}）
              </span>
            )}
            <span className="rounded-full border border-[#E5E7EB] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#4B5563] tabular-nums">
              样本 {filteredCompetitors.length} 款 · 自动诊断
            </span>
          </div>
        </div>

        {/* High-Frequency Materials & Core Selling Points mined from Bullet Points / Tech Specs */}
        {activeMetrics.extractedHighlights.length > 0 && (
          <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-white p-3.5">
            <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-semibold text-[#111827]">
              <span>大盘亮点 / 详细参数高频材质与核心卖点提炼</span>
              <span className="font-normal text-[#6B7280]">
                自动扫描同小类目竞品五点与规格参数
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {activeMetrics.extractedHighlights.map((hl) => (
                <span
                  key={hl}
                  className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1 text-[11px] font-medium text-[#111827] tabular-nums"
                >
                  <span>{hl}</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {autoInsights.length === 0 ? (
          <div className="pt-4 text-xs text-[#6B7280] leading-relaxed">
            暂未采集到当前站点的竞品样本。通过 Chrome 采集助手一键推送或手动录入竞品后，系统将自动分析低分（&lt; 4.3★）痛点占比、英德价格真空带与跟卖风险，并在此生成 3–4 条微创新切入要点。
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {autoInsights.map((insight) => {
              const dotColor =
                insight.tone === "opportunity"
                  ? "bg-emerald-500"
                  : insight.tone === "warning"
                  ? "bg-amber-500"
                  : "bg-[#64748B]";
              const badgeStyle =
                insight.tone === "opportunity"
                  ? "border-emerald-200/80 bg-emerald-50 text-emerald-800"
                  : insight.tone === "warning"
                  ? "border-amber-200/80 bg-amber-50 text-amber-800"
                  : "border-[#E5E7EB] bg-[#F9FAFB] text-[#4B5563]";

              return (
                <div
                  key={insight.id}
                  className="rounded-xl border border-[#E5E7EB] bg-white p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10.5px] font-medium ${badgeStyle}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
                      {insight.category}
                    </span>
                  </div>
                  <div className="mt-2 text-xs font-semibold text-[#111827] leading-snug">
                    {insight.title}
                  </div>
                  <p className="mt-1.5 text-[11.5px] leading-relaxed text-[#4B5563]">
                    {insight.detail}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Competitor 1-3 Star Critical Reviews Pain-Point Dissection & Anti-Price-War Bundle Schemes */}
      <BlockBundleAnalyzer
        researchId={researchId ?? null}
        form={form}
        onChangeField={onChangeField}
      />

      {/* Competitor VOC Negative Reviews + AI Self-Packaging Micro-Innovations & UK/DE Compliance Pre-Screen */}
      <BlockVocAiPanel
        researchId={researchId ?? null}
        form={form}
        evaluation={evaluation}
        onChange={onChangeField}
        onAppliedVocResult={onAppliedVocResult}
      />
    </section>
  );
}
