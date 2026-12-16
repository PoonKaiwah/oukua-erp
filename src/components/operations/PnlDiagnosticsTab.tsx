"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Papa from "papaparse";
import {
  AlertTriangle,
  Check,
  Download,
  Loader2,
  ShieldAlert,
  Trash2,
  Upload,
  UserCheck,
  X,
} from "lucide-react";
import { CustomSelect } from "../CustomSelect";
import { NumberInput } from "../NumberInput";

interface SkuSummaryRow {
  productId: string;
  localSku: string;
  nameCn: string;
  marketplace: "UK" | "DE";
  currencySymbol: "£" | "€";
  days: number;
  unitsSold: number;
  revenue: number;
  adSpend: number;
  returnUnits: number;
  actualAcosPct: number;
  maxBreakEvenAcosPct: number;
  breakEvenPrice: number;
  acosOverRedline: boolean;
  returnRatePct: number;
  dos: number | null;
}

interface SuggestionRow {
  id: string;
  productId: string;
  marketplace: string;
  triggerType: string;
  severity: string;
  title: string;
  evidenceText: string;
  recommendedAction: string;
  status: "PENDING" | "ACCEPTED" | "IGNORED";
  reviewedAt: string | null;
  createdAt: string;
  product: { id: string; localSku: string; nameCn: string };
}

interface MetricLogRow {
  id: string;
  date: string;
  marketplace: string;
  msku: string;
  unitsSold: number;
  revenue: number;
  adSpend: number;
  returnUnits: number;
  product: { id: string; localSku: string; nameCn: string };
}

interface ProductOpt {
  id: string;
  localSku: string;
  nameCn: string;
  ukMaxAcos: number;
  deMaxAcos: number;
}

const TRIGGER_LABELS: Record<string, string> = {
  ACOS_OVER_REDLINE: "ACOS 超盈亏红线",
  LOW_STOCK_HIGH_SPEND: "低库存高消耗",
  HIGH_RETURN_RATE: "退货率异常",
};

