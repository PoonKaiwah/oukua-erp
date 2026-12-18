"use client";

import { useEffect, useState } from "react";
import {
  X,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Wallet,
  Calculator,
} from "lucide-react";
import type { SerializedResearch } from "@/lib/research-serializer";
import { NumberInput } from "./NumberInput";

interface Props {
  open: boolean;
  items: SerializedResearch[];
  onClose: () => void;
}

interface PortfolioCashflowResult {
  ok: boolean;
  projectCount: number;
  totalBudgetRmb: number;
  jointPeakCashTroughRmb: number;
  isCashflowBreached: boolean;
  firstBreachMonth: number | null;
  maxShortfallRmb: number;
  jointBreakevenMonth: number | null;
  jointAnnualNetProfitRmb: number;
  jointAnnualizedRoicPct: number;
  summaryText: string;
  combinedMonthlyCashflow: Array<{
    month: number;
    totalInflowRmb: number;
    totalOutflowRmb: number;
    netCashflowRmb: number;
    cumulativeCashflowRmb: number;
    remainingBudgetRmb: number;
    isBreached: boolean;
    shortfallRmb: number;
  }>;
  perProjectSummary: Array<{
    researchId: string;
    name: string;
    strategyTrack: string;
    selectedSites: string[];
    verdict: string;
    peakCashTroughRmb: number;
    cashBreakevenMonth: number | null;
    annualNetProfitRmb: number;
    annualizedRoicPct: number;
  }>;
}

