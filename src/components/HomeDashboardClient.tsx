"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Compass,
  Package,
  Activity,
  Sparkles,
  Flame,
  Landmark,
  CloudSun,
  Lightbulb,
  Target,
  CheckCircle2,
} from "lucide-react";
import type { ExchangeRatesResult } from "@/lib/exchange-rates";
import type { GoogleTrends72hResponse } from "@/lib/google-trends-72h";
import type { PolicyBulletinsResponse } from "@/lib/policy-bulletins";
import type {
  BlueOceanSignalsResponse,
  WeatherPulseSummary,
} from "@/lib/blue-ocean-signals";
import type {
  AssociateProductsResponse,
  AssociateSignalInput,
} from "@/lib/product-associator";
import type { SignalMarksMap, SignalMarkStatus } from "@/lib/signal-marks";
import { WorldClockExchangeBar } from "./WorldClockExchangeBar";
import { BlueOceanRadarBoard } from "./BlueOceanRadarBoard";
import { GoogleTrends72hBoard } from "./GoogleTrends72hBoard";
import { PolicyBulletinsBoard } from "./PolicyBulletinsBoard";
import { ProductAssociationDrawer } from "./ProductAssociationDrawer";

interface Props {
  initialFeed: GoogleTrends72hResponse;
  initialBulletins: PolicyBulletinsResponse;
  initialBlueOcean: BlueOceanSignalsResponse;
  initialRates: ExchangeRatesResult;
  initialSignalMarks: SignalMarksMap;
  initialNowIso: string;
  counts: {
    researchCount: number;
    productCount: number;
  };
}

type ActiveModuleTab = "BLUE_OCEAN" | "TRENDS_72H" | "POLICIES";
type MarkFilter = "ALL" | "DIRECTION" | "PICKED" | "UNMARKED";

