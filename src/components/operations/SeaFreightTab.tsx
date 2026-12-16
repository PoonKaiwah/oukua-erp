"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Loader2,
  Plus,
  Save,
  Ship,
  Trash2,
} from "lucide-react";
import type { SeaFreightGateResult } from "@/lib/erp-rules-engine";
import { CustomSelect } from "../CustomSelect";
import { NumberInput } from "../NumberInput";

interface SkuScheduleRow {
  productId: string;
  localSku: string;
  nameCn: string;
  imageUrl: string;
  status: string;
  peakSeasonStartDate: string;
  supplierLeadTimeDays: number;
  chargeableWeightKg: number;
  estimatedHeadFreight: number | null;
  uk: SeaFreightGateResult;
  de: SeaFreightGateResult;
}

interface SeaBatchItemRow {
  id: string;
  productId: string;
  quantity: number;
  unitChargeableWeightKg: number;
  totalChargeableWeightKg: number;
  allocatedUnitFreightRmb: number;
  allocatedTotalFreightRmb: number;
  product: { id: string; localSku: string; nameCn: string; imageUrl: string | null };
}

interface SeaBatchRow {
  id: string;
  batchCode: string;
  marketplace: string;
  carrierName: string;
  freightRateRmbPerKg: number;
  extraFeeRmb: number;
  departureDate: string;
  estimatedTransitDays: number;
  fbaBufferDays: number;
  status: string;
  note: string;
  createdAt: string;
  items: SeaBatchItemRow[];
}

interface InlineEditDraft {
  peakSeasonStartDate: string;
  supplierLeadTimeDays: number;
  ukFbaStock: number;
  deFbaStock: number;
  ukDailySales: number;
  deDailySales: number;
}

const BATCH_STATUS_OPTIONS = [
  { value: "PLANNING", label: "计划备货中", dotClassName: "bg-[#0071E3]" },
  { value: "IN_TRANSIT", label: "海运在途", dotClassName: "bg-amber-500" },
  { value: "ARRIVED", label: "已抵仓上架", dotClassName: "bg-emerald-500" },
];