export function PortfolioCashflowModal({ open, items, onClose }: Props) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [totalBudgetRmb, setTotalBudgetRmb] = useState<number>(80000);
  const [siteMode, setSiteMode] = useState<"PRIMARY" | "UK" | "DE" | "BOTH">(
    "PRIMARY"
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PortfolioCashflowResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setResult(null);
    const qualified = items
      .filter((i) => {
        const v = i.evaluation.quantDecision.overallVerdict;
        return v === "GO" || v === "CONDITIONAL";
      })
      .slice(0, 4)
      .map((i) => i.id);
    setSelectedIds(
      qualified.length > 0 ? qualified : items.slice(0, 3).map((i) => i.id)
    );
  }, [open, items]);

  if (!open) return null;

  const toggleId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSimulate = async () => {
    if (selectedIds.length === 0) {
      setError("请至少勾选 1 个候选选品课题。");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/research/portfolio-cashflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          researchIds: selectedIds,
          totalBudgetRmb,
          siteMode,
        }),
      });
      const json = (await res.json()) as PortfolioCashflowResult & {
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setError(json.error || "资金池叠峰校验失败，请重试。");
        return;
      }
      setResult(json);
    } catch {
      setError("网络异常，无法执行组合现金流叠加模拟。");
    } finally {
      setLoading(false);
    }
  };

  const maxAbsCumulative = result
    ? Math.max(
        1,
        result.totalBudgetRmb,
        ...result.combinedMonthlyCashflow.map((m) =>
          Math.abs(m.cumulativeCashflowRmb)
        )
      )
    : 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4 py-6 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F3F4F6] text-[#111827]">
              <Wallet className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#111827]">
                资金池组合叠峰校验（12 个月多项目现金流叠加）
              </h3>
              <p className="text-xs text-[#6B7280]">
                将多个候选品的 M1–M12 垫资、二次补货死亡谷与回款曲线叠加，提前预警是否穿仓与缺口金额
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#9CA3AF] hover:bg-[#F3F4F6] hover:text-[#111827] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Inputs: Total Budget + Site Mode + Candidate Picker */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
          <div className="sm:col-span-5">
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              总可用周转资金池 (¥ RMB)
            </label>
            <NumberInput
              min={1000}
              allowDecimal={false}
              emptyFallback={80000}
              value={totalBudgetRmb}
              onChange={(v) => setTotalBudgetRmb(Math.max(0, Math.round(v)))}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2 text-sm font-semibold tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="sm:col-span-7">
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              组合模拟站点口径
            </label>
            <div className="grid grid-cols-4 gap-1.5 text-xs">
              {(
                [
                  { key: "PRIMARY", label: "主推站点" },
                  { key: "UK", label: "仅 UK" },
                  { key: "DE", label: "仅 DE" },
                  { key: "BOTH", label: "UK+DE齐发" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setSiteMode(opt.key)}
                  className={`rounded-xl border px-2 py-2 font-medium transition cursor-pointer ${
                    siteMode === opt.key
                      ? "border-[#111827] bg-[#111827] text-white"
                      : "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F9FAFB]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#374151]">
              勾选拟同步启动的候选品（已选 {selectedIds.length} / {items.length}）
            </span>
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => setSelectedIds(items.map((i) => i.id))}
                className="text-[#0071E3] hover:underline cursor-pointer"
              >
                全选
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-[#6B7280] hover:underline cursor-pointer"
              >
                清空
              </button>
            </div>
          </div>

          <div className="max-h-44 overflow-y-auto rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-2 space-y-1.5">
            {items.map((item) => {
              const checked = selectedIds.includes(item.id);
              const q = item.evaluation.quantDecision;
              const pq = q.primarySite === "DE" ? q.de : q.uk;
              return (
                <label
                  key={item.id}
                  className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs cursor-pointer transition ${
                    checked
                      ? "border-[#111827] bg-white"
                      : "border-transparent bg-white/60 hover:bg-white"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleId(item.id)}
                      className="h-3.5 w-3.5 rounded border-[#D1D5DB] text-[#111827]"
                    />
                    <span className="font-medium text-[#111827] truncate">
                      {item.name}
                    </span>
                    <span className="shrink-0 text-[10.5px] text-[#6B7280]">
                      {q.strategyTrack === "AIR_FAST_TRACK" ? "✈️" : "🚢"}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5 text-[11px] tabular-nums text-[#6B7280]">
                    <span>
                      峰值 ¥{pq.cashflow.peakCashTroughRmb.toLocaleString()}
                    </span>
                    <span className="font-semibold text-[#111827]">
                      ROIC {pq.cashflow.annualizedRoicPct.toFixed(0)}%
                    </span>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => void handleSimulate()}
            disabled={loading || selectedIds.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2 text-xs font-semibold text-white hover:bg-[#374151] transition disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Calculator className="h-3.5 w-3.5" />
            )}
            <span>{loading ? "正在叠峰演算..." : "运行 12 个月资金池叠峰校验"}</span>
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            {error}
          </div>
        )}

        {/* Simulation Output */}
        {result && (
          <div className="space-y-4 border-t border-[#E5E7EB] pt-4 tabular-nums">
            <div
              className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs ${
                result.isCashflowBreached
                  ? "border-red-200 bg-red-50 text-red-800"
                  : "border-emerald-200 bg-emerald-50 text-emerald-800"
              }`}
            >
              {result.isCashflowBreached ? (
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600 mt-0.5" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              )}
              <div className="font-medium leading-relaxed">{result.summaryText}</div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <div className="text-[10.5px] text-[#6B7280]">联合峰值资金占用</div>
                <div
                  className={`mt-1 text-base font-bold ${
                    result.isCashflowBreached ? "text-red-600" : "text-[#111827]"
                  }`}
                >
                  ¥{result.jointPeakCashTroughRmb.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <div className="text-[10.5px] text-[#6B7280]">
                  {result.isCashflowBreached ? "最大穿仓缺口" : "预算安全垫"}
                </div>
                <div
                  className={`mt-1 text-base font-bold ${
                    result.isCashflowBreached ? "text-red-600" : "text-emerald-700"
                  }`}
                >
                  {result.isCashflowBreached
                    ? `-¥${result.maxShortfallRmb.toLocaleString()} (M${result.firstBreachMonth})`
                    : `+¥${Math.max(
                        0,
                        result.totalBudgetRmb - result.jointPeakCashTroughRmb
                      ).toLocaleString()}`}
                </div>
              </div>
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <div className="text-[10.5px] text-[#6B7280]">联合年化 ROIC</div>
                <div className="mt-1 text-base font-bold text-emerald-700">
                  {result.jointAnnualizedRoicPct.toFixed(1)}%
                </div>
              </div>
              <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3">
                <div className="text-[10.5px] text-[#6B7280]">联合回正月份</div>
                <div className="mt-1 text-base font-bold text-[#111827]">
                  {result.jointBreakevenMonth !== null
                    ? `第 M${result.jointBreakevenMonth} 月`
                    : "> 12 个月"}
                </div>
              </div>
            </div>

            {/* M1-M12 Cumulative Cashflow & Breach Chart */}
            <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#111827]">
                  M1–M12 联合累计现金流叠峰图（红色柱体表示资金池穿仓月份）
                </span>
                <span className="text-[11px] text-[#6B7280]">
                  可用预算 ¥{result.totalBudgetRmb.toLocaleString()}
                </span>
              </div>
              <div className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-3">
                <div className="grid grid-cols-12 gap-1.5 items-center h-28">
                  {result.combinedMonthlyCashflow.map((m) => {
                    const pct = Math.max(
                      8,
                      Math.round(
                        (Math.abs(m.cumulativeCashflowRmb) / maxAbsCumulative) * 100
                      )
                    );
                    const isPos = m.cumulativeCashflowRmb >= 0;
                    return (
                      <div
                        key={m.month}
                        title={`M${m.month}：累计现金流 ${
                          isPos ? "+" : ""
                        }¥${m.cumulativeCashflowRmb.toLocaleString()} | 资金池余额 ¥${m.remainingBudgetRmb.toLocaleString()}${
                          m.isBreached
                            ? `（穿仓缺口 ¥${m.shortfallRmb.toLocaleString()}）`
                            : ""
                        }`}
                        className="flex flex-col items-center h-full justify-between"
                      >
                        <div className="flex-1 w-full flex items-end justify-center">
                          {isPos && (
                            <div
                              style={{ height: `${pct}%` }}
                              className="w-full max-w-[20px] rounded-t bg-emerald-500/85"
                            />
                          )}
                        </div>
                        <div className="h-[1px] w-full bg-[#E5E7EB]" />
                        <div className="flex-1 w-full flex items-start justify-center">
                          {!isPos && (
                            <div
                              style={{ height: `${pct}%` }}
                              className={`w-full max-w-[20px] rounded-b ${
                                m.isBreached ? "bg-red-500" : "bg-amber-400"
                              }`}
                            />
                          )}
                        </div>
                        <span
                          className={`mt-1 text-[10px] ${
                            m.isBreached
                              ? "font-bold text-red-600"
                              : "text-[#6B7280]"
                          }`}
                        >
                          M{m.month}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