export function HomeDashboardClient({
  initialFeed,
  initialBulletins,
  initialBlueOcean,
  initialRates,
  initialSignalMarks,
  initialNowIso,
  counts,
}: Props) {
  const [activeTab, setActiveTab] = useState<ActiveModuleTab>("BLUE_OCEAN");
  const [signalMarks, setSignalMarks] = useState<SignalMarksMap>(initialSignalMarks);
  const [markFilter, setMarkFilter] = useState<MarkFilter>("ALL");
  const [hideSkipped, setHideSkipped] = useState(true);

  const [activeSignal, setActiveSignal] = useState<AssociateSignalInput | null>(null);
  const [association, setAssociation] = useState<AssociateProductsResponse | null>(null);
  const [loadingFree, setLoadingFree] = useState(false);
  const [loadingAi, setLoadingAi] = useState(false);
  const [assocError, setAssocError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const markStats = useMemo(() => {
    const vals = Object.values(signalMarks);
    return {
      directionCount: vals.filter((m) => m.status === "DIRECTION").length,
      pickedCount: vals.filter((m) => m.status === "PICKED").length,
      skippedCount: vals.filter((m) => m.status === "SKIPPED").length,
    };
  }, [signalMarks]);

  const handleToggleMark = async (params: {
    signalId: string;
    status: SignalMarkStatus | "NONE";
    signalTitle: string;
    signalKind: "BLUE_OCEAN" | "TREND_72H" | "POLICY_RECALL";
    linkedResearchId?: string;
    linkedProductName?: string;
  }) => {
    setSignalMarks((prev) => {
      const next = { ...prev };
      if (params.status === "NONE") {
        delete next[params.signalId];
      } else {
        next[params.signalId] = {
          signalId: params.signalId,
          status: params.status,
          signalTitle: params.signalTitle,
          signalKind: params.signalKind,
          linkedResearchId:
            params.linkedResearchId || prev[params.signalId]?.linkedResearchId,
          linkedProductName:
            params.linkedProductName || prev[params.signalId]?.linkedProductName,
          updatedAt: new Date().toISOString(),
        };
      }
      return next;
    });

    try {
      const res = await fetch("/api/trends/signal-marks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      if (res.ok) {
        const json = (await res.json()) as { marks?: SignalMarksMap };
        if (json.marks) setSignalMarks(json.marks);
      }
    } catch {
      // Optimistic state already updated
    }
  };

  const handleAssociateSignal = async (
    signal: AssociateSignalInput,
    opts?: { autoAi?: boolean }
  ) => {
    const runAiDirectly = Boolean(opts?.autoAi);
    setActiveSignal(signal);
    setDrawerOpen(true);
    setAssocError(null);
    setAssociation(null);

    if (runAiDirectly) {
      setLoadingFree(false);
      setLoadingAi(true);
      try {
        const res = await fetch("/api/trends/associate-products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ signal, mode: "ai" }),
        });
        const json = (await res.json()) as AssociateProductsResponse & {
          error?: string;
        };
        window.dispatchEvent(new Event("erp-ai-usage-updated"));
        if (!res.ok || json.error) {
          setAssocError(
            json.error || "AI 深度联想失败，已为您切换免费规则引擎交叉验证。"
          );
          // Graceful fallback to free cross-validation so user still sees actionable data
          const fallbackRes = await fetch("/api/trends/associate-products", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ signal, mode: "free" }),
          });
          if (fallbackRes.ok) {
            const fbJson = (await fallbackRes.json()) as AssociateProductsResponse;
            setAssociation(fbJson);
          }
          return;
        }
        setAssociation(json);
      } catch {
        setAssocError("网络异常，AI 深度联想与站内交叉验证调用失败。");
      } finally {
        setLoadingAi(false);
      }
      return;
    }

    setLoadingAi(false);
    setLoadingFree(true);
    try {
      const res = await fetch("/api/trends/associate-products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signal, mode: "free" }),
      });
      const json = (await res.json()) as AssociateProductsResponse & {
        error?: string;
      };
      if (!res.ok) {
        setAssocError(json.error || "产品联想请求失败，请稍后重试。");
        return;
      }
      setAssociation(json);
    } catch {
      setAssocError("网络异常，暂时无法获取相关产品联想。");
    } finally {
      setLoadingFree(false);
    }
  };

  const handleTriggerAiDeep = async () => {
    if (!activeSignal || loadingAi) return;
    setLoadingAi(true);
    setAssocError(null);
    try {
      const res = await fetch("/api/trends/associate-products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ signal: activeSignal, mode: "ai" }),
      });
      const json = (await res.json()) as AssociateProductsResponse & {
        error?: string;
      };
      window.dispatchEvent(new Event("erp-ai-usage-updated"));
      if (!res.ok || json.error) {
        setAssocError(json.error || "AI 深度产品联想失败，请检查 API 设置。");
        return;
      }
      setAssociation(json);
    } catch {
      setAssocError("网络异常，AI 深度联想调用失败。");
    } finally {
      setLoadingAi(false);
    }
  };

  const handleAssociateWeather = (pulse: WeatherPulseSummary) => {
    void handleAssociateSignal({
      signalId: pulse.id,
      signalKind: "BLUE_OCEAN",
      site: pulse.site,
      title: `${pulse.cityLabel} ${pulse.headline}`,
      zhTitle: `${pulse.cityLabel} · ${pulse.headline}`,
      summary: `14 天气象前置触发（${pulse.triggerType}）：提前 5-10 天切入防护/应急实物配件。`,
      tags: [pulse.metricBadge, pulse.triggerType],
      ukHint: pulse.site === "UK" ? pulse.probeTermUk : "",
      deHint: pulse.site === "DE" ? pulse.probeTermDe : "",
    });
  };

  return (
    <div className="mx-auto max-w-[1440px] px-5 py-5 lg:px-8 space-y-4">
      {/* Compact Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#111827]">
            英德跨境实时情报驾驶舱
          </h1>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            覆盖居家、厨房清洁、宠物、骑行户外、数码创意与政策气象；确认选品方向或已选到品后可一键持久标记。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href="/research"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition"
          >
            <Compass className="h-3.5 w-3.5 text-[#0071E3]" />
            <span>选品与立项 ({counts.researchCount})</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#9CA3AF]" />
          </Link>

          <Link
            href="/products"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] transition"
          >
            <Package className="h-3.5 w-3.5 text-[#6B7280]" />
            <span>商品中心 ({counts.productCount})</span>
          </Link>

          <Link
            href="/operations"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] transition"
          >
            <Activity className="h-3.5 w-3.5 text-[#6B7280]" />
            <span>运营工作台</span>
          </Link>
        </div>
      </div>

      {/* World Clocks & GBP/EUR Exchange Strip */}
      <WorldClockExchangeBar
        initialRates={initialRates}
        initialNowIso={initialNowIso}
      />

      {/* Compact 14-Day UK/DE Weather Pulse Bar */}
      {initialBlueOcean.weatherPulses.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 font-medium text-[#111827]">
              <CloudSun className="h-3.5 w-3.5 text-[#0071E3]" />
              <span>14 天气象前置脉冲：</span>
            </span>
            {initialBlueOcean.weatherPulses.map((p) => {
              const tone =
                p.severity === "ALERT"
                  ? "border-red-200 bg-red-50 text-red-700"
                  : p.severity === "WATCH"
                  ? "border-amber-200 bg-amber-50 text-amber-800"
                  : "border-[#E5E7EB] bg-[#F9FAFB] text-[#4B5563]";
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleAssociateWeather(p)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition hover:opacity-85 cursor-pointer tabular-nums ${tone}`}
                  title="点击联想该气象触发的刚需产品"
                >
                  <span>{p.site === "DE" ? "🇩🇪" : "🇬🇧"}</span>
                  <span>{p.cityLabel}</span>
                  <span>·</span>
                  <span>{p.metricBadge}</span>
                  <Lightbulb className="h-3 w-3 opacity-75" />
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-[#9CA3AF]">
            点击气象脉冲可直接联想防冻/防风/防潮相关产品
          </span>
        </div>
      )}

      {/* Main Full-Width Intelligence Cockpit */}
      <div className="w-full space-y-3">
          {/* Unified 3-Tab Intelligence Switcher + Persistent Signal Mark Filter */}
          <div className="flex flex-col gap-2 rounded-2xl border border-[#E5E7EB] bg-white p-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1 tabular-nums">
                <button
                  type="button"
                  onClick={() => setActiveTab("BLUE_OCEAN")}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition cursor-pointer ${
                    activeTab === "BLUE_OCEAN"
                      ? "bg-[#111827] text-white"
                      : "text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>蓝海低关注机会 ({initialBlueOcean.counts.total})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("TRENDS_72H")}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition cursor-pointer ${
                    activeTab === "TRENDS_72H"
                      ? "bg-[#111827] text-white"
                      : "text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
                  }`}
                >
                  <Flame className="h-3.5 w-3.5" />
                  <span>Google 72h 热搜 ({initialFeed.counts.totalTopics})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("POLICIES")}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition cursor-pointer ${
                    activeTab === "POLICIES"
                      ? "bg-[#111827] text-white"
                      : "text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
                  }`}
                >
                  <Landmark className="h-3.5 w-3.5" />
                  <span>
                    隐性政策与征求意见 ({initialBulletins.counts.total})
                  </span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  activeSignal || association
                    ? "border-[#111827] bg-[#111827] text-white hover:bg-[#374151]"
                    : "border-[#E5E7EB] bg-[#F9FAFB] text-[#111827] hover:border-[#D1D5DB] hover:bg-white"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5 text-[#0071E3]" />
                <span>产品联想工作台</span>
                {(loadingFree || loadingAi) ? (
                  <span className="h-2 w-2 rounded-full bg-[#0071E3] animate-pulse" />
                ) : activeSignal || association ? (
                  <span className="h-2 w-2 rounded-full bg-emerald-400" />
                ) : null}
              </button>
            </div>

            {/* Signal Mark Filter Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB]/80 pt-2 px-1 text-[11px] tabular-nums">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[#6B7280] font-medium">我的标记进度：</span>
                <button
                  type="button"
                  onClick={() => setMarkFilter("ALL")}
                  className={`rounded-lg border px-2 py-0.5 font-medium transition cursor-pointer ${
                    markFilter === "ALL"
                      ? "border-[#111827] bg-[#111827] text-white"
                      : "border-[#E5E7EB] bg-[#F9FAFB] text-[#4B5563] hover:bg-[#F3F4F6]"
                  }`}
                >
                  全部信号
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMarkFilter((prev) =>
                      prev === "DIRECTION" ? "ALL" : "DIRECTION"
                    )
                  }
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-medium transition cursor-pointer ${
                    markFilter === "DIRECTION"
                      ? "border-[#0071E3] bg-[#0071E3] text-white"
                      : "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3]"
                  }`}
                >
                  <Target className="h-3 w-3" />
                  <span>已定方向 ({markStats.directionCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMarkFilter((prev) => (prev === "PICKED" ? "ALL" : "PICKED"))
                  }
                  className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-medium transition cursor-pointer ${
                    markFilter === "PICKED"
                      ? "border-emerald-700 bg-emerald-700 text-white"
                      : "border-emerald-200 bg-emerald-50 text-emerald-800"
                  }`}
                >
                  <CheckCircle2 className="h-3 w-3" />
                  <span>已选到品 ({markStats.pickedCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMarkFilter((prev) =>
                      prev === "UNMARKED" ? "ALL" : "UNMARKED"
                    )
                  }
                  className={`rounded-lg border px-2 py-0.5 font-medium transition cursor-pointer ${
                    markFilter === "UNMARKED"
                      ? "border-[#111827] bg-[#111827] text-white"
                      : "border-[#E5E7EB] bg-[#F9FAFB] text-[#4B5563] hover:bg-[#F3F4F6]"
                  }`}
                >
                  待筛选
                </button>
              </div>

              {markStats.skippedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setHideSkipped((v) => !v)}
                  className="text-[11px] text-[#6B7280] hover:text-[#111827] underline cursor-pointer"
                >
                  {hideSkipped
                    ? `已隐藏 ${markStats.skippedCount} 条跳过（点此显示）`
                    : "隐藏已跳过信号"}
                </button>
              )}
            </div>
          </div>

          {activeTab === "BLUE_OCEAN" && (
            <BlueOceanRadarBoard
              initialData={initialBlueOcean}
              activeSignalId={activeSignal?.signalId || null}
              signalMarks={signalMarks}
              markFilter={markFilter}
              hideSkipped={hideSkipped}
              onAssociateSignal={handleAssociateSignal}
              onToggleMark={(p) => void handleToggleMark(p)}
            />
          )}

          {activeTab === "TRENDS_72H" && (
            <GoogleTrends72hBoard
              initialFeed={initialFeed}
              activeSignalId={activeSignal?.signalId || null}
              signalMarks={signalMarks}
              markFilter={markFilter}
              hideSkipped={hideSkipped}
              onAssociateSignal={handleAssociateSignal}
              onToggleMark={(p) => void handleToggleMark(p)}
            />
          )}

          {activeTab === "POLICIES" && (
            <PolicyBulletinsBoard
              initialBulletins={initialBulletins}
              activeSignalId={activeSignal?.signalId || null}
              signalMarks={signalMarks}
              markFilter={markFilter}
              hideSkipped={hideSkipped}
              onAssociateSignal={handleAssociateSignal}
              onToggleMark={(p) => void handleToggleMark(p)}
            />
          )}
      </div>

      {/* Floating Right-Edge Toggle Pill when Drawer is Collapsed */}
      {!drawerOpen && (
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="fixed right-5 bottom-6 z-30 inline-flex items-center gap-2 rounded-full border border-[#E5E7EB] bg-white/95 backdrop-blur-md px-4 py-2.5 text-xs font-semibold text-[#111827] shadow-[0_8px_24px_rgba(17,24,39,0.12)] hover:border-[#111827] hover:bg-white transition cursor-pointer"
        >
          <Sparkles className="h-3.5 w-3.5 text-[#0071E3]" />
          <span>产品联想工作台</span>
          {(loadingFree || loadingAi) ? (
            <span className="h-2 w-2 rounded-full bg-[#0071E3] animate-pulse" />
          ) : activeSignal || association ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              结果就绪
            </span>
          ) : null}
        </button>
      )}

      {/* Collapsible Fixed Slide-Over Product Association Drawer */}
      <ProductAssociationDrawer
        activeSignal={activeSignal}
        activeSignalMark={
          activeSignal ? signalMarks[activeSignal.signalId] : undefined
        }
        association={association}
        loadingFree={loadingFree}
        loadingAi={loadingAi}
        error={assocError}
        gbpToCny={initialRates.gbpToCny}
        eurToCny={initialRates.eurToCny}
        onTriggerAiDeep={handleTriggerAiDeep}
        onToggleMark={handleToggleMark}
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
}