export function PnlDiagnosticsTab({
  onToast,
}: {
  onToast: (type: "success" | "error", text: string) => void;
}) {
  const [skuSummaries, setSkuSummaries] = useState<SkuSummaryRow[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionRow[]>([]);
  const [metrics, setMetrics] = useState<MetricLogRow[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [loading, setLoading] = useState(true);
  const [showReviewed, setShowReviewed] = useState(false);

  // Manual entry state
  const [date, setDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [marketplace, setMarketplace] = useState<"UK" | "DE">("UK");
  const [productId, setProductId] = useState<string>("");
  const [unitsSold, setUnitsSold] = useState<number>(10);
  const [revenue, setRevenue] = useState<number>(199.9);
  const [adSpend, setAdSpend] = useState<number>(45);
  const [returnUnits, setReturnUnits] = useState<number>(0);
  const [saving, setSaving] = useState(false);
  const [importingCsv, setImportingCsv] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  const csvInputRef = useRef<HTMLInputElement>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/operations/pnl", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setSkuSummaries(data.skuSummaries ?? []);
        setSuggestions(data.suggestions ?? []);
        setMetrics(data.metrics ?? []);
        const prods = (data.products ?? []) as ProductOpt[];
        setProducts(prods);
        if (!productId && prods.length > 0) {
          setProductId(prods[0].id);
        }
      }
    } catch {
      onToast("error", "加载经营复盘与 ACOS 风控数据失败");
    } finally {
      setLoading(false);
    }
  }, [productId, onToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSubmitSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productId) {
      onToast("error", "请先选择本地 SKU");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/operations/pnl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          marketplace,
          productId,
          unitsSold,
          revenue,
          adSpend,
          returnUnits,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast("error", data.error || "录入日报失败");
        return;
      }
      onToast("success", data.message || "日报已保存并完成 ACOS 风控检测");
      await loadData();
    } catch {
      onToast("error", "网络异常，录入失败");
    } finally {
      setSaving(false);
    }
  };

  const handleCsvUpload = (file: File) => {
    setImportingCsv(true);
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        try {
          const rows = results.data.map((r) => ({
            date: (r.date || r.Date || "").trim(),
            marketplace:
              (r.marketplace || r.site || "UK").trim().toUpperCase() === "DE"
                ? ("DE" as const)
                : ("UK" as const),
            localSku: (r.localSku || r.local_sku || r.sku || "").trim(),
            msku: (r.msku || r.MSKU || "").trim(),
            unitsSold: Number(r.unitsSold || r.units_sold || r.units || 0),
            revenue: Number(r.revenue || r.sales || 0),
            adSpend: Number(r.adSpend || r.ad_spend || r.spend || 0),
            returnUnits: Number(r.returnUnits || r.return_units || r.returns || 0),
          }));

          const res = await fetch("/api/operations/pnl", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rows }),
          });
          const data = await res.json();
          if (!res.ok) {
            onToast("error", data.error || "CSV 导入失败");
            return;
          }
          onToast("success", data.message || `已导入 ${data.importedCount} 条日报`);
          await loadData();
        } catch {
          onToast("error", "CSV 解析或导入失败");
        } finally {
          setImportingCsv(false);
        }
      },
      error: () => {
        setImportingCsv(false);
        onToast("error", "无法解析 CSV 文件，请检查 UTF-8 格式");
      },
    });
  };

  const downloadSampleCsv = () => {
    const skuCode = products[0]?.localSku || "SKU-UKDE-001";
    const today = new Date().toISOString().slice(0, 10);
    const csv = [
      "date,marketplace,localSku,msku,unitsSold,revenue,adSpend,returnUnits",
      `${today},UK,${skuCode},${skuCode}-UK,12,239.88,78.50,1`,
      `${today},DE,${skuCode},${skuCode}-DE,8,183.92,62.00,2`,
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "daily-pnl-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleReviewSuggestion = async (
    suggestionId: string,
    status: "ACCEPTED" | "IGNORED"
  ) => {
    setReviewingId(suggestionId);
    try {
      const res = await fetch("/api/operations/pnl", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ suggestionId, status }),
      });
      if (res.ok) {
        setSuggestions((prev) =>
          prev.map((s) =>
            s.id === suggestionId
              ? { ...s, status, reviewedAt: new Date().toISOString() }
              : s
          )
        );
        onToast(
          "success",
          status === "ACCEPTED"
            ? "已标记采纳该人工优化建议（请前往亚马逊后台人工执行）"
            : "已忽略该条风控建议"
        );
      }
    } finally {
      setReviewingId(null);
    }
  };

  const handleDeleteMetric = async (id: string) => {
    const res = await fetch(`/api/operations/pnl?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      await loadData();
    }
  };

  const pendingSuggestions = suggestions.filter((s) => s.status === "PENDING");
  const visibleSuggestions = showReviewed ? suggestions : pendingSuggestions;

  return (
    <div className="space-y-6">
      {/* Human-in-the-Loop Gate Banner (SKILL.md §3) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-white px-5 py-4">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-gray-200 bg-[#F9FAFB] text-[#111827]">
            <UserCheck className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-[#111827]">
                人工确认闸门（Human-in-the-Loop）· ACOS 红线风控诊断
              </h2>
              <span className="rounded-full border border-[#111827] bg-[#111827] px-2 py-0.5 text-[10.5px] font-medium text-white tabular-nums">
                待人工审核 {pendingSuggestions.length} 条
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#6B7280]">
              系统仅基于确定性公式比对实际 ACOS 与商品中心最大 ACOS 红线并生成待审核建议单，绝不自动篡改亚马逊后台竞价或预算。
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowReviewed((v) => !v)}
          className="rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
        >
          {showReviewed
            ? `仅看待审核 (${pendingSuggestions.length})`
            : `查看全部历史建议 (${suggestions.length})`}
        </button>
      </div>

      {/* Pending Human-in-the-Loop Review Cards */}
      {visibleSuggestions.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {visibleSuggestions.map((sug) => {
            const isCritical = sug.severity === "CRITICAL";
            const isPending = sug.status === "PENDING";
            return (
              <div
                key={sug.id}
                className={`rounded-2xl border bg-white p-5 space-y-3 ${
                  isPending && isCritical
                    ? "border-red-200"
                    : isPending
                    ? "border-amber-200"
                    : "border-gray-200 opacity-80"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold ${
                        isCritical
                          ? "border-red-200 bg-red-50 text-red-700"
                          : "border-amber-200 bg-amber-50 text-amber-800"
                      }`}
                    >
                      <AlertTriangle className="h-3 w-3" />
                      {TRIGGER_LABELS[sug.triggerType] || sug.triggerType}
                    </span>
                    <span className="rounded-md border border-gray-200 bg-[#F9FAFB] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#111827]">
                      {sug.product.localSku} · {sug.marketplace}
                    </span>
                  </div>

                  {!isPending && (
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                        sug.status === "ACCEPTED"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-gray-200 bg-gray-100 text-gray-500"
                      }`}
                    >
                      {sug.status === "ACCEPTED" ? "已采纳标记" : "已忽略"}
                    </span>
                  )}
                </div>

                <h3 className="text-sm font-semibold text-[#111827]">
                  {sug.title}
                </h3>

                <div className="rounded-xl border border-gray-200 bg-[#F9FAFB] p-3 text-xs leading-relaxed text-[#374151]">
                  <span className="font-semibold text-[#111827]">数据依据：</span>
                  {sug.evidenceText}
                </div>

                <div className="text-xs leading-relaxed text-[#4B5563]">
                  <span className="font-semibold text-[#111827]">建议动作：</span>
                  {sug.recommendedAction}
                </div>

                {isPending && (
                  <div className="flex items-center justify-end gap-2 border-t border-gray-100 pt-3">
                    <button
                      type="button"
                      disabled={reviewingId === sug.id}
                      onClick={() =>
                        void handleReviewSuggestion(sug.id, "IGNORED")
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>忽略</span>
                    </button>
                    <button
                      type="button"
                      disabled={reviewingId === sug.id}
                      onClick={() =>
                        void handleReviewSuggestion(sug.id, "ACCEPTED")
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-[#111827] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#374151] cursor-pointer"
                    >
                      {reviewingId === sug.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      <span>采纳标记</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-gray-200 bg-white py-8 text-center text-xs text-[#6B7280]">
          当前暂无待人工审核的 ACOS 超红线或低库存风控建议单。录入或导入下方每日经营数据后将自动触发红线检测。
        </div>
      )}

      {/* Daily Entry + CSV Import Card */}
      <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#111827]">
              录入每日站点销量与广告花费（支持 CSV 批量导入）
            </h3>
            <p className="mt-0.5 text-xs text-[#6B7280]">
              CSV 支持按 Local SKU 或亚马逊平台 MSKU 自动匹配并触发 ACOS 红线诊断
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={downloadSampleCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>下载模板 CSV</span>
            </button>
            <input
              ref={csvInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleCsvUpload(f);
                e.target.value = "";
              }}
              className="hidden"
            />
            <button
              type="button"
              disabled={importingCsv}
              onClick={() => csvInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071E3] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0077ED] cursor-pointer disabled:opacity-60"
            >
              {importingCsv ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>导入日报 CSV</span>
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSubmitSingle}
          className="grid grid-cols-2 gap-3 sm:grid-cols-8 items-end tabular-nums"
        >
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#374151]">
              日期
            </label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-2.5 py-1.5 text-xs text-[#111827]"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#374151]">
              站点
            </label>
            <CustomSelect<"UK" | "DE">
              ariaLabel="选择站点"
              size="sm"
              fullWidth
              value={marketplace}
              onChange={setMarketplace}
              options={[
                { value: "UK", label: "英国 UK (£)", badge: "UK" },
                { value: "DE", label: "德国 DE (€)", badge: "DE" },
              ]}
            />
          </div>
          <div className="col-span-2">
            <label className="mb-1 block text-[11px] font-medium text-[#374151]">
              本地 SKU
            </label>
            <CustomSelect
              ariaLabel="选择 SKU"
              size="sm"
              fullWidth
              value={productId}
              onChange={setProductId}
              options={
                products.length > 0
                  ? products.map((p) => ({
                      value: p.id,
                      label: `${p.localSku} · ${p.nameCn}`,
                      triggerLabel: `${p.localSku} · ${p.nameCn}`,
                    }))
                  : [{ value: "", label: "暂无本地 SKU" }]
              }
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#374151]">
              销量 (件)
            </label>
            <NumberInput
              allowDecimal={false}
              min={0}
              value={unitsSold}
              onChange={setUnitsSold}
              className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#374151]">
              销售额 ({marketplace === "DE" ? "€" : "£"})
            </label>
            <NumberInput
              min={0}
              value={revenue}
              onChange={setRevenue}
              className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-2.5 py-1.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#374151]">
              广告费 ({marketplace === "DE" ? "€" : "£"})
            </label>
            <NumberInput
              min={0}
              value={adSpend}
              onChange={setAdSpend}
              className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-2.5 py-1.5 text-xs"
            />
          </div>
          <div className="flex items-end gap-2">
            <div className="w-16">
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                退货
              </label>
              <NumberInput
                allowDecimal={false}
                min={0}
                value={returnUnits}
                onChange={setReturnUnits}
                className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-2 py-1.5 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={saving || products.length === 0}
              className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-[#111827] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#374151] cursor-pointer disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3 w-3 animate-spin" />}
              <span>录入</span>
            </button>
          </div>
        </form>
      </div>

      {/* Actual ACOS vs Max Break-even ACOS Redline Table */}
      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <div className="border-b border-gray-200 px-5 py-3.5">
          <h3 className="text-xs font-semibold text-[#111827]">
            各 SKU 实际 ACOS vs 最大可承受 ACOS 红线汇总
          </h3>
        </div>
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-[#6B7280]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>加载经营复盘汇总...</span>
          </div>
        ) : skuSummaries.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#9CA3AF]">
            暂无汇总数据，请先录入或导入每日站点销量与广告数据。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-gray-200 bg-[#F9FAFB] text-[11px] font-medium text-[#6B7280]">
                  <th className="py-3 pl-5 pr-3">SKU / 站点</th>
                  <th className="px-2 py-3 text-right">销量 / 天数</th>
                  <th className="px-2 py-3 text-right">累计销售额</th>
                  <th className="px-2 py-3 text-right">广告花费</th>
                  <th className="px-2 py-3 text-right">实际 ACOS</th>
                  <th className="px-2 py-3 text-right">最大 ACOS 红线</th>
                  <th className="px-2 py-3 text-right">退货率</th>
                  <th className="py-3 pl-2 pr-5 text-right">风控判定</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {skuSummaries.map((row) => (
                  <tr
                    key={`${row.productId}:${row.marketplace}`}
                    className="hover:bg-[#F9FAFB]/60"
                  >
                    <td className="py-3 pl-5 pr-3">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-semibold text-[#111827]">
                          {row.localSku}
                        </span>
                        <span className="rounded border border-gray-200 bg-[#F9FAFB] px-1.5 py-0.5 font-mono text-[10px]">
                          {row.marketplace}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#6B7280]">
                        {row.nameCn}
                      </div>
                    </td>
                    <td className="px-2 py-3 text-right">
                      {row.unitsSold} 件 / {row.days}天
                    </td>
                    <td className="px-2 py-3 text-right font-medium text-[#111827]">
                      {row.currencySymbol}
                      {row.revenue.toFixed(2)}
                    </td>
                    <td className="px-2 py-3 text-right text-[#4B5563]">
                      {row.currencySymbol}
                      {row.adSpend.toFixed(2)}
                    </td>
                    <td
                      className={`px-2 py-3 text-right font-semibold ${
                        row.acosOverRedline
                          ? "text-red-600"
                          : "text-emerald-700"
                      }`}
                    >
                      {row.actualAcosPct.toFixed(1)}%
                    </td>
                    <td className="px-2 py-3 text-right font-medium text-[#374151]">
                      {row.maxBreakEvenAcosPct.toFixed(1)}%
                    </td>
                    <td className="px-2 py-3 text-right text-[#4B5563]">
                      {row.returnRatePct.toFixed(1)}%
                    </td>
                    <td className="py-3 pl-2 pr-5 text-right">
                      {row.acosOverRedline ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] font-medium text-red-700">
                          <ShieldAlert className="h-3 w-3" />
                          超红线亏损
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                          可控盈利
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recent Daily Metric Logs */}
      {metrics.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
          <div className="border-b border-gray-200 px-5 py-3">
            <h3 className="text-xs font-semibold text-[#111827]">
              最近录入日报明细（{metrics.length} 条）
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-gray-200 bg-[#F9FAFB] text-[11px] font-medium text-[#6B7280]">
                  <th className="py-2.5 pl-5 pr-2">日期</th>
                  <th className="px-2 py-2.5">SKU / 站点</th>
                  <th className="px-2 py-2.5 text-right">销量</th>
                  <th className="px-2 py-2.5 text-right">销售额</th>
                  <th className="px-2 py-2.5 text-right">广告费</th>
                  <th className="px-2 py-2.5 text-right">退货</th>
                  <th className="py-2.5 pl-2 pr-5 text-right">删除</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {metrics.slice(0, 20).map((m) => {
                  const curr = m.marketplace === "DE" ? "€" : "£";
                  return (
                    <tr key={m.id} className="hover:bg-[#F9FAFB]/60">
                      <td className="py-2.5 pl-5 pr-2 font-mono text-[#374151]">
                        {m.date}
                      </td>
                      <td className="px-2 py-2.5">
                        <span className="font-mono font-medium text-[#111827]">
                          {m.product.localSku}
                        </span>
                        <span className="ml-1.5 text-[#6B7280]">
                          {m.marketplace}
                        </span>
                      </td>
                      <td className="px-2 py-2.5 text-right">{m.unitsSold}</td>
                      <td className="px-2 py-2.5 text-right">
                        {curr}
                        {m.revenue.toFixed(2)}
                      </td>
                      <td className="px-2 py-2.5 text-right">
                        {curr}
                        {m.adSpend.toFixed(2)}
                      </td>
                      <td className="px-2 py-2.5 text-right">{m.returnUnits}</td>
                      <td className="py-2.5 pl-2 pr-5 text-right">
                        <button
                          type="button"
                          onClick={() => void handleDeleteMetric(m.id)}
                          className="rounded p-1 text-[#9CA3AF] hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
