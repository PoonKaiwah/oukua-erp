"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Box,
  Calculator,
  Loader2,
  Plus,
  Scale,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type {
  FbaSizeAnalysis,
  ProductProfitStressSummary,
  SiteProfitStressMatrix,
} from "@/lib/erp-rules-engine";
import type { SerializedProduct } from "@/lib/product-types";
import { NumberInput } from "./NumberInput";

const BOM_PRESETS: Array<{
  materialName: string;
  specNote: string;
  quantityPerUnit: number;
  unitPriceRmb: number;
}> = [
  {
    materialName: "飞机盒 / 瓦楞彩盒",
    specNote: "三层加硬 E 坑白卡飞机盒",
    quantityPerUnit: 1,
    unitPriceRmb: 1.8,
  },
  {
    materialName: "防震气泡袋 / OPP 袋",
    specNote: "加厚防潮自粘袋",
    quantityPerUnit: 1,
    unitPriceRmb: 0.45,
  },
  {
    materialName: "FNSKU 热敏条码标",
    specNote: "40×30mm 三防热敏贴纸",
    quantityPerUnit: 1,
    unitPriceRmb: 0.08,
  },
  {
    materialName: "原产地标识 (Made in China)",
    specNote: "单品+外箱防撕不干胶",
    quantityPerUnit: 1,
    unitPriceRmb: 0.05,
  },
  {
    materialName: "欧代 / 英代合规贴纸",
    specNote: "EU GPSR & UKRP 信息标签",
    quantityPerUnit: 1,
    unitPriceRmb: 0.12,
  },
];

