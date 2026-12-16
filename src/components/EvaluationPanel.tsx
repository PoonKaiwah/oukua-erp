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
} from "lucide-react";
import type { EvaluationResult, ResearchStatus } from "@/lib/evaluation";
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

export function EvaluationPanel({
  evaluation,
  status,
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
    isVetoed,
    vetoReasons,
    scores,
    scoring4D,
    onsite,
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
    : `${totalScore}分 (${grade}级)`;

  // Collapsed State: sleek floating capsule fixed at top-right right below sticky header bars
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

  // Expanded State: true fixed floating panel (right-6 top-[124px] w-[360px]) with internal scroll
  return (
    <aside
      aria-label="总体选品评估报告"
      className="fixed right-6 top-[168px] xl:top-[124px] z-30 w-[360px] max-w-[calc(100vw-2rem)]"
    >
      <div className="max-h-[calc(100vh-190px)] xl:max-h-[calc(100vh-148px)] overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-[0_8px_30px_rgba(0,0,0,0.06)]">
        {/* Clean Minimal Score Header + Collapse Button */}
        <div className="border-b border-[#E5E7EB] pb-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold text-[#111827] truncate">
                总体选品评估报告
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

          {isPendingCompetitors ? (
            <div className="mt-3.5">
              <div className="text-xl font-semibold tracking-tight text-[#475569]">
                待补充竞品
              </div>
              <div className="mt-1 text-xs font-medium text-[#111827] tabular-nums">
                周期与合规初筛 {totalScore} / 45 分
              </div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[#6B7280]">
                请在左侧「区块 B」通过 Chrome 插件推送或录入至少 1 条竞品，系统将自动计算最终 S/A/C 评级。
              </p>
            </div>
          ) : (
            <>
              <div className="mt-3.5 flex items-baseline gap-1.5 tabular-nums">
                <span
                  className={`text-4xl font-semibold tracking-tight ${
                    isVetoed ? "text-red-600" : "text-[#111827]"
                  }`}
                >
                  {totalScore}
                </span>
                <span className="text-xs text-[#9CA3AF]">/ 100 分</span>
              </div>

              <div className="mt-1.5 text-xs font-semibold text-[#111827]">
                {evaluation.gradeLabel}
              </div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-[#6B7280]">
                {evaluation.actionAdvice}
              </p>
            </>
          )}
        </div>

        {/* UK & DE Dual-Site Side-by-Side Independent Margin Comparison */}
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium text-[#6B7280]">
              英德双站独立毛利率对比
            </span>
            <span className="text-[10.5px] text-[#9CA3AF]">实时联动 VAT</span>
          </div>
          <div className="grid grid-cols-2 gap-2 tabular-nums">
            <div
              className={`rounded-xl border p-2.5 ${
                uk.marginWarning
                  ? "border-red-200/80 bg-red-50/40"
                  : "border-[#E5E7EB] bg-[#F9FAFB]"
              }`}
            >
              <div className="flex items-center justify-between text-[10.5px] text-[#6B7280]">
                <span>英国站 UK</span>
                <span>20% VAT</span>
              </div>
              <div
                className={`mt-1 text-base font-semibold ${
                  uk.marginWarning ? "text-red-600" : "text-[#111827]"
                }`}
              >
                {uk.marginPct.toFixed(1)}%
              </div>
              <div className="mt-0.5 text-[11px] text-[#6B7280]">
                净利 ¥{uk.netProfitRmb.toFixed(1)} / 件
              </div>
              <div className="mt-1 border-t border-gray-200/80 pt-1 text-[10px] text-[#6B7280] space-y-0.5">
                <div>
                  保本价{" "}
                  <strong className="text-[#111827]">
                    {uk.breakEvenPrice > 0 ? `£${uk.breakEvenPrice.toFixed(2)}` : "--"}
                  </strong>
                </div>
                <div>
                  ACOS红线{" "}
                  <strong className="text-red-700">
                    {uk.targetPrice > 0 ? `${uk.maxBreakEvenAcosPct.toFixed(1)}%` : "--"}
                  </strong>
                </div>
              </div>
            </div>

            <div
              className={`rounded-xl border p-2.5 ${
                de.marginWarning
                  ? "border-red-200/80 bg-red-50/40"
                  : "border-[#E5E7EB] bg-[#F9FAFB]"
              }`}
            >
              <div className="flex items-center justify-between text-[10.5px] text-[#6B7280]">
                <span>德国站 DE</span>
                <span>19% VAT</span>
              </div>
              <div
                className={`mt-1 text-base font-semibold ${
                  de.marginWarning ? "text-red-600" : "text-[#111827]"
                }`}
              >
                {de.marginPct.toFixed(1)}%
              </div>
              <div className="mt-0.5 text-[11px] text-[#6B7280]">
                净利 ¥{de.netProfitRmb.toFixed(1)} / 件
              </div>
              <div className="mt-1 border-t border-gray-200/80 pt-1 text-[10px] text-[#6B7280] space-y-0.5">
                <div>
                  保本价{" "}
                  <strong className="text-[#111827]">
                    {de.breakEvenPrice > 0 ? `€${de.breakEvenPrice.toFixed(2)}` : "--"}
                  </strong>
                </div>
                <div>
                  ACOS红线{" "}
                  <strong className="text-red-700">
                    {de.targetPrice > 0 ? `${de.maxBreakEvenAcosPct.toFixed(1)}%` : "--"}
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
                压寸至「{profit.fbaAnalysis.thresholdAlerts[0].targetTierLabel}」可省 £
                {profit.fbaAnalysis.thresholdAlerts[0].ukSavingsGbp.toFixed(2)} / €
                {profit.fbaAnalysis.thresholdAlerts[0].deSavingsEur.toFixed(2)}
              </span>
            </div>
          )}
        </div>

        {/* Veto Alert / Pre-check Reminder */}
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

        {/* 100-Point 4D Sea-Freight Risk Score Breakdown (25 / 25 / 30 / 20) */}
        <div className="mt-4 space-y-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#6B7280]">
              英德海运风控 100 分明细
              {isVetoed && !isPendingCompetitors ? "（解除否决后生效）" : ""}
            </span>
            <span className="text-[10.5px] tabular-nums text-[#9CA3AF]">
              S≥80 · A 60-79 · C&lt;60
            </span>
          </div>

          <ScoreBar
            label="周期确定性与海运窗口"
            score={scoring4D.cycleSeaWindow.score}
            max={25}
            warn={scoring4D.shortTermFadPenalty > 0}
            details={scoring4D.cycleSeaWindow.details}
          />

          <ScoreBar
            label="供给壁垒与微创新空间"
            score={scoring4D.supplyInnovation.score}
            max={25}
            muted={isPendingCompetitors}
            details={scoring4D.supplyInnovation.details}
          />

          <ScoreBar
            label="泡重比与英德抗压利润"
            score={scoring4D.profitVolumetric.score}
            max={30}
            warn={profit.marginWarning || scoring4D.seaFreightRatioWarning}
            details={scoring4D.profitVolumetric.details}
          />

          <ScoreBar
            label="物理结构与英德合规安全"
            score={scoring4D.complianceSafety.score}
            max={20}
            warn={scoring4D.complianceSafety.score < 14}
            details={scoring4D.complianceSafety.details}
          />

          {/* Explicit Risk Alerts (Short-Term Fad / Sea-Freight Ratio >15% / High-Compliance Triggers) */}
          {(scoring4D.shortTermFadPenalty > 0 ||
            scoring4D.seaFreightRatioWarning ||
            scoring4D.complianceRiskAlerts.length > 0) && (
            <div className="rounded-xl border border-amber-200/90 bg-amber-50/75 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-900">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                <span>海运与合规风控扣分提示</span>
              </div>
              <ul className="space-y-1 text-[11px] text-amber-900/90 leading-snug list-disc pl-4">
                {scoring4D.cycleSeaWindow.warnings.map((w, i) => (
                  <li key={`cw-${i}`}>{w}</li>
                ))}
                {scoring4D.profitVolumetric.warnings.map((w, i) => (
                  <li key={`pw-${i}`}>{w}</li>
                ))}
                {scoring4D.complianceRiskAlerts.map((w, i) => (
                  <li key={`sw-${i}`}>{w}</li>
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
              {approving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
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
