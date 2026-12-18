"use client";

import { useCallback, useEffect, useState } from "react";
import {
  X,
  Target,
  Plus,
  Trash2,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import { NumberInput } from "./NumberInput";

interface CalibrationRow {
  id: string;
  researchId: string | null;
  categoryTag: string;
  site: string;
  actualAvgPrice: number;
  actualReturnRatePct: number;
  actualAvgCpc: number;
  actualFreightPerKg: number;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
}

export function CalibrationManagerModal({ open, onClose, onChanged }: Props) {
  const [records, setRecords] = useState<CalibrationRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [site, setSite] = useState<"UK" | "DE">("DE");
  const [categoryTag, setCategoryTag] = useState("");
  const [actualAvgPrice, setActualAvgPrice] = useState<number>(24.99);
  const [actualReturnRatePct, setActualReturnRatePct] = useState<number>(9.5);
  const [actualAvgCpc, setActualAvgCpc] = useState<number>(0.55);
  const [actualFreightPerKg, setActualFreightPerKg] = useState<number>(19);
  const [notes, setNotes] = useState("");

  const loadRecords = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/calibration", { cache: "no-store" });
      const json = (await res.json()) as {
        ok?: boolean;
        items?: CalibrationRow[];
        error?: string;
      };
      if (!res.ok) {
        setError(json.error || "加载实盘校准记录失败");
        return;
      }
      setRecords(Array.isArray(json.items) ? json.items : []);
    } catch {
      setError("网络异常，加载实盘校准记录失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setNotice(null);
      void loadRecords();
    }
  }, [open, loadRecords]);

  if (!open) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryTag.trim()) {
      setError("请填写类目标签（例如：手电筒/户外照明、居家密封条）。");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/calibration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          site,
          categoryTag: categoryTag.trim(),
          actualAvgPrice,
          actualReturnRatePct,
          actualAvgCpc,
          actualFreightPerKg,
          notes: notes.trim() || null,
          isActive: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "保存实盘校准失败");
        return;
      }
      setCategoryTag("");
      setNotes("");
      setNotice(`已激活 ${site} 站实盘校准记录，同站点模型参数已自动纠偏。`);
      await loadRecords();
      onChanged();
    } catch {
      setError("网络异常，保存实盘校准失败");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (row: CalibrationRow) => {
    try {
      const res = await fetch("/api/calibration", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...row,
          isActive: !row.isActive,
        }),
      });
      if (res.ok) {
        await loadRecords();
        onChanged();
      }
    } catch {
      // ignore
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/calibration?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (res.ok) {
        await loadRecords();
        onChanged();
      }
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4 py-6 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F0F7FF] text-[#0071E3]">
              <Target className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#111827]">
                实盘参数闭环自校准（CALIBRATED）
              </h3>
              <p className="text-xs text-[#6B7280]">
                录入真实售卖记录（如手电筒或新品实际退货率、CPC 与头程单价），激活后自动纠偏同站点量化引擎先验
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

        {/* Add Form */}
        <form
          onSubmit={handleAdd}
          className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 space-y-3.5"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#374151]">
                目标站点
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {(["UK", "DE"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSite(s)}
                    className={`rounded-lg border py-1.5 text-xs font-medium transition cursor-pointer ${
                      site === s
                        ? "border-[#111827] bg-[#111827] text-white"
                        : "border-[#E5E7EB] bg-white text-[#4B5563]"
                    }`}
                  >
                    {s === "UK" ? "🇬🇧 UK (£)" : "🇩🇪 DE (€)"}
                  </button>
                ))}
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[#374151]">
                实盘类目标签 *
              </label>
              <input
                type="text"
                value={categoryTag}
                onChange={(e) => setCategoryTag(e.target.value)}
                placeholder="例如：手电筒 / 户外照明、厨房收纳、门窗密封"
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 tabular-nums">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                实际成交均价 ({site === "DE" ? "€" : "£"})
              </label>
              <NumberInput
                min={0}
                value={actualAvgPrice}
                onChange={setActualAvgPrice}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-[#111827]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                实际退货率 (%)
              </label>
              <NumberInput
                min={0}
                max={60}
                value={actualReturnRatePct}
                onChange={setActualReturnRatePct}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-[#111827]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                实际平均 CPC ({site === "DE" ? "€" : "£"})
              </label>
              <NumberInput
                min={0}
                value={actualAvgCpc}
                onChange={setActualAvgCpc}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-[#111827]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                实际头程 (¥/kg)
              </label>
              <NumberInput
                min={0}
                value={actualFreightPerKg}
                onChange={setActualFreightPerKg}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs text-[#111827]"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="备注（可选，例如：2026 Q3 德站手电筒 300 单实盘结算数据）"
              className="flex-1 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
            />
            <button
              type="submit"
              disabled={saving}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#111827] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#374151] transition disabled:opacity-50 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              <span>录入并激活校准</span>
            </button>
          </div>
        </form>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
            {error}
          </div>
        )}
        {notice && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* Saved Calibration List */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-[#111827]">
            已保存的实盘校准先验（{records.length} 条）
          </div>
          {loading ? (
            <div className="py-6 text-center text-xs text-[#6B7280]">
              <Loader2 className="mx-auto h-4 w-4 animate-spin mb-1" />
              加载中...
            </div>
          ) : records.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-4 py-6 text-center text-xs text-[#6B7280]">
              暂无实盘校准记录。录入并激活后，系统会自动以实盘退货率、CPC 与头程单价覆盖默认推算参数。
            </div>
          ) : (
            <div className="space-y-2 tabular-nums">
              {records.map((r) => {
                const sym = r.site === "DE" ? "€" : "£";
                return (
                  <div
                    key={r.id}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      r.isActive
                        ? "border-[#BFDBFE] bg-[#F0F7FF]/50"
                        : "border-[#E5E7EB] bg-white opacity-70"
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-[#111827]">
                          {r.site === "DE" ? "🇩🇪 DE" : "🇬🇧 UK"}
                        </span>
                        <span className="font-semibold text-[#111827]">
                          {r.categoryTag}
                        </span>
                        {r.isActive && (
                          <span className="rounded-full bg-[#0071E3] px-2 py-0.5 text-[10px] font-medium text-white">
                            已激活校准
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#4B5563]">
                        均价 {sym}
                        {r.actualAvgPrice.toFixed(2)} · 退货率{" "}
                        <strong>{r.actualReturnRatePct.toFixed(1)}%</strong> ·
                        CPC{" "}
                        <strong>
                          {sym}
                          {r.actualAvgCpc.toFixed(2)}
                        </strong>{" "}
                        · 头程{" "}
                        <strong>¥{r.actualFreightPerKg.toFixed(1)}/kg</strong>
                      </div>
                      {r.notes && (
                        <div className="text-[10.5px] text-[#6B7280]">
                          {r.notes}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(r)}
                        className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
                      >
                        {r.isActive ? "停用" : "激活"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(r.id)}
                        className="rounded-lg p-1.5 text-[#9CA3AF] hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        title="删除记录"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