export function SeaFreightTab({
  onToast,
}: {
  onToast: (type: "success" | "error", text: string) => void;
}) {
  const [siteView, setSiteView] = useState<"UK" | "DE">("UK");
  const [schedules, setSchedules] = useState<SkuScheduleRow[]>([]);
  const [batches, setBatches] = useState<SeaBatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, InlineEditDraft>>({});
  const [savingSkuId, setSavingSkuId] = useState<string | null>(null);

  // Create Sea Freight Batch form state
  const [showCreateBatch, setShowCreateBatch] = useState(false);
  const [batchSite, setBatchSite] = useState<"UK" | "DE">("UK");
  const [carrierName, setCarrierName] = useState("海运普船专线");
  const [freightRate, setFreightRate] = useState<number>(18);
  const [extraFee, setExtraFee] = useState<number>(0);
  const [departureDate, setDepartureDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [transitDays, setTransitDays] = useState<number>(38);
  const [syncToProductFreight, setSyncToProductFreight] = useState(true);
  const [batchNote, setBatchNote] = useState("");
  const [batchLines, setBatchLines] = useState<
    Array<{ productId: string; quantity: number }>
  >([]);
  const [creatingBatch, setCreatingBatch] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/operations/sea-freight", {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        const list = (data.schedules ?? []) as SkuScheduleRow[];
        setSchedules(list);
        setBatches(data.batches ?? []);
        const nextDrafts: Record<string, InlineEditDraft> = {};
        for (const s of list) {
          nextDrafts[s.productId] = {
            peakSeasonStartDate: s.peakSeasonStartDate || "",
            supplierLeadTimeDays: s.supplierLeadTimeDays || 7,
            ukFbaStock: s.uk.currentStock,
            deFbaStock: s.de.currentStock,
            ukDailySales: s.uk.dailySales,
            deDailySales: s.de.dailySales,
          };
        }
        setDrafts(nextDrafts);
        if (list.length > 0 && batchLines.length === 0) {
          setBatchLines([{ productId: list[0].productId, quantity: 200 }]);
        }
      }
    } catch {
      onToast("error", "加载海运排期与头程批次失败");
    } finally {
      setLoading(false);
    }
  }, [batchLines.length, onToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const kpis = useMemo(() => {
    let overdue = 0;
    let urgent = 0;
    let onTrack = 0;
    for (const s of schedules) {
      const g = siteView === "DE" ? s.de : s.uk;
      if (g.status === "OVERDUE_SEA_FREIGHT") overdue += 1;
      else if (g.status === "URGENT") urgent += 1;
      else if (g.status === "ON_TRACK") onTrack += 1;
    }
    return { overdue, urgent, onTrack };
  }, [schedules, siteView]);

  const saveSkuSchedule = async (productId: string) => {
    const d = drafts[productId];
    if (!d) return;
    setSavingSkuId(productId);
    try {
      const res = await fetch("/api/operations/sea-freight", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "sku_schedule",
          productId,
          ...d,
        }),
      });
      if (!res.ok) {
        onToast("error", "保存 SKU 排期参数失败");
        return;
      }
      onToast("success", "已更新排期与库存参数并重算海运死线");
      await loadData();
    } catch {
      onToast("error", "网络异常，保存失败");
    } finally {
      setSavingSkuId(null);
    }
  };

  // Live preview of weight allocation before submitting batch
  const batchPreview = useMemo(() => {
    const byId = new Map(schedules.map((s) => [s.productId, s]));
    const rows = batchLines
      .map((line) => {
        const s = byId.get(line.productId);
        if (!s || line.quantity <= 0) return null;
        const unitKg = Math.max(0.05, s.chargeableWeightKg || 0.3);
        const totalKg = Math.round(unitKg * line.quantity * 100) / 100;
        return {
          productId: line.productId,
          localSku: s.localSku,
          qty: line.quantity,
          unitKg,
          totalKg,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const sumKg = rows.reduce((acc, r) => acc + r.totalKg, 0);
    const totalCost = sumKg * freightRate + extraFee;
    return {
      sumKg: Math.round(sumKg * 100) / 100,
      totalCost: Math.round(totalCost * 100) / 100,
      rows: rows.map((r) => {
        const share = sumKg > 0 ? r.totalKg / sumKg : 0;
        const allocTotal = totalCost * share;
        const allocUnit = r.qty > 0 ? allocTotal / r.qty : 0;
        return { ...r, allocUnit: Math.round(allocUnit * 100) / 100 };
      }),
    };
  }, [batchLines, schedules, freightRate, extraFee]);

  const handleCreateBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const valid = batchLines.filter((l) => l.productId && l.quantity > 0);
    if (valid.length === 0) {
      onToast("error", "请至少选择 1 个 SKU 并填写补货件数");
      return;
    }
    setCreatingBatch(true);
    try {
      const res = await fetch("/api/operations/sea-freight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          marketplace: batchSite,
          carrierName,
          freightRateRmbPerKg: freightRate,
          extraFeeRmb: extraFee,
          departureDate,
          estimatedTransitDays: transitDays,
          fbaBufferDays: 14,
          note: batchNote,
          syncToProductFreight,
          items: valid,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast("error", data.error || "创建海运批次失败");
        return;
      }
      onToast(
        "success",
        `已创建海运批次 ${data.batch?.batchCode || ""} 并按计费重完成头程单价分摊`
      );
      setShowCreateBatch(false);
      setBatchNote("");
      await loadData();
    } catch {
      onToast("error", "网络异常，创建批次失败");
    } finally {
      setCreatingBatch(false);
    }
  };

  const handleUpdateBatchStatus = async (batchId: string, status: string) => {
    const res = await fetch("/api/operations/sea-freight", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "batch_status", batchId, status }),
    });
    if (res.ok) {
      setBatches((prev) =>
        prev.map((b) => (b.id === batchId ? { ...b, status } : b))
      );
      onToast("success", "批次状态已更新");
    }
  };

  const handleDeleteBatch = async (batchId: string) => {
    if (!window.confirm("确定删除该海运头程批次记录吗？")) return;
    const res = await fetch(
      `/api/operations/sea-freight?batchId=${encodeURIComponent(batchId)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setBatches((prev) => prev.filter((b) => b.id !== batchId));
      onToast("success", "已删除海运批次");
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Gate Rule Bar & Site Switcher */}
      <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#111827]">
              <Ship className="h-4 w-4" />
              <span>季节性海运倒推排期闸门（Sea Freight Reverse Gate）</span>
            </div>
            <p className="mt-1 text-xs text-[#6B7280]">
              确定性公式：目标旺季首日 − FBA 上架缓冲(14天) − 海运在途(UK 38天 / DE 42天) − 国内自包质检(6天) − 1688 交期 = 最晚 1688 下单死线
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-gray-200 bg-[#F3F4F6] p-1">
              {(["UK", "DE"] as const).map((mp) => (
                <button
                  key={mp}
                  type="button"
                  onClick={() => setSiteView(mp)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                    siteView === mp
                      ? "bg-white text-[#111827] shadow-xs"
                      : "text-[#6B7280] hover:text-[#111827]"
                  }`}
                >
                  {mp === "UK" ? "英国站 UK (海运 38天)" : "德国站 DE (海运 42天)"}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                setBatchSite(siteView);
                setTransitDays(siteView === "DE" ? 42 : 38);
                setShowCreateBatch((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#374151] transition cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新建海运头程批次</span>
            </button>
          </div>
        </div>

        {/* 4 Status KPIs */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 tabular-nums">
          <div className="rounded-xl border border-red-200/80 bg-red-50/60 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-medium text-red-700">
              <span>已超海运死线（红灯）</span>
              <span className="h-2 w-2 rounded-full bg-red-500" />
            </div>
            <div className="mt-1.5 text-2xl font-semibold text-red-700">
              {kpis.overdue}
            </div>
          </div>
          <div className="rounded-xl border border-amber-200/80 bg-amber-50/60 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-medium text-amber-800">
              <span>距死线 &lt;7 天（黄灯）</span>
              <span className="h-2 w-2 rounded-full bg-amber-500" />
            </div>
            <div className="mt-1.5 text-2xl font-semibold text-amber-800">
              {kpis.urgent}
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3.5">
            <div className="flex items-center justify-between text-[11px] font-medium text-emerald-700">
              <span>排期正常（绿灯）</span>
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
            </div>
            <div className="mt-1.5 text-2xl font-semibold text-emerald-700">
              {kpis.onTrack}
            </div>
          </div>
          <div className="rounded-xl border border-gray-200 bg-[#F9FAFB] p-3.5">
            <div className="text-[11px] font-medium text-[#6B7280]">
              已创建海运头程批次
            </div>
            <div className="mt-1.5 text-2xl font-semibold text-[#111827]">
              {batches.length}
            </div>
          </div>
        </div>
      </div>

      {/* Create Sea Freight Batch Panel */}
      {showCreateBatch && (
        <form
          onSubmit={handleCreateBatch}
          className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-[#111827]">
                新建海运头程批次（按计费重自动分摊头程单价）
              </h3>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                自动读取各 SKU 的实重与体积重（÷5000）较大值，将运费与报关杂费精准分摊至每件 SKU
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-6 tabular-nums">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                目的站点
              </label>
              <CustomSelect<"UK" | "DE">
                ariaLabel="海运目的站点"
                size="sm"
                fullWidth
                value={batchSite}
                onChange={(mp) => {
                  setBatchSite(mp);
                  setTransitDays(mp === "DE" ? 42 : 38);
                }}
                options={[
                  { value: "UK", label: "英国 UK", badge: "UK" },
                  { value: "DE", label: "德国 DE", badge: "DE" },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                物流渠道
              </label>
              <input
                type="text"
                value={carrierName}
                onChange={(e) => setCarrierName(e.target.value)}
                className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-1.5 text-xs text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                海运单价 (¥/kg)
              </label>
              <NumberInput
                min={1}
                value={freightRate}
                onChange={setFreightRate}
                className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-1.5 text-xs text-[#111827]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                报关/清关杂费 (¥)
              </label>
              <NumberInput
                min={0}
                value={extraFee}
                onChange={setExtraFee}
                className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-1.5 text-xs text-[#111827]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                预计开船日
              </label>
              <input
                type="date"
                value={departureDate}
                onChange={(e) => setDepartureDate(e.target.value)}
                className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-2.5 py-1.5 text-xs text-[#111827]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                海运在途 (天)
              </label>
              <NumberInput
                allowDecimal={false}
                min={7}
                value={transitDays}
                onChange={setTransitDays}
                className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-1.5 text-xs text-[#111827]"
              />
            </div>
          </div>

          {/* Multi-SKU Lines */}
          <div className="space-y-2 rounded-xl border border-gray-200 bg-[#F9FAFB] p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#111827]">
                本批次装箱 SKU 明细
              </span>
              {schedules.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setBatchLines((prev) => [
                      ...prev,
                      { productId: schedules[0].productId, quantity: 100 },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#111827] hover:bg-[#F3F4F6] cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  <span>添加一行 SKU</span>
                </button>
              )}
            </div>

            {batchLines.map((line, idx) => {
              const previewRow = batchPreview.rows.find(
                (r) => r.productId === line.productId
              );
              return (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 items-center tabular-nums"
                >
                  <div className="sm:col-span-5">
                    <CustomSelect
                      ariaLabel="选择装箱 SKU"
                      size="sm"
                      fullWidth
                      value={line.productId}
                      onChange={(pid) =>
                        setBatchLines((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, productId: pid } : x
                          )
                        )
                      }
                      options={schedules.map((s) => ({
                        value: s.productId,
                        label: `${s.localSku} · ${s.nameCn} (${s.chargeableWeightKg || 0.3}kg/件)`,
                        triggerLabel: `${s.localSku} · ${s.nameCn}`,
                      }))}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <NumberInput
                      allowDecimal={false}
                      min={1}
                      value={line.quantity}
                      onChange={(qty) =>
                        setBatchLines((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, quantity: Math.max(1, qty) } : x
                          )
                        )
                      }
                      placeholder="补货件数"
                      className="w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs text-[#111827]"
                    />
                  </div>
                  <div className="sm:col-span-3 text-[11px] text-[#4B5563]">
                    {previewRow
                      ? `计费重 ${previewRow.totalKg}kg · 摊销 ¥${previewRow.allocUnit.toFixed(2)}/件`
                      : "--"}
                  </div>
                  <div className="sm:col-span-1 text-right">
                    {batchLines.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setBatchLines((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        className="rounded p-1 text-[#9CA3AF] hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 pt-2.5 text-xs tabular-nums">
              <label className="inline-flex items-center gap-2 text-[#374151] cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncToProductFreight}
                  onChange={(e) => setSyncToProductFreight(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-gray-300 accent-[#111827]"
                />
                <span>创建后自动将分摊单价回写至各 SKU 的「预估海运头程」</span>
              </label>
              <div className="font-semibold text-[#111827]">
                本批总计费重 {batchPreview.sumKg} kg · 预估总头程 ¥
                {batchPreview.totalCost.toFixed(2)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              type="text"
              value={batchNote}
              onChange={(e) => setBatchNote(e.target.value)}
              placeholder="批次备注（如 FBA 货件编号、货代订舱单号）..."
              className="flex-1 min-w-[220px] rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-xs text-[#111827]"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCreateBatch(false)}
                className="rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs text-[#6B7280] cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={creatingBatch}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071E3] px-4 py-2 text-xs font-medium text-white hover:bg-[#0077ED] cursor-pointer disabled:opacity-60"
              >
                {creatingBatch && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>生成海运批次并分摊</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* SKU Reverse Gate & Replenishment Schedule Table */}
      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <div className="border-b border-gray-200 px-5 py-3.5 flex items-center justify-between">
          <h3 className="text-xs font-semibold text-[#111827]">
            已立项 / 在售 SKU 海运死线与补货测算（{siteView === "UK" ? "英国站 UK" : "德国站 DE"}）
          </h3>
          <span className="text-[11px] text-[#6B7280]">
            修改旺季首日、交期、库存或日销后点击右侧保存即实时重算
          </span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-[#6B7280]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>正在加载海运排期数据...</span>
          </div>
        ) : schedules.length === 0 ? (
          <div className="py-12 text-center text-xs text-[#9CA3AF]">
            暂无筹备中或在售的本地 SKU，请先在「选品与立项」立项或「商品与包材」创建 SKU。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-gray-200 bg-[#F9FAFB] text-[11px] font-medium text-[#6B7280]">
                  <th className="py-3 pl-5 pr-3">本地 SKU / 品名</th>
                  <th className="px-2 py-3">目标旺季首日</th>
                  <th className="px-2 py-3">交期(天)</th>
                  <th className="px-2 py-3">最晚 1688 下单死线</th>
                  <th className="px-2 py-3">状态灯</th>
                  <th className="px-2 py-3">{siteView} 库存 / 日销</th>
                  <th className="px-2 py-3 text-right">可售天数 (DOS)</th>
                  <th className="px-2 py-3 text-right">建议补货</th>
                  <th className="py-3 pl-2 pr-5 text-right">保存</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {schedules.map((s) => {
                  const g = siteView === "DE" ? s.de : s.uk;
                  const d = drafts[s.productId];
                  const badgeStyle =
                    g.status === "OVERDUE_SEA_FREIGHT"
                      ? "border-red-200 bg-red-50 text-red-700"
                      : g.status === "URGENT"
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : g.status === "ON_TRACK"
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                      : "border-gray-200 bg-gray-100 text-gray-600";
                  const dotStyle =
                    g.status === "OVERDUE_SEA_FREIGHT"
                      ? "bg-red-500"
                      : g.status === "URGENT"
                      ? "bg-amber-500"
                      : g.status === "ON_TRACK"
                      ? "bg-emerald-500"
                      : "bg-gray-400";

                  return (
                    <tr key={s.productId} className="hover:bg-[#F9FAFB]/60">
                      <td className="py-3.5 pl-5 pr-3 max-w-[220px]">
                        <div className="font-mono font-semibold text-[#111827]">
                          {s.localSku}
                        </div>
                        <div className="truncate text-[11px] text-[#6B7280]">
                          {s.nameCn}
                        </div>
                      </td>
                      <td className="px-2 py-3.5">
                        <input
                          type="date"
                          value={d?.peakSeasonStartDate || ""}
                          onChange={(e) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [s.productId]: {
                                ...prev[s.productId],
                                peakSeasonStartDate: e.target.value,
                              },
                            }))
                          }
                          className="rounded-lg border border-gray-200 bg-[#F9FAFB] px-2 py-1 text-[11.5px] text-[#111827]"
                        />
                      </td>
                      <td className="px-2 py-3.5 w-[76px]">
                        <NumberInput
                          allowDecimal={false}
                          min={1}
                          value={d?.supplierLeadTimeDays ?? 7}
                          onChange={(v) =>
                            setDrafts((prev) => ({
                              ...prev,
                              [s.productId]: {
                                ...prev[s.productId],
                                supplierLeadTimeDays: Math.max(1, v),
                              },
                            }))
                          }
                          className="w-16 rounded-lg border border-gray-200 bg-[#F9FAFB] px-2 py-1 text-xs text-[#111827]"
                        />
                      </td>
                      <td className="px-2 py-3.5 whitespace-nowrap">
                        <div className="font-mono font-semibold text-[#111827]">
                          {g.latestOrderDeadline || "--"}
                        </div>
                        <div className="text-[10.5px] text-[#9CA3AF]">
                          全链路 {g.totalLeadTimeDays} 天
                        </div>
                      </td>
                      <td className="px-2 py-3.5 whitespace-nowrap">
                        <span
                          title={g.guidance}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badgeStyle}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${dotStyle}`} />
                          {g.statusLabel}
                        </span>
                        {g.status === "OVERDUE_SEA_FREIGHT" && (
                          <div className="mt-1 flex items-center gap-1 text-[10.5px] text-red-600">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            <span>需改空派重算或放弃本季</span>
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-3.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <NumberInput
                            allowDecimal={false}
                            min={0}
                            value={
                              siteView === "DE"
                                ? d?.deFbaStock ?? 0
                                : d?.ukFbaStock ?? 0
                            }
                            onChange={(v) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [s.productId]: {
                                  ...prev[s.productId],
                                  ...(siteView === "DE"
                                    ? { deFbaStock: v }
                                    : { ukFbaStock: v }),
                                },
                              }))
                            }
                            placeholder="库存"
                            className="w-16 rounded-lg border border-gray-200 bg-[#F9FAFB] px-2 py-1 text-xs"
                          />
                          <span className="text-[#9CA3AF]">/</span>
                          <NumberInput
                            min={0}
                            value={
                              siteView === "DE"
                                ? d?.deDailySales ?? 0
                                : d?.ukDailySales ?? 0
                            }
                            onChange={(v) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [s.productId]: {
                                  ...prev[s.productId],
                                  ...(siteView === "DE"
                                    ? { deDailySales: v }
                                    : { ukDailySales: v }),
                                },
                              }))
                            }
                            placeholder="日销"
                            className="w-14 rounded-lg border border-gray-200 bg-[#F9FAFB] px-2 py-1 text-xs"
                          />
                        </div>
                      </td>
                      <td className="px-2 py-3.5 text-right whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            g.daysOfSupply !== null && g.daysOfSupply < 21
                              ? "text-red-600"
                              : "text-[#111827]"
                          }`}
                        >
                          {g.daysOfSupply !== null ? `${g.daysOfSupply} 天` : "--"}
                        </span>
                      </td>
                      <td className="px-2 py-3.5 text-right whitespace-nowrap font-semibold text-[#0071E3]">
                        {g.recommendedSeaQty > 0
                          ? `${g.recommendedSeaQty} 件`
                          : "--"}
                      </td>
                      <td className="py-3.5 pl-2 pr-5 text-right">
                        <button
                          type="button"
                          disabled={savingSkuId === s.productId}
                          onClick={() => void saveSkuSchedule(s.productId)}
                          className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#111827] hover:border-[#111827] hover:bg-[#111827] hover:text-white transition cursor-pointer"
                        >
                          {savingSkuId === s.productId ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Save className="h-3 w-3" />
                          )}
                          <span>保存</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Created Sea Freight Batches */}
      <div className="rounded-2xl border border-gray-200 bg-white overflow-hidden">
        <div className="border-b border-gray-200 px-5 py-3.5">
          <h3 className="text-xs font-semibold text-[#111827]">
            海运头程批次与计费重运费分摊记录（{batches.length}）
          </h3>
        </div>
        {batches.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#9CA3AF]">
            暂无海运批次，点击右上角「+ 新建海运头程批次」自动按计费重分摊头程单价。
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {batches.map((b) => {
              const totalKg = b.items.reduce(
                (s, i) => s + i.totalChargeableWeightKg,
                0
              );
              const totalCost = b.items.reduce(
                (s, i) => s + i.allocatedTotalFreightRmb,
                0
              );

              return (
                <div key={b.id} className="p-5 space-y-3 tabular-nums">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#111827]">
                        {b.batchCode}
                      </span>
                      <span className="rounded-md border border-gray-200 bg-[#F9FAFB] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold">
                        {b.marketplace}
                      </span>
                      <span className="text-xs text-[#4B5563]">
                        {b.carrierName} · ¥{b.freightRateRmbPerKg}/kg · 杂费 ¥
                        {b.extraFeeRmb}
                      </span>
                      <span className="text-[11px] text-[#9CA3AF]">
                        开船 {b.departureDate || "--"} · 在途 {b.estimatedTransitDays} 天
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-[#111827]">
                        合计 {totalKg.toFixed(1)}kg / ¥{totalCost.toFixed(2)}
                      </span>
                      <CustomSelect
                        ariaLabel="切换海运批次状态"
                        size="sm"
                        align="right"
                        value={b.status}
                        onChange={(st) => void handleUpdateBatchStatus(b.id, st)}
                        options={BATCH_STATUS_OPTIONS}
                      />
                      <button
                        type="button"
                        onClick={() => void handleDeleteBatch(b.id)}
                        className="rounded-lg p-1.5 text-[#9CA3AF] hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {b.items.map((it) => (
                      <div
                        key={it.id}
                        className="flex items-center justify-between rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-semibold text-[#111827]">
                            {it.product.localSku} × {it.quantity} 件
                          </div>
                          <div className="truncate text-[11px] text-[#6B7280]">
                            计费重 {it.totalChargeableWeightKg}kg ({it.unitChargeableWeightKg}kg/件)
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <div className="font-semibold text-[#0071E3]">
                            ¥{it.allocatedUnitFreightRmb.toFixed(2)}/件
                          </div>
                          <div className="text-[10.5px] text-[#9CA3AF]">
                            共 ¥{it.allocatedTotalFreightRmb.toFixed(2)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
