"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Loader2,
  Package,
  ArrowRight,
  Check,
  X,
  BarChart3,
  PanelRightOpen,
  AlertTriangle,
  ShieldAlert,
  CheckCircle2,
  Wrench,
  Plane,
  Ship,
  Layers,
} from "lucide-react";
import type {
  EvaluationResult,
  MarketplaceQuantAnalysis,
  QuantVerdict,
  ResearchStatus,
} from "@/lib/evaluation";
import type { MetricDataSourceTag } from "@/lib/competitor-cleaner";

interface Props {
  evaluation: EvaluationResult;
  status: ResearchStatus;
  linkedSku: string | null;
  linkedProductId?: string | null;
  approving: boolean;
  open: boolean;
  onToggleOpen: () => void;
  onApprove: () => void;
}

const SOURCE_TAG_META: Record<
  MetricDataSourceTag,
  { label: string; className: string }
> = {
  VERIFIED: {
    label: "实测",
    className: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  CALCULATED: {
    label: "推算",
    className: "border-[#E5E7EB] bg-[#F3F4F6] text-[#4B5563]",
  },
  AI_INFERENCE: {
    label: "AI 推断",
    className: "border-purple-200 bg-purple-50 text-purple-700",
  },
  CALIBRATED: {
    label: "实盘校准",
    className: "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3]",
  },
};

function DataSourcePill({ tag }: { tag: MetricDataSourceTag }) {
  const meta = SOURCE_TAG_META[tag] || SOURCE_TAG_META.CALCULATED;
  return (
    <span
      className={`inline-flex items-center rounded border px-1 py-0.25 text-[9px] font-medium leading-tight ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

function getVerdictStyle(verdict: QuantVerdict) {
  switch (verdict) {
    case "GO":
      return {
        label: "🟢 建议立项",
        shortLabel: "建议立项",
        dotClass: "bg-emerald-500",
        pillClass: "border-emerald-200 bg-emerald-50 text-emerald-800",
        cardClass: "border-emerald-200/80 bg-emerald-50/30",
      };
    case "CONDITIONAL":
      return {
        label: "🟡 条件立项",
        shortLabel: "条件立项",
        dotClass: "bg-amber-500",
        pillClass: "border-amber-200 bg-amber-50 text-amber-800",
        cardClass: "border-amber-200/90 bg-amber-50/30",
      };
    case "REJECT":
      return {
        label: "🔴 门禁拦截",
        shortLabel: "门禁拦截",
        dotClass: "bg-red-500",
        pillClass: "border-red-200 bg-red-50 text-red-700",
        cardClass: "border-red-200/80 bg-red-50/25",
      };
    default:
      return {
        label: "⚪ 待补样本",
        shortLabel: "待补样本",
        dotClass: "bg-slate-400",
        pillClass: "border-slate-200 bg-slate-50 text-slate-600",
        cardClass: "border-[#E5E7EB] bg-[#F9FAFB]",
      };
  }
}

function SiteQuantCard({ data }: { data: MarketplaceQuantAnalysis }) {
  const v = getVerdictStyle(data.verdict);
  const sym = data.currencySymbol;
  const isDeIdealo =
    data.site === "DE" && data.anchorPriceDetail.includes("idealo.de");

  return (
    <div className={`rounded-xl border p-2.5 tabular-nums ${v.cardClass}`}>
      <div className="flex items-center justify-between gap-1">
        <span className="text-[11px] font-semibold text-[#111827]">
          {data.site === "DE" ? "🇩🇪 DE" : "🇬🇧 UK"}
        </span>
        <span
          className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${v.pillClass}`}
        >
          {v.shortLabel}
        </span>
      </div>

      {/* Primary KPI: Annualized ROIC & MC Profit Prob */}
      <div className="mt-1.5 flex items-baseline justify-between gap-1">
        <div>
          <span className="text-[9.5px] text-[#6B7280] block">年化 ROIC</span>
          <span
            className={`text-sm font-bold ${
              data.cashflow.annualizedRoicPct >= 100
                ? "text-emerald-700"
                : data.cashflow.annualizedRoicPct < 30
                ? "text-red-600"
                : "text-[#111827]"
            }`}
          >
            {data.cashflow.annualizedRoicPct.toFixed(0)}%
          </span>
        </div>
        <div className="text-right">
          <span className="text-[9.5px] text-[#6B7280] block">P(&gt;0) 胜率</span>
          <span
            className={`text-sm font-bold ${
              data.monteCarlo.profitProbabilityPct >= 80
                ? "text-emerald-700"
                : data.monteCarlo.profitProbabilityPct < 70
                ? "text-red-600"
                : "text-amber-700"
            }`}
          >
            {data.monteCarlo.profitProbabilityPct.toFixed(0)}%
          </span>
        </div>
      </div>

      <div className="mt-2 space-y-1 border-t border-gray-200/80 pt-1.5 text-[10px] text-[#4B5563]">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[#6B7280] inline-flex items-center gap-1">
            <span>锚点价</span>
            <DataSourcePill tag={data.anchorPriceSource} />
          </span>
          <strong className="text-[#111827]">
            {data.anchorPrice !== null ? `${sym}${data.anchorPrice.toFixed(2)}` : "--"}
          </strong>
        </div>
        {isDeIdealo && (
          <div className="text-[9.5px] text-[#0071E3] text-right">
            ✓ 已联动 idealo.de
          </div>
        )}
        {data.anchorPriceOutlierWarning && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-1 text-[9.5px] font-medium text-amber-800 leading-snug">
            {data.anchorPriceOutlierWarning}
          </div>
        )}
        <div className="flex justify-between">
          <span className="text-[#6B7280]">锚点净利率</span>
          <strong
            className={
              data.marginAtAnchorPct !== null && data.marginAtAnchorPct < 10
                ? "text-red-600"
                : "text-[#111827]"
            }
          >
            {data.marginAtAnchorPct !== null
              ? `${data.marginAtAnchorPct.toFixed(1)}%`
              : "--"}
          </strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#6B7280]">95% VaR 最坏亏</span>
          <strong
            className={
              data.monteCarlo.var95MaxLossRmb > 0
                ? "text-red-600"
                : "text-emerald-700"
            }
          >
            {data.monteCarlo.var95MaxLossRmb > 0
              ? `-¥${data.monteCarlo.var95MaxLossRmb.toLocaleString()}`
              : "¥0"}
          </strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#6B7280]">单件 ROI</span>
          <strong
            className={
              data.unitRoiPct < 45 ? "text-amber-700" : "text-emerald-700"
            }
          >
            {data.unitRoiPct.toFixed(0)}%
          </strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#6B7280]">峰值资金</span>
          <strong className="text-[#111827]">
            ¥{data.cashflow.peakCashTroughRmb.toLocaleString()}
          </strong>
        </div>
        <div className="flex justify-between">
          <span className="text-[#6B7280]">回正月份</span>
          <strong
            className={
              data.cashflow.cashBreakevenMonth === null ||
              data.cashflow.cashBreakevenMonth > 7
                ? "text-amber-700"
                : "text-[#111827]"
            }
          >
            {data.cashflow.cashBreakevenMonth !== null
              ? `第 M${data.cashflow.cashBreakevenMonth} 月`
              : "> 12 个月"}
          </strong>
        </div>
        {data.calibrationApplied && (
          <div className="pt-0.5 text-right">
            <DataSourcePill tag="CALIBRATED" />
          </div>
        )}
      </div>
    </div>
  );
}

function CashflowChart({ data }: { data: MarketplaceQuantAnalysis }) {
  const cf = data.cashflow;

  if (cf.strategyTrack === "AIR_FAST_TRACK") {
    return (
      <div className="rounded-xl border border-[#BFDBFE] bg-[#F0F7FF]/55 p-3 space-y-2 tabular-nums">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 font-semibold text-[#111827]">
            <Plane className="h-3.5 w-3.5 text-[#0071E3]" />
            <span>60 天空运快反周转模型</span>
          </span>
          <DataSourcePill tag={cf.dataSource} />
        </div>
        <div className="grid grid-cols-3 gap-1.5 text-center">
          <div className="rounded-lg border border-[#E5E7EB] bg-white p-1.5">
            <div className="text-[9.5px] text-[#6B7280]">上架周期</div>
            <div className="text-xs font-bold text-[#111827]">
              {cf.launchLeadDays} 天
            </div>
          </div>
          <div className="rounded-lg border border-[#E5E7EB] bg-white p-1.5">
            <div className="text-[9.5px] text-[#6B7280]">黄金售卖期</div>
            <div
              className={`text-xs font-bold ${
                (cf.goldenSellingDays ?? 0) < 10
                  ? "text-red-600"
                  : "text-emerald-700"
              }`}
            >
              {cf.goldenSellingDays ?? 0} 天
            </div>
          </div>
          <div className="rounded-lg border border-[#E5E7EB] bg-white p-1.5">
            <div className="text-[9.5px] text-[#6B7280]">安全首单</div>
            <div className="text-xs font-bold text-[#0071E3]">
              {cf.recommendedSafeBatchUnits} 件
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between text-[10.5px] text-[#374151] pt-0.5">
          <span>
            峰值投入 <strong>¥{cf.peakCashTroughRmb.toLocaleString()}</strong>
          </span>
          <span>
            单轮回报{" "}
            <strong
              className={
                cf.singleCycleRoiPct < 15 ? "text-red-600" : "text-emerald-700"
              }
            >
              {cf.singleCycleRoiPct.toFixed(1)}%
            </strong>
          </span>
        </div>
      </div>
    );
  }

  const pts = cf.monthlyCashflow;
  const maxAbsNet = Math.max(
    1,
    ...pts.map((p) => Math.abs(p.netCashflowRmb))
  );

  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3 space-y-2 tabular-nums">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1 font-semibold text-[#111827]">
          <Ship className="h-3.5 w-3.5 text-[#111827]" />
          <span>12 个月动态现金流（M1–M12）</span>
        </span>
        <DataSourcePill tag={cf.dataSource} />
      </div>

      {/* Compact Bidirectional Monthly Net Cashflow Bars */}
      <div className="rounded-lg border border-[#E5E7EB] bg-white px-2 py-2.5">
        <div className="grid grid-cols-12 gap-1 items-center h-20">
          {pts.map((pt) => {
            const pct = Math.max(
              8,
              Math.round((Math.abs(pt.netCashflowRmb) / maxAbsNet) * 100)
            );
            const isPos = pt.netCashflowRmb >= 0;
            const isM4 = pt.month === 4;
            return (
              <div
                key={pt.month}
                title={`M${pt.month}：净现金流 ${
                  isPos ? "+" : ""
                }¥${pt.netCashflowRmb.toLocaleString()} | 累计 ¥${pt.cumulativeCashflowRmb.toLocaleString()} | ${
                  pt.milestoneNote
                }`}
                className="flex flex-col items-center h-full justify-between"
              >
                {/* Positive half */}
                <div className="flex-1 w-full flex items-end justify-center">
                  {isPos && (
                    <div
                      style={{ height: `${pct}%` }}
                      className="w-full max-w-[14px] rounded-t-sm bg-emerald-500/85"
                    />
                  )}
                </div>
                <div className="h-[1px] w-full bg-[#E5E7EB]" />
                {/* Negative half */}
                <div className="flex-1 w-full flex items-start justify-center">
                  {!isPos && (
                    <div
                      style={{ height: `${pct}%` }}
                      className={`w-full max-w-[14px] rounded-b-sm ${
                        isM4 ? "bg-red-500" : "bg-amber-400"
                      }`}
                    />
                  )}
                </div>
                <span
                  className={`mt-1 text-[8.5px] leading-none ${
                    isM4
                      ? "font-bold text-red-600"
                      : "text-[#9CA3AF]"
                  }`}
                >
                  {pt.month}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[#4B5563]">
        <span>
          <strong className="text-red-600">M4 二次补货死亡谷</strong> · 峰值占用{" "}
          <strong className="text-[#111827]">
            ¥{cf.peakCashTroughRmb.toLocaleString()}
          </strong>
        </span>
        <span>
          回正{" "}
          <strong className="text-[#111827]">
            {cf.cashBreakevenMonth !== null ? `M${cf.cashBreakevenMonth}` : ">M12"}
          </strong>
        </span>
      </div>
      {cf.agedInventoryWarning && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] text-amber-800">
          ⚠️ 监测到 180/270 天长仓库龄风险，建议压降首单或加速周转。
        </div>
      )}
    </div>
  );
}

export function EvaluationPanel({
  evaluation,
  linkedSku,
  linkedProductId,
  approving,
  open,
  onToggleOpen,
  onApprove,
}: Props) {
  const { quantDecision, isVetoed } = evaluation;
  const [inspectSite, setInspectSite] = useState<"UK" | "DE">(
    quantDecision.primarySite
  );

  const primaryQuant =
    quantDecision.primarySite === "DE" ? quantDecision.de : quantDecision.uk;
  const activeInspectQuant =
    inspectSite === "DE" ? quantDecision.de : quantDecision.uk;

  const overallStyle = getVerdictStyle(quantDecision.overallVerdict);
  const isPending = quantDecision.overallVerdict === "PENDING";
  const isRejected = quantDecision.overallVerdict === "REJECT" || isVetoed;
  const approveDisabled = approving || isRejected || isPending;

  // Enriched strategy headline combining portfolio recommendation + pocket range
  const recPocket = primaryQuant.pocketResult.recommendedPocket;
  const strategyHeadline =
    quantDecision.strategyTrack === "AIR_FAST_TRACK"
      ? `✈️ 空运快反 ${primaryQuant.cashflow.recommendedSafeBatchUnits} 件 · ${quantDecision.portfolioRecommendation.label.replace(/^[^\s]+\s*/, "")}`
      : recPocket && quantDecision.portfolioRecommendation.bestPlanKey !== "HOLD"
      ? `${quantDecision.portfolioRecommendation.label}（${recPocket.priceRangeLabel}）`
      : quantDecision.portfolioRecommendation.label;

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggleOpen}
        aria-label="展开投研级量化立项书"
        className="fixed right-6 top-[168px] xl:top-[124px] z-30 inline-flex items-center gap-2.5 rounded-full border border-[#E5E7EB] bg-white/95 backdrop-blur-md px-4 py-2 text-xs font-semibold text-[#111827] shadow-[0_6px_20px_rgba(0,0,0,0.08)] hover:border-[#111827] hover:bg-[#111827] hover:text-white transition cursor-pointer group tabular-nums"
      >
        <span className={`h-2 w-2 rounded-full ${overallStyle.dotClass}`} />
        <BarChart3 className="h-3.5 w-3.5 text-[#6B7280] group-hover:text-white/80 transition" />
        <span>
          立项书 · {overallStyle.shortLabel} · ROIC{" "}
          {primaryQuant.cashflow.annualizedRoicPct.toFixed(0)}%
        </span>
        <PanelRightOpen className="h-3.5 w-3.5 text-[#9CA3AF] group-hover:text-white transition" />
      </button>
    );
  }

  return (
    <aside
      aria-label="投研级量化立项书"
      className="fixed right-6 top-[168px] xl:top-[124px] z-30 w-[372px] max-w-[calc(100vw-2rem)]"
    >
      <div className="max-h-[calc(100vh-190px)] xl:max-h-[calc(100vh-148px)] overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-4 sm:p-5 shadow-[0_8px_30px_rgba(0,0,0,0.06)] space-y-4">
        {/* 1. Top Verdict & Strategy Passport Header */}
        <div className="border-b border-[#E5E7EB] pb-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-xs font-semibold text-[#111827] truncate">
                投研级量化立项书
              </span>
              <span className="rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-1.5 py-0.5 text-[10px] font-medium text-[#4B5563]">
                {quantDecision.strategyTrack === "AIR_FAST_TRACK"
                  ? "✈️ 空运快反"
                  : "🚢 海运长线"}
              </span>
            </div>
            <button
              type="button"
              onClick={onToggleOpen}
              title="收起立项书"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-1 text-[11px] font-medium text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
            >
              <span>收起</span>
              <X className="h-3 w-3" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 tabular-nums">
            <span
              className={`inline-flex items-center rounded-xl border px-3 py-1 text-sm font-bold ${overallStyle.pillClass}`}
            >
              {overallStyle.label}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 text-[10.5px] font-medium text-[#374151]">
              <span>置信度 {primaryQuant.cleanResult.dataConfidencePct}%</span>
              <DataSourcePill tag={primaryQuant.cleanResult.dataSource} />
            </span>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-[11.5px] font-medium text-[#111827] leading-snug">
            {strategyHeadline}
          </div>
        </div>

        {/* 2. UK vs DE Independent Dual-Site Comparison Cards */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#111827]">
              🇬🇧 UK vs 🇩🇪 DE 独立双站量化对比
            </span>
            <span className="text-[10px] text-[#6B7280]">
              1,000 次耦合蒙特卡洛
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <SiteQuantCard data={quantDecision.uk} />
            <SiteQuantCard data={quantDecision.de} />
          </div>
        </div>

        {/* Site Inspector Selector for Cashflow / Gates / Actionable Fixes */}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <span className="text-[11px] font-medium text-[#6B7280]">
            查看明细站点：
          </span>
          <div className="inline-flex rounded-lg border border-[#E5E7EB] bg-[#F3F4F6] p-0.5 text-[11px]">
            {(["UK", "DE"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setInspectSite(s)}
                className={`rounded-md px-2.5 py-0.5 font-medium transition cursor-pointer ${
                  inspectSite === s
                    ? "bg-white text-[#111827] border border-[#E5E7EB]"
                    : "border border-transparent text-[#6B7280] hover:text-[#111827]"
                }`}
              >
                {s === "UK" ? "🇬🇧 英国 UK" : "🇩🇪 德国 DE"}
              </button>
            ))}
          </div>
        </div>

        {/* 3. Dynamic 12-Month Cashflow / 60-Day Air Turnaround */}
        <CashflowChart data={activeInspectQuant} />

        {/* 4. Hard Red-Line Gate Checklist */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#111827]">
              <ShieldAlert className="h-3.5 w-3.5 text-[#111827]" />
              <span>硬红线门禁体检（{inspectSite}）</span>
            </span>
            <span className="text-[10px] text-[#6B7280] tabular-nums">
              {
                activeInspectQuant.gateChecks.filter(
                  (g) => g.status === "PASS" || g.status === "EXEMPT"
                ).length
              }
              /{activeInspectQuant.gateChecks.length} 通过
            </span>
          </div>

          <div className="space-y-1.5">
            {activeInspectQuant.gateChecks.map((gate) => {
              const isPass = gate.status === "PASS";
              const isExempt = gate.status === "EXEMPT";
              const isHardFail = gate.status === "FAIL" && gate.impact === "REJECT";
              const isPendingFail = gate.status === "FAIL" && gate.impact === "PENDING";

              return (
                <div
                  key={gate.code}
                  className={`rounded-xl border px-2.5 py-2 text-[10.5px] leading-snug ${
                    isPass
                      ? "border-[#E5E7EB] bg-white"
                      : isExempt
                      ? "border-[#BFDBFE] bg-[#F0F7FF]/50"
                      : isHardFail
                      ? "border-red-200 bg-red-50/70"
                      : isPendingFail
                      ? "border-slate-200 bg-slate-50"
                      : "border-amber-200 bg-amber-50/70"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="font-semibold text-[#111827] inline-flex items-center gap-1 min-w-0">
                      {isPass ? (
                        <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600" />
                      ) : isExempt ? (
                        <Check className="h-3 w-3 shrink-0 text-[#0071E3]" />
                      ) : (
                        <AlertTriangle
                          className={`h-3 w-3 shrink-0 ${
                            isHardFail
                              ? "text-red-600"
                              : isPendingFail
                              ? "text-slate-500"
                              : "text-amber-600"
                          }`}
                        />
                      )}
                      <span className="truncate">{gate.title}</span>
                    </span>
                    <DataSourcePill tag={gate.dataSource} />
                  </div>
                  <div className="mt-1 text-[10px] text-[#4B5563] tabular-nums">
                    实测/当前：<strong className="text-[#111827]">{gate.actualValue}</strong>
                  </div>
                  {!isPass && (
                    <p
                      className={`mt-0.5 text-[10px] ${
                        isHardFail
                          ? "text-red-700"
                          : isPendingFail
                          ? "text-slate-600"
                          : "text-amber-900"
                      }`}
                    >
                      {gate.reason}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 5. Reverse Actionable Fix Solver (4 Equations) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#111827]">
              <Wrench className="h-3.5 w-3.5 text-[#0071E3]" />
              <span>逆向破局求解器（4 条量化方程）</span>
            </span>
            <DataSourcePill tag="CALCULATED" />
          </div>
          <div className="space-y-1.5">
            {activeInspectQuant.actionableFixes.map((fix) => (
              <div
                key={fix.code}
                className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-[10.5px] leading-snug tabular-nums"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#111827]">{fix.title}</span>
                  {fix.estimated12mGainRmb > 0 && (
                    <span className="shrink-0 rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-700">
                      +¥{fix.estimated12mGainRmb.toLocaleString()}/年
                    </span>
                  )}
                </div>
                <div className="mt-0.5 font-medium text-[#111827]">
                  {fix.targetValueText}
                </div>
                <div className="mt-0.5 text-[10px] text-[#6B7280]">
                  {fix.impactText}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 6. Dual-Site Portfolio Synergy Comparison Strip */}
        <div className="space-y-2">
          <div className="flex items-center gap-1 text-xs font-semibold text-[#111827]">
            <Layers className="h-3.5 w-3.5 text-[#111827]" />
            <span>双站组合方案对比</span>
          </div>
          <div className="grid grid-cols-3 gap-1.5 tabular-nums">
            {quantDecision.portfolioPlans.map((plan) => {
              const isBest =
                quantDecision.portfolioRecommendation.bestPlanKey === plan.planKey;
              return (
                <div
                  key={plan.planKey}
                  className={`rounded-xl border p-2 text-center ${
                    isBest
                      ? "border-[#111827] bg-[#111827] text-white"
                      : "border-[#E5E7EB] bg-[#F9FAFB] text-[#111827]"
                  }`}
                >
                  <div className="text-[10px] font-semibold truncate">
                    {plan.planKey === "UK_ONLY"
                      ? "单攻 UK"
                      : plan.planKey === "DE_ONLY"
                      ? "单攻 DE"
                      : "UK+DE 协同"}
                  </div>
                  <div
                    className={`mt-1 text-xs font-bold ${
                      isBest
                        ? "text-emerald-300"
                        : plan.annualizedRoicPct >= 100
                        ? "text-emerald-700"
                        : "text-[#111827]"
                    }`}
                  >
                    {plan.annualizedRoicPct.toFixed(0)}%
                  </div>
                  <div
                    className={`text-[9px] ${
                      isBest ? "text-white/75" : "text-[#6B7280]"
                    }`}
                  >
                    峰值 ¥{(plan.peakCashTroughRmb / 10000).toFixed(1)}万
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 7. Bottom Approval CTA */}
        <div className="border-t border-[#E5E7EB] pt-3.5 space-y-2">
          {linkedSku ? (
            <Link
              href={
                linkedProductId
                  ? `/products?open=${encodeURIComponent(linkedProductId)}`
                  : "/products"
              }
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100/80 transition"
            >
              <Package className="h-4 w-4" />
              <span>已立项入库 · 查看 SKU {linkedSku}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          ) : (
            <button
              type="button"
              onClick={onApprove}
              disabled={approveDisabled}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0071E3] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0077ED] transition disabled:bg-[#E5E7EB] disabled:text-[#9CA3AF] cursor-pointer disabled:cursor-not-allowed"
            >
              {approving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Package className="h-4 w-4" />
              )}
              <span>
                {approving
                  ? "正在立项入库..."
                  : isPending
                  ? "请先补足有效清洗样本"
                  : isRejected
                  ? "命中硬红线 · 整改后可立项"
                  : "确认立项 · 同步至商品中心"}
              </span>
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