export function FbaThresholdCard({
  fba,
}: {
  fba: FbaSizeAnalysis;
}) {
  return (
    <div className="space-y-3">
      {/* Live Volumetric (/5000) vs Actual Weight & FBA Size Tier */}
      <div className="grid grid-cols-2 gap-3 rounded-xl border border-gray-200 bg-[#F9FAFB] p-3.5 sm:grid-cols-4 tabular-nums">
        <div>
          <div className="text-[11px] text-[#6B7280]">实测含包装毛重</div>
          <div className="mt-0.5 text-sm font-semibold text-[#111827]">
            {fba.actualWeightG > 0
              ? `${fba.actualWeightG} g (${fba.actualWeightKg.toFixed(2)} kg)`
              : "--"}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#6B7280]">
            实时体积重 (÷5000)
          </div>
          <div className="mt-0.5 text-sm font-semibold text-[#111827]">
            {fba.volumetricWeightG > 0
              ? `${fba.volumetricWeightG} g (${fba.volumetricWeightKg.toFixed(2)} kg)`
              : "--"}
          </div>
        </div>
        <div>
          <div className="flex items-center gap-1 text-[11px] text-[#6B7280]">
            <Scale className="h-3 w-3 text-[#111827]" />
            <span>计费重</span>
            {fba.isVolumetricDominant && (
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                抛重
              </span>
            )}
          </div>
          <div className="mt-0.5 text-sm font-semibold text-[#0071E3]">
            {fba.chargeableWeightG > 0
              ? `${fba.chargeableWeightG} g (${fba.chargeableWeightKg.toFixed(2)} kg)`
              : "--"}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-[#6B7280]">FBA 尺寸档与预估尾程</div>
          <div className="mt-0.5 text-xs font-semibold text-[#111827]">
            {fba.tierLabel}
          </div>
          <div className="text-[11px] text-[#6B7280]">
            UK £{fba.ukFeeGbp.toFixed(2)} · DE €{fba.deFeeEur.toFixed(2)}
          </div>
        </div>
      </div>

      {/* Margin-to-Threshold Alerts (SKILL.md §2.2) */}
      {fba.thresholdAlerts.length > 0 && (
        <div className="space-y-2">
          {fba.thresholdAlerts.map((alert, idx) => (
            <div
              key={`${alert.targetTierLabel}-${idx}`}
              className="flex items-start gap-2.5 rounded-xl border border-amber-200/90 bg-amber-50/75 px-3.5 py-2.5 text-xs text-amber-900"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div className="min-w-0 flex-1 leading-relaxed">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-amber-950">
                    FBA 尺寸临界点预警 · 压缩至「{alert.targetTierLabel}」
                  </span>
                  <span className="rounded-full border border-amber-300/80 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-amber-800 tabular-nums">
                    超出 {alert.excessText}
                  </span>
                </div>
                <p className="mt-0.5 text-[11.5px] text-amber-800 tabular-nums">
                  {alert.message}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function PackagingBomSection({
  product,
  onUpdated,
  onNotice,
}: {
  product: SerializedProduct;
  onUpdated: (next: SerializedProduct) => void;
  onNotice: (type: "success" | "error", text: string) => void;
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [materialName, setMaterialName] = useState("");
  const [specNote, setSpecNote] = useState("");
  const [quantityPerUnit, setQuantityPerUnit] = useState<number>(1);
  const [unitPriceRmb, setUnitPriceRmb] = useState<number>(0);
  const [supplierNote, setSupplierNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const addBomItem = async (payload: {
    materialName: string;
    specNote?: string;
    quantityPerUnit: number;
    unitPriceRmb: number;
    supplierNote?: string;
  }) => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/products/${product.id}/bom`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotice("error", data.error || "添加包材 BOM 失败");
        return false;
      }
      if (data.product) onUpdated(data.product as SerializedProduct);
      onNotice("success", `已添加包材「${payload.materialName}」，已自动计入单品落地成本`);
      return true;
    } catch {
      onNotice("error", "网络异常，添加包材失败");
      return false;
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!materialName.trim()) {
      onNotice("error", "请输入包材耗材名称");
      return;
    }
    const ok = await addBomItem({
      materialName: materialName.trim(),
      specNote: specNote.trim(),
      quantityPerUnit: Math.max(0.01, quantityPerUnit || 1),
      unitPriceRmb: Math.max(0, unitPriceRmb || 0),
      supplierNote: supplierNote.trim(),
    });
    if (ok) {
      setMaterialName("");
      setSpecNote("");
      setQuantityPerUnit(1);
      setUnitPriceRmb(0);
      setSupplierNote("");
      setShowAdd(false);
    }
  };

  const handleDeleteBom = async (bomId: string, name: string) => {
    setDeletingId(bomId);
    try {
      const res = await fetch(
        `/api/products/${product.id}/bom?bomId=${encodeURIComponent(bomId)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        onNotice("error", data.error || "删除包材项失败");
        return;
      }
      if (data.product) onUpdated(data.product as SerializedProduct);
      onNotice("success", `已移除包材「${name}」`);
    } catch {
      onNotice("error", "网络异常，删除包材失败");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
            <Box className="h-3.5 w-3.5 text-[#111827]" />
            <span>自包装包材 BOM 清单（自动计入 Landed Cost）</span>
          </div>
          <p className="mt-0.5 text-[11px] text-[#6B7280]">
            维护单品所需飞机盒、气泡袋、FNSKU、原产地及欧英代贴纸的单耗与采购单价
          </p>
        </div>

        <div className="flex items-center gap-2.5 tabular-nums">
          <div className="rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-1.5 text-xs">
            <span className="text-[#6B7280]">包材 BOM 合计：</span>
            <span className="font-semibold text-[#111827]">
              ¥{product.packagingBomTotalRmb.toFixed(2)} / 件
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl bg-[#111827] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#374151] transition cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>添加包材</span>
          </button>
        </div>
      </div>

      {/* Quick Preset Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-[#9CA3AF]">常用一键添加：</span>
        {BOM_PRESETS.map((preset) => (
          <button
            key={preset.materialName}
            type="button"
            disabled={submitting}
            onClick={() => void addBomItem(preset)}
            className="rounded-full border border-gray-200 bg-[#F9FAFB] px-2.5 py-1 text-[11px] font-medium text-[#374151] hover:border-[#111827] hover:bg-white hover:text-[#111827] transition cursor-pointer disabled:opacity-50 tabular-nums"
          >
            + {preset.materialName} (¥{preset.unitPriceRmb.toFixed(2)})
          </button>
        ))}
      </div>

      {/* Custom Add Form */}
      {showAdd && (
        <form
          onSubmit={handleSubmitCustom}
          className="rounded-xl border border-gray-200 bg-[#F9FAFB] p-3.5 space-y-3"
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                包材名称 *
              </label>
              <input
                type="text"
                required
                value={materialName}
                onChange={(e) => setMaterialName(e.target.value)}
                placeholder="例如：定制牛皮飞机盒"
                className="w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                规格说明
              </label>
              <input
                type="text"
                value={specNote}
                onChange={(e) => setSpecNote(e.target.value)}
                placeholder="例如：28×16×8cm E坑加硬"
                className="w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 tabular-nums">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                单品用量
              </label>
              <NumberInput
                min={0.01}
                value={quantityPerUnit}
                onChange={setQuantityPerUnit}
                className="w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                单价 (¥ RMB)
              </label>
              <NumberInput
                min={0}
                value={unitPriceRmb}
                onChange={setUnitPriceRmb}
                className="w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                供应商/采购备注
              </label>
              <input
                type="text"
                value={supplierNote}
                onChange={(e) => setSupplierNote(e.target.value)}
                placeholder="例如：1688 义乌纸箱厂"
                className="w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs text-[#6B7280] hover:text-[#111827] cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071E3] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0077ED] cursor-pointer disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-3 w-3 animate-spin" />}
              <span>保存包材</span>
            </button>
          </div>
        </form>
      )}

      {/* BOM Table */}
      {product.packagingBomItems.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-200 bg-[#F9FAFB] py-6 text-center text-xs text-[#6B7280]">
          暂未配置包材 BOM 明细，可点击上方常用耗材一键添加或自定义录入。
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200">
          <table className="w-full border-collapse text-left text-xs tabular-nums">
            <thead>
              <tr className="border-b border-gray-200 bg-[#F9FAFB] text-[11px] font-medium text-[#6B7280]">
                <th className="py-2 pl-3.5 pr-2">耗材名称</th>
                <th className="px-2 py-2">规格 / 备注</th>
                <th className="px-2 py-2 text-right">单耗</th>
                <th className="px-2 py-2 text-right">单价</th>
                <th className="px-2 py-2 text-right">小计</th>
                <th className="py-2 pl-2 pr-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {product.packagingBomItems.map((b) => (
                <tr key={b.id} className="hover:bg-[#F9FAFB]/70">
                  <td className="py-2.5 pl-3.5 pr-2 font-medium text-[#111827]">
                    {b.materialName}
                  </td>
                  <td className="px-2 py-2.5 text-[#6B7280]">
                    {[b.specNote, b.supplierNote].filter(Boolean).join(" · ") || "-"}
                  </td>
                  <td className="px-2 py-2.5 text-right text-[#374151]">
                    {b.quantityPerUnit}
                  </td>
                  <td className="px-2 py-2.5 text-right text-[#374151]">
                    ¥{b.unitPriceRmb.toFixed(2)}
                  </td>
                  <td className="px-2 py-2.5 text-right font-semibold text-[#111827]">
                    ¥{b.subtotalRmb.toFixed(2)}
                  </td>
                  <td className="py-2.5 pl-2 pr-3 text-right">
                    <button
                      type="button"
                      disabled={deletingId === b.id}
                      onClick={() => void handleDeleteBom(b.id, b.materialName)}
                      className="rounded-lg p-1 text-[#9CA3AF] hover:bg-red-50 hover:text-red-600 cursor-pointer"
                      title="删除包材项"
                    >
                      {deletingId === b.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function SiteMatrixCard({ matrix }: { matrix: SiteProfitStressMatrix }) {
  const sym = matrix.currencySymbol;
  const isDe = matrix.marketplace === "DE";
  const hasPrice = matrix.baseSellingPrice > 0;

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-md border border-gray-200 bg-[#F9FAFB] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#111827]">
              {matrix.marketplace}
            </span>
            <h3 className="text-sm font-semibold text-[#111827]">
              {isDe ? "德国站三档压力测试（VAT 19%）" : "英国站三档压力测试（VAT 20%）"}
            </h3>
          </div>
          <p className="mt-1 text-[11px] text-[#6B7280] tabular-nums">
            基准售价 {hasPrice ? `${sym}${matrix.baseSellingPrice.toFixed(2)}` : "未设置"} · FBA 尾程 {sym}
            {matrix.fbaFee.toFixed(2)} · 汇率 {matrix.exchangeRate.toFixed(2)} · 退货率假设{" "}
            {isDe ? "8% / 10% / 12%（德站偏高）" : "4% / 5% / 6%"}
          </p>
        </div>

        {/* Break-even Price & Max ACOS Redline Badges (SKILL.md §2.3) */}
        <div className="flex flex-wrap items-center gap-2 tabular-nums">
          <div className="rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-1.5 text-right">
            <div className="text-[10.5px] text-[#6B7280]">保本售价 (Break-even)</div>
            <div className="text-sm font-semibold text-[#111827]">
              {matrix.breakEvenPrice > 0
                ? `${sym}${matrix.breakEvenPrice.toFixed(2)}`
                : "--"}
            </div>
          </div>
          <div className="rounded-xl border border-red-200/80 bg-red-50/70 px-3 py-1.5 text-right">
            <div className="flex items-center justify-end gap-1 text-[10.5px] text-red-700">
              <ShieldAlert className="h-3 w-3" />
              <span>最大 ACOS 红线</span>
            </div>
            <div className="text-sm font-bold text-red-700">
              {hasPrice ? `${matrix.maxBreakEvenAcosPct.toFixed(1)}%` : "--"}
            </div>
          </div>
        </div>
      </div>

      {!hasPrice ? (
        <div className="rounded-xl border border-dashed border-gray-200 bg-[#F9FAFB] py-6 text-center text-xs text-[#6B7280]">
          请在上方填写「{isDe ? "德国预期售价 (€)" : "英国预期售价 (£)"}」或绑定站点映射售价后实时测算三档净利。
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200">
          <table className="w-full border-collapse text-left text-xs tabular-nums">
            <thead>
              <tr className="border-b border-gray-200 bg-[#F9FAFB] text-[11px] font-medium text-[#6B7280]">
                <th className="py-2.5 pl-3.5 pr-2">情景档位</th>
                <th className="px-2 py-2.5 text-right">测试售价</th>
                <th className="px-2 py-2.5 text-right">退货率 / ACOS</th>
                <th className="px-2 py-2.5 text-right">退货损耗</th>
                <th className="px-2 py-2.5 text-right">广告费</th>
                <th className="px-2 py-2.5 text-right">单件净利</th>
                <th className="py-2.5 pl-2 pr-3.5 text-right">净利率 / 红线</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {matrix.scenarios.map((row) => {
                const isBase = row.scenario === "BASELINE";
                const profitColor =
                  row.netMarginPct < 10
                    ? "text-red-600"
                    : row.netMarginPct < 18
                    ? "text-amber-700"
                    : "text-emerald-700";

                return (
                  <tr
                    key={row.scenario}
                    className={isBase ? "bg-[#F9FAFB]/90 font-medium" : ""}
                  >
                    <td className="py-2.5 pl-3.5 pr-2">
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                          row.scenario === "OPTIMISTIC"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                            : row.scenario === "CONSERVATIVE"
                            ? "border-amber-200 bg-amber-50 text-amber-800"
                            : "border-[#111827] bg-[#111827] text-white"
                        }`}
                      >
                        {row.label}
                      </span>
                    </td>
                    <td className="px-2 py-2.5 text-right font-medium text-[#111827]">
                      {sym}
                      {row.sellingPrice.toFixed(2)}
                    </td>
                    <td className="px-2 py-2.5 text-right text-[#6B7280]">
                      {row.returnRatePct}% / {row.adAcosPct}%
                    </td>
                    <td className="px-2 py-2.5 text-right text-[#6B7280]">
                      -{sym}
                      {row.returnLossCost.toFixed(2)}
                    </td>
                    <td className="px-2 py-2.5 text-right text-[#6B7280]">
                      -{sym}
                      {row.adCost.toFixed(2)}
                    </td>
                    <td className={`px-2 py-2.5 text-right font-semibold ${profitColor}`}>
                      {sym}
                      {row.netProfitSite.toFixed(2)} (¥{row.netProfitRmb.toFixed(1)})
                    </td>
                    <td className="py-2.5 pl-2 pr-3.5 text-right">
                      <span className={`font-semibold ${profitColor}`}>
                        {row.netMarginPct.toFixed(1)}%
                      </span>
                      <span className="ml-1.5 text-[10.5px] text-[#9CA3AF]">
                        红线 {row.preAdMarginPct.toFixed(1)}%
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function ProfitStressMatrixSection({
  stress,
  ukSellingPriceGbp,
  deSellingPriceEur,
  qcLaborCostRmb,
  onChangeUkPrice,
  onChangeDePrice,
  onChangeQcLabor,
}: {
  stress: ProductProfitStressSummary;
  ukSellingPriceGbp: number | null;
  deSellingPriceEur: number | null;
  qcLaborCostRmb: number;
  onChangeUkPrice: (v: number | null) => void;
  onChangeDePrice: (v: number | null) => void;
  onChangeQcLabor: (v: number) => void;
}) {
  const b = stress.landedCostBreakdownRmb;

  return (
    <div className="space-y-5">
      {/* Landed Cost 4-Part Formula + Interactive Site Price Inputs */}
      <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
            <Calculator className="h-3.5 w-3.5" />
            <span>单品落地成本（Landed Cost）拆解与测试定价</span>
          </div>
          <span className="text-[11px] text-[#6B7280] tabular-nums">
            合计落地成本：
            <strong className="ml-1 text-sm text-[#111827]">
              ¥{b.totalLandedCostRmb.toFixed(2)} / 件
            </strong>
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 tabular-nums">
          <div className="rounded-xl border border-gray-200 bg-[#F9FAFB] p-3">
            <div className="text-[11px] text-[#6B7280]">1688 采购基准价</div>
            <div className="mt-1 text-sm font-semibold text-[#111827]">
              ¥{b.purchasePriceRmb.toFixed(2)}
            </div>
          </div>
          <div className="rounded-xl border border-gray-200 bg-[#F9FAFB] p-3">
            <div className="text-[11px] text-[#6B7280]">包材 BOM 合计</div>
            <div className="mt-1 text-sm font-semibold text-[#111827]">
              ¥{b.packagingBomRmb.toFixed(2)}
            </div>
          </div>
          <div className="rounded-xl border border-gray-200 bg-[#F9FAFB] p-3">
            <div className="text-[11px] text-[#6B7280]">国内质检人工摊销</div>
            <div className="mt-1 text-sm font-semibold text-[#111827]">
              ¥{b.qcLaborRmb.toFixed(2)}
            </div>
          </div>
          <div className="rounded-xl border border-gray-200 bg-[#F9FAFB] p-3">
            <div className="text-[11px] text-[#6B7280]">预估海运头程分摊</div>
            <div className="mt-1 text-sm font-semibold text-[#111827]">
              ¥{b.headFreightRmb.toFixed(2)}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 border-t border-gray-100 pt-3.5 sm:grid-cols-3 tabular-nums">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#374151]">
              英国站测试售价 (GBP £)
            </label>
            <NumberInput
              nullable
              min={0}
              value={ukSellingPriceGbp}
              onChange={onChangeUkPrice}
              placeholder="例如：19.99"
              className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-sm text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#374151]">
              德国站测试售价 (EUR €)
            </label>
            <NumberInput
              nullable
              min={0}
              value={deSellingPriceEur}
              onChange={onChangeDePrice}
              placeholder="例如：22.99"
              className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-sm text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#374151]">
              国内自包装质检人工 (¥/件)
            </label>
            <NumberInput
              min={0}
              value={qcLaborCostRmb}
              onChange={onChangeQcLabor}
              placeholder="1.50"
              className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-sm text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* UK & DE 3-Scenario Stress Tables */}
      <SiteMatrixCard matrix={stress.uk} />
      <SiteMatrixCard matrix={stress.de} />
    </div>
  );
}
