"use client";

import Link from "next/link";
import {
  Loader2,
  Package,
  AlertCircle,
  ArrowRight,
  Check,
  Info,
  X,
  BarChart3,
  PanelRightOpen,
  Ship,
  AlertTriangle,
  ShieldAlert,
} from "lucide-react";
import type {
  EvaluationResult,
  MarketplaceEvaluation,
  ResearchStatus,
} from "@/lib/evaluation";
import { GradeBadge } from "./Badges";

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

function ScoreBar({
  label,
  score,
  max,
  details,
  warn,
  muted,
}: {
  label: string;
  score: number;
  max: number;
  details: string;
  warn?: boolean;
  muted?: boolean;
}) {
  const pct = max > 0 ? Math.min(100, Math.round((score / max) * 100)) : 0;
  return (
    <div>
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-[#111827]">{label}</span>
        <span className="font-semibold tabular-nums text-[#111827]">
          {score}{" "}
          <span className="font-normal text-[#9CA3AF]">/ {max} 分</span>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#F3F4F6]">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            warn ? "bg-red-500" : muted ? "bg-[#94A3B8]" : "bg-[#111827]"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-[#6B7280]">
        {details}
      </p>
    </div>
  );
}

function miniGradeBadge(ev: MarketplaceEvaluation) {
  if (ev.grade === "PENDING_COMPETITORS") {
    return (
      <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
        待补样本
      </span>
    );
  }
  if (ev.grade === "S") {
    return (
      <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
        S级 · {ev.rawScore}分
      </span>
    );
  }
  if (ev.grade === "A") {
    return (
      <span className="rounded border border-[#BFDBFE] bg-[#F0F7FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#0071E3]">
        A级 · {ev.rawScore}分
      </span>
    );
  }
  return (
    <span className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
      {ev.isGradeCapped ? `C熔断 · 原${ev.rawScore}分` : `C级 · ${ev.rawScore}分`}
    </span>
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
  const {
    grade,
    totalScore,
    rawScore,
    isVetoed,
    vetoReasons,
    isGradeCapped,
    capReasons,
    strategyBadge,
    scoring5D,
    ukEvaluation,
    deEvaluation,
    profit,
    seaFreight,
  } = evaluation;

  const isPendingCompetitors = grade === "PENDING_COMPETITORS";
  const uk = profit.uk;
  const de = profit.de;
  const approveDisabled = approving || isVetoed || isPendingCompetitors;

  const capsuleDotClass = isPendingCompetitors
    ? "bg-[#64748B]"
    : isVetoed
    ? "bg-red-500"
    : grade === "S"
    ? "bg-emerald-500"
    : grade === "A"
    ? "bg-[#0071E3]"
    : "bg-amber-500";

  const capsuleSummary = isPendingCompetitors
    ? `待补充竞品 (${totalScore}分)`
    : isVetoed
    ? "0分 (淘汰)"
    : isGradeCapped
    ? `${totalScore}分 (C·熔断)`
    : `${totalScore}分 (${grade}级)`;

  if (!open) {
    return (
      <button
        type="button"
        onClick={onToggleOpen}
        aria-label="展开总体选品评估报告"
        className="fixed right-6 top-[168px] xl:top-[124px] z-30 inline-flex items-center gap-2.5 rounded-full border border-[#E5E7EB] bg-white/95 backdrop-blur-md px-4 py-2 text-xs font-semibold text-[#111827] shadow-[0_6px_20px_rgba(0,0,0,0.08)] hover:border-[#111827] hover:bg-[#111827] hover:text-white transition cursor-pointer group tabular-nums"
      >
        <span className={`h-2 w-2 rounded-full ${capsuleDotClass}`} />
        <BarChart3 className="h-3.5 w-3.5 text-[#6B7280] group-hover:text-white/80 transition" />
        <span>评估报告 · {capsuleSummary}</span>
        <PanelRightOpen className="h-3.5 w-3.5 text-[#9CA3AF] group-hover:text-white transition" />
      </button>
    );
  }

  const allDimWarnings = [
    ...scoring5D.demandCycle.warnings,
    ...scoring5D.competitionEntry.warnings,
    ...scoring5D.differentiationMoat.warnings,
    ...scoring5D.profitRoi.warnings,
    ...scoring5D.compliancePhysics.warnings,
  ];

  return (
    <aside
      aria-label="总体选品评估报告"
      className="fixed right-6 top-[168px] xl:top-[124px] z-30 w-[372px] max-w-[calc(100vw-2rem)]"
    >
      <div className="max-h-[calc(100vh-190px)] xl:max-h-[calc(100vh-148px)] overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-[0_8px_30px_rgba(0,0,0,0.06)]">
        {/* Header + Strategy Badge */}
        <div className="border-b border-[#E5E7EB] pb-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-[#111827] truncate">
                五维商业决策评估报告
              </span>
              <GradeBadge grade={grade} />
            </div>
            <button
              type="button"
              onClick={onToggleOpen}
              title="收起评估报告（释放主内容区横向视野）"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-1 text-[11px] font-medium text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
            >
              <span>收起</span>
              <X className="h-3 w-3" />
            </button>
          </div>

          {/* Launch Strategy Recommendation Pill */}
          <div className="mt-2.5">
            <span
              className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                isVetoed
                  ? "border-red-200 bg-red-50 text-red-700"
                  : isGradeCapped
                  ? "border-amber-200 bg-amber-50 text-amber-800"
                  : grade === "S" || grade === "A"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-[#E5E7EB] bg-[#F9FAFB] text-[#374151]"
              }`}
            >
              {strategyBadge}
            </span>
          </div>

          {isPendingCompetitors ? (
            <div className="mt-3">
              <div className="text-xl font-semibold tracking-tight text-[#475569]">
                待补充竞品
              </div>
              <div className="mt-1 text-xs font-medium text-[#111827] tabular-nums">
                需求周期与合规初筛 {totalScore} / 35 分
              </div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[#6B7280]">
                请在左侧区块 B 推送或录入至少 1 条竞品，系统将自动按 UK / DE 双站独立执行五维风控评估。
              </p>
            </div>
          ) : (
            <>
              <div className="mt-3 flex items-baseline gap-1.5 tabular-nums">
                <span
                  className={`text-4xl font-semibold tracking-tight ${
                    isVetoed
                      ? "text-red-600"
                      : isGradeCapped
                      ? "text-amber-700"
                      : "text-[#111827]"
                  }`}
                >
                  {totalScore}
                </span>
                <span className="text-xs text-[#9CA3AF]">/ 100 分</span>
                {isGradeCapped && (
                  <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-900">
                    原{rawScore}分 · 熔断封顶C
                  </span>
                )}
              </div>

              <div className="mt-1 text-xs font-semibold text-[#111827]">
                {evaluation.gradeLabel}
              </div>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#6B7280]">
                {evaluation.actionAdvice}
              </p>
            </>
          )}
        </div>

        {/* Commercial Risk-Control Grade Cap Banner */}
        {!isPendingCompetitors && capReasons.length > 0 && (
          <div className="mt-3.5 rounded-xl border border-amber-300/90 bg-amber-50/85 p-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-700" />
              <span>
                商业风控熔断原因（原始 {rawScore} 分 → 触发站封顶 C 级）
              </span>
            </div>
            <ul className="mt-1.5 space-y-1 text-[11px] text-amber-950/90 list-disc pl-4 leading-snug">
              {capReasons.map((reason, idx) => (
                <li key={idx}>{reason}</li>
              ))}
            </ul>
            <p className="mt-2 border-t border-amber-200/80 pt-1.5 text-[10.5px] text-amber-900">
              <strong>破局建议：</strong>优先核查按中位价售卖时的拿货价/包材降本空间，或在区块 B 沉淀差评痛点与防比价 Bundle 方案。
            </p>
          </div>
        )}

        {/* UK & DE Dual-Site Independent Rating & Stress Margin Cards */}
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-[#6B7280]">
              英德双站独立评级与实战抗压
            </span>
            <span className="text-[10.5px] text-[#9CA3AF]">
              {profit.certAmortizationRmb > 0
                ? `含认证摊销 ¥${profit.certAmortizationRmb}/件`
                : "实时联动 VAT"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 tabular-nums">
            {/* UK Card */}
            <div
              className={`rounded-xl border p-2.5 ${
                uk.marginWarning || ukEvaluation.isGradeCapped
                  ? "border-amber-200/90 bg-amber-50/30"
                  : "border-[#E5E7EB] bg-[#F9FAFB]"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-[#111827]">
                  🇬🇧 UK
                </span>
                {miniGradeBadge(ukEvaluation)}
              </div>

              <div className="mt-1.5 flex items-baseline justify-between">
                <span
                  className={`text-base font-semibold ${
                    uk.marginWarning ? "text-red-600" : "text-[#111827]"
                  }`}
                >
                  {uk.stressedMarginPct.toFixed(1)}%
                </span>
                <span className="text-[10.5px] text-[#6B7280]">
                  ¥{uk.stressedNetProfitRmb.toFixed(1)}/件
                </span>
              </div>

              <div className="mt-1.5 border-t border-gray-200/80 pt-1.5 text-[10px] text-[#4B5563] space-y-0.5">
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">中位价 P50</span>
                  <strong className="text-[#111827]">
                    {uk.medianPrice !== null ? `£${uk.medianPrice.toFixed(2)}` : "--"}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">中位价净利</span>
                  <strong
                    className={
                      uk.marginAtMedianPct !== null && uk.marginAtMedianPct < 10
                        ? "text-red-600"
                        : "text-[#111827]"
                    }
                  >
                    {uk.marginAtMedianPct !== null
                      ? `${uk.marginAtMedianPct.toFixed(1)}%`
                      : "--"}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">弱竞品 / P50评</span>
                  <strong className="text-[#111827]">
                    {ukEvaluation.weakCompetitorCount}条 /{" "}
                    {ukEvaluation.medianReviewsCount}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">单件 ROI</span>
                  <strong
                    className={
                      uk.unitRoiPct < 45 ? "text-amber-700" : "text-emerald-700"
                    }
                  >
                    {uk.unitRoiPct.toFixed(0)}%
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">保本 / ACOS</span>
                  <strong className="text-[#111827]">
                    {uk.breakEvenPrice > 0 ? `£${uk.breakEvenPrice.toFixed(1)}` : "--"}{" "}
                    /{" "}
                    <span
                      className={
                        uk.maxBreakEvenAcosPct < 22 ? "text-red-600" : "text-[#111827]"
                      }
                    >
                      {uk.targetPrice > 0 ? `${uk.maxBreakEvenAcosPct.toFixed(0)}%` : "--"}
                    </span>
                  </strong>
                </div>
              </div>
            </div>

            {/* DE Card */}
            <div
              className={`rounded-xl border p-2.5 ${
                de.marginWarning || deEvaluation.isGradeCapped
                  ? "border-amber-200/90 bg-amber-50/30"
                  : "border-[#E5E7EB] bg-[#F9FAFB]"
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-semibold text-[#111827]">
                  🇩🇪 DE
                </span>
                {miniGradeBadge(deEvaluation)}
              </div>

              <div className="mt-1.5 flex items-baseline justify-between">
                <span
                  className={`text-base font-semibold ${
                    de.marginWarning ? "text-red-600" : "text-[#111827]"
                  }`}
                >
                  {de.stressedMarginPct.toFixed(1)}%
                </span>
                <span className="text-[10.5px] text-[#6B7280]">
                  ¥{de.stressedNetProfitRmb.toFixed(1)}/件
                </span>
              </div>

              <div className="mt-1.5 border-t border-gray-200/80 pt-1.5 text-[10px] text-[#4B5563] space-y-0.5">
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">中位价 P50</span>
                  <strong className="text-[#111827]">
                    {de.medianPrice !== null ? `€${de.medianPrice.toFixed(2)}` : "--"}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">中位价净利</span>
                  <strong
                    className={
                      de.marginAtMedianPct !== null && de.marginAtMedianPct < 10
                        ? "text-red-600"
                        : "text-[#111827]"
                    }
                  >
                    {de.marginAtMedianPct !== null
                      ? `${de.marginAtMedianPct.toFixed(1)}%`
                      : "--"}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">弱竞品 / P50评</span>
                  <strong className="text-[#111827]">
                    {deEvaluation.weakCompetitorCount}条 /{" "}
                    {deEvaluation.medianReviewsCount}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">单件 ROI</span>
                  <strong
                    className={
                      de.unitRoiPct < 45 ? "text-amber-700" : "text-emerald-700"
                    }
                  >
                    {de.unitRoiPct.toFixed(0)}%
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">保本 / ACOS</span>
                  <strong className="text-[#111827]">
                    {de.breakEvenPrice > 0 ? `€${de.breakEvenPrice.toFixed(1)}` : "--"}{" "}
                    /{" "}
                    <span
                      className={
                        de.maxBreakEvenAcosPct < 22 ? "text-red-600" : "text-[#111827]"
                      }
                    >
                      {de.targetPrice > 0 ? `${de.maxBreakEvenAcosPct.toFixed(0)}%` : "--"}
                    </span>
                  </strong>
                </div>
              </div>
            </div>
          </div>

          {/* Sea Freight Reverse Gate & FBA Threshold Micro-Alerts */}
          {seaFreight.hasOverdue && (
            <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50/80 p-2.5 text-[11px] text-red-800">
              <Ship className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
              <span className="leading-snug">
                <strong>海运死线已超：</strong>赶不上海运，需按空运重算或放弃。
              </span>
            </div>
          )}
          {!seaFreight.hasOverdue && seaFreight.hasUrgent && (
            <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/80 p-2.5 text-[11px] text-amber-800">
              <Ship className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span className="leading-snug">
                <strong>海运排期紧急：</strong>距 1688 下单死线不足 7 天。
              </span>
            </div>
          )}
          {profit.fbaAnalysis.thresholdAlerts.length > 0 && (
            <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-200/90 bg-amber-50/60 p-2.5 text-[11px] text-amber-900 tabular-nums">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span className="leading-snug">
                压寸/减重至「{profit.fbaAnalysis.thresholdAlerts[0].targetTierLabel}」可省 £
                {profit.fbaAnalysis.thresholdAlerts[0].ukSavingsGbp.toFixed(2)} / €
                {profit.fbaAnalysis.thresholdAlerts[0].deSavingsEur.toFixed(2)}
              </span>
            </div>
          )}
        </div>

        {/* Veto Alert */}
        {isVetoed && (
          <div
            className={`mt-4 rounded-xl border p-3.5 ${
              isPendingCompetitors
                ? "border-[#CBD5E1] bg-[#F8FAFC]"
                : "border-red-200/80 bg-red-50/70"
            }`}
          >
            <div
              className={`flex items-center gap-1.5 text-xs font-semibold ${
                isPendingCompetitors ? "text-[#475569]" : "text-red-700"
              }`}
            >
              {isPendingCompetitors ? (
                <Info className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>
                {isPendingCompetitors
                  ? "立项前待核查红线项"
                  : "已触发一票否决红线（0 分淘汰）"}
              </span>
            </div>
            <ul
              className={`mt-1.5 space-y-1 text-[11.5px] list-disc pl-4 ${
                isPendingCompetitors ? "text-[#475569]" : "text-red-700/90"
              }`}
            >
              {vetoReasons.map((reason, idx) => (
                <li key={idx} className="leading-relaxed">
                  {reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* 100-Point 5D Commercial Score Breakdown (20 / 25 / 15 / 25 / 15) */}
        <div className="mt-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#6B7280]">
              五维商业实战 100 分明细
              {isVetoed && !isPendingCompetitors ? "（解除否决后生效）" : ""}
            </span>
            <span className="text-[10.5px] tabular-nums text-[#9CA3AF]">
              20 / 25 / 15 / 25 / 15
            </span>
          </div>

          <ScoreBar
            label="市场需求与周期窗口"
            score={scoring5D.demandCycle.score}
            max={20}
            warn={scoring5D.demandCycle.warnings.length > 0}
            details={scoring5D.demandCycle.details}
          />

          <ScoreBar
            label="竞争格局与冷启动门槛"
            score={scoring5D.competitionEntry.score}
            max={25}
            muted={isPendingCompetitors}
            warn={scoring5D.competitionEntry.warnings.length > 0 && scoring5D.competitionEntry.score <= 10}
            details={scoring5D.competitionEntry.details}
          />

          <ScoreBar
            label="差异化与微创新护城河"
            score={scoring5D.differentiationMoat.score}
            max={15}
            muted={isPendingCompetitors}
            warn={scoring5D.differentiationMoat.score <= 4}
            details={scoring5D.differentiationMoat.details}
          />

          <ScoreBar
            label="真实价格带利润与 ROI"
            score={scoring5D.profitRoi.score}
            max={25}
            warn={profit.marginWarning || scoring5D.profitRoi.warnings.length > 0}
            details={scoring5D.profitRoi.details}
          />

          <ScoreBar
            label="物理属性与英德合规安全"
            score={scoring5D.compliancePhysics.score}
            max={15}
            warn={scoring5D.compliancePhysics.score < 10}
            details={scoring5D.compliancePhysics.details}
          />

          {allDimWarnings.length > 0 && (
            <div className="rounded-xl border border-amber-200/90 bg-amber-50/75 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-900">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                <span>维度风险与扣分预警</span>
              </div>
              <ul className="space-y-1 text-[11px] text-amber-900/90 leading-snug list-disc pl-4">
                {allDimWarnings.slice(0, 6).map((w, i) => (
                  <li key={`dw-${i}`}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Auto Diagnosis */}
        <div className="mt-4 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5">
          <div className="text-xs font-semibold text-[#111827] mb-1">
            综合诊断结论
          </div>
          <p className="text-[11.5px] leading-relaxed text-[#4B5563]">
            {evaluation.diagnosisText}
          </p>
        </div>

        {/* Linked SKU Box */}
        {linkedSku && (
          <div className="mt-3.5 rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-800">
                <Package className="h-3.5 w-3.5" />
                <span>已入库商品与包材中心</span>
              </div>
              <span className="rounded border border-emerald-200 bg-white px-2 py-0.5 font-mono text-xs font-semibold text-emerald-700">
                {linkedSku}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-3">
              <Link
                href={
                  linkedProductId
                    ? `/products?open=${encodeURIComponent(linkedProductId)}`
                    : "/products"
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
              >
                前往商品与包材
                <ArrowRight className="h-3 w-3" />
              </Link>
              <Link
                href="/operations"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0071E3] hover:underline"
              >
                查看海运排期
                <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </div>
        )}

        {/* Primary CTA */}
        <div className="mt-4">
          {linkedSku && linkedProductId ? (
            <Link
              href={`/products?open=${encodeURIComponent(linkedProductId)}`}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#111827] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#374151] transition"
            >
              <Check className="h-4 w-4" />
              <span>已立项 · 进入商品中心管理</span>
              <ArrowRight className="h-4 w-4" />
            </Link>
          ) : (
            <button
              type="button"
              onClick={onApprove}
              disabled={approveDisabled}
              className={`w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition ${
                approveDisabled
                  ? "border border-[#E5E7EB] bg-[#F3F4F6] text-[#9CA3AF] cursor-not-allowed"
                  : "bg-[#0071E3] text-white hover:bg-[#0077ED] cursor-pointer"
              }`}
            >
              {approving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              <span>
                {approving
                  ? "正在写入商品中心..."
                  : isPendingCompetitors
                  ? "请先补充竞品后再确认立项"
                  : isVetoed
                  ? "触发否决红线，暂不可立项"
                  : "确认立项并生成本地 SKU"}
              </span>
            </button>
          )}
          {!approveDisabled && !linkedSku && (
            <p className="mt-2 text-center text-[11px] text-[#9CA3AF]">
              确认后同步写入「商品与包材」（含 BOM / 合规 / 改款建议）与「运营工作台」海运排期看板
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}
