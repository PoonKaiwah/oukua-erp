"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  COMPLIANCE_STATUS_META,
  type ComplianceStatus,
  type SerializedComplianceItem,
  type SerializedProduct,
} from "@/lib/product-types";
import type { RequirementKind } from "@/lib/erp-rules-engine";
import { CustomSelect } from "./CustomSelect";

const STATUS_OPTIONS = (
  Object.keys(COMPLIANCE_STATUS_META) as ComplianceStatus[]
).map((key) => ({
  value: key,
  label: COMPLIANCE_STATUS_META[key].label,
  dotClassName: COMPLIANCE_STATUS_META[key].dotClass,
}));

export function ProductComplianceSection({
  product,
  onUpdated,
  onNotice,
}: {
  product: SerializedProduct;
  onUpdated: (next: SerializedProduct) => void;
  onNotice: (type: "success" | "error", text: string) => void;
}) {
  const [initializing, setInitializing] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [showAdd, setShowAdd] = useState(false);
  const [newMarketplace, setNewMarketplace] = useState<"UK" | "DE" | "BOTH">(
    "DE"
  );
  const [newType, setNewType] = useState<RequirementKind>("STATUTORY");
  const [newTitle, setNewTitle] = useState("");
  const [newEvidenceNote, setNewEvidenceNote] = useState("");
  const [adding, setAdding] = useState(false);

  const syncedForIdRef = useRef<string | null>(null);

  // Idempotently initialize default UK/DE statutory checklists for legacy SKUs
  useEffect(() => {
    if (
      product.complianceChecklists.length > 0 ||
      syncedForIdRef.current === product.id
    ) {
      return;
    }
    syncedForIdRef.current = product.id;
    let active = true;
    setInitializing(true);
    fetch(`/api/products/${product.id}/compliance`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data?.product) {
          onUpdated(data.product as SerializedProduct);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setInitializing(false);
      });
    return () => {
      active = false;
    };
  }, [product.id, product.complianceChecklists.length, onUpdated]);

  useEffect(() => {
    const map: Record<string, string> = {};
    for (const item of product.complianceChecklists) {
      map[item.id] = item.evidenceNote;
    }
    setNoteDrafts(map);
  }, [product.complianceChecklists]);

  const updateChecklistItem = async (
    item: SerializedComplianceItem,
    patch: { status?: ComplianceStatus; evidenceNote?: string }
  ) => {
    setSavingId(item.id);
    try {
      const res = await fetch(`/api/products/${product.id}/compliance`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checklistId: item.id,
          ...patch,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotice("error", data.error || "更新合规项失败");
        return;
      }
      if (data.product) onUpdated(data.product as SerializedProduct);
    } catch {
      onNotice("error", "网络异常，更新合规项失败");
    } finally {
      setSavingId(null);
    }
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) {
      onNotice("error", "请输入合规核查项名称");
      return;
    }
    setAdding(true);
    try {
      const res = await fetch(`/api/products/${product.id}/compliance`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          marketplace: newMarketplace,
          requirementType: newType,
          title: newTitle.trim(),
          evidenceNote: newEvidenceNote.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onNotice("error", data.error || "新增合规项失败");
        return;
      }
      if (data.product) onUpdated(data.product as SerializedProduct);
      setNewTitle("");
      setNewEvidenceNote("");
      setShowAdd(false);
      onNotice("success", "已新增合规核查项");
    } catch {
      onNotice("error", "网络异常，新增失败");
    } finally {
      setAdding(false);
    }
  };

  const handleDeleteItem = async (checklistId: string) => {
    setSavingId(checklistId);
    try {
      const res = await fetch(
        `/api/products/${product.id}/compliance?checklistId=${encodeURIComponent(
          checklistId
        )}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        onNotice("error", data.error || "删除合规项失败");
        return;
      }
      if (data.product) onUpdated(data.product as SerializedProduct);
    } catch {
      onNotice("error", "网络异常，删除失败");
    } finally {
      setSavingId(null);
    }
  };

  const statutoryItems = product.complianceChecklists.filter(
    (c) => c.requirementType === "STATUTORY" && c.status !== "NOT_APPLICABLE"
  );
  const statutoryDone = statutoryItems.filter(
    (c) => c.status === "COMPLETED"
  ).length;

  const grouped: Array<{ key: "UK" | "DE" | "BOTH"; label: string }> = [
    { key: "UK", label: "英国站（UKCA / 英代 / 插头与锂电）" },
    { key: "DE", label: "德国站（VerpackG / WEEE / PPWR / CE / 欧代）" },
    { key: "BOTH", label: "英德通用合规项" },
  ];

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
            <ShieldCheck className="h-4 w-4 text-[#111827]" />
            <span>英德结构化合规证据核查表（Compliance Checklist）</span>
          </div>
          <p className="mt-0.5 text-[11px] text-[#6B7280]">
            严格区分「法定硬性要求（STATUTORY）」与「AI 辅助建议（AI_SUGGESTED）」，逐项沉淀注册号与检测凭证备注
          </p>
        </div>

        <div className="flex items-center gap-2 tabular-nums">
          <span className="rounded-full border border-gray-200 bg-[#F9FAFB] px-2.5 py-1 text-[11px] font-medium text-[#374151]">
            法定硬性完成 {statutoryDone} / {statutoryItems.length}
          </span>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl bg-[#111827] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#374151] transition cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新增核查项</span>
          </button>
        </div>
      </div>

      {showAdd && (
        <form
          onSubmit={handleAddItem}
          className="rounded-xl border border-gray-200 bg-[#F9FAFB] p-3.5 space-y-3"
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                适用站点
              </label>
              <CustomSelect<"UK" | "DE" | "BOTH">
                ariaLabel="选择适用站点"
                size="sm"
                fullWidth
                value={newMarketplace}
                onChange={setNewMarketplace}
                options={[
                  { value: "UK", label: "英国站 (UK)", badge: "UK" },
                  { value: "DE", label: "德国站 (DE)", badge: "DE" },
                  { value: "BOTH", label: "英德通用", badge: "UK+DE" },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                合规性质（强制区分）
              </label>
              <CustomSelect<RequirementKind>
                ariaLabel="选择合规性质"
                size="sm"
                fullWidth
                value={newType}
                onChange={setNewType}
                options={[
                  {
                    value: "STATUTORY",
                    label: "法定硬性要求 (STATUTORY)",
                    dotClassName: "bg-[#111827]",
                  },
                  {
                    value: "AI_SUGGESTED",
                    label: "AI 辅助建议 (AI_SUGGESTED)",
                    dotClassName: "bg-[#0071E3]",
                  },
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                核查项标题 *
              </label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="例如：德国 LFGB 食品接触安全测试报告"
                className="w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                凭证号 / 证据备注
              </label>
              <input
                type="text"
                value={newEvidenceNote}
                onChange={(e) => setNewEvidenceNote(e.target.value)}
                placeholder="例如：检测报告编号 / LUCID 注册号..."
                className="w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs text-[#6B7280] cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={adding}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0071E3] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#0077ED] cursor-pointer disabled:opacity-60"
            >
              {adding && <Loader2 className="h-3 w-3 animate-spin" />}
              <span>保存核查项</span>
            </button>
          </div>
        </form>
      )}

      {initializing ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#6B7280]">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>正在初始化英德法定合规清单...</span>
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map((g) => {
            const list = product.complianceChecklists.filter(
              (c) => c.marketplace === g.key
            );
            if (list.length === 0) return null;

            return (
              <div key={g.key} className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
                  {g.label}
                </div>
                <div className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-[#F9FAFB]/40">
                  {list.map((item) => {
                    const isStatutory = item.requirementType === "STATUTORY";
                    const draft = noteDrafts[item.id] ?? item.evidenceNote;
                    const noteDirty = draft !== item.evidenceNote;

                    return (
                      <div
                        key={item.id}
                        className="flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {isStatutory ? (
                              <span className="inline-flex items-center rounded-md border border-[#111827] bg-[#111827] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                法定硬性 · STATUTORY
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md border border-[#BFDBFE] bg-[#F0F7FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#0071E3]">
                                <Sparkles className="h-2.5 w-2.5" />
                                AI 辅助建议
                              </span>
                            )}
                            <span className="text-xs font-medium text-[#111827]">
                              {item.title}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              value={draft}
                              onChange={(e) =>
                                setNoteDrafts((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.value,
                                }))
                              }
                              onBlur={() => {
                                if (noteDirty) {
                                  void updateChecklistItem(item, {
                                    evidenceNote: draft,
                                  });
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && noteDirty) {
                                  e.preventDefault();
                                  void updateChecklistItem(item, {
                                    evidenceNote: draft,
                                  });
                                }
                              }}
                              placeholder="填写凭证编号、注册号（如 LUCID / WEEE / DoC 文件路径）..."
                              className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11.5px] text-[#374151] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:outline-none"
                            />
                            {noteDirty && (
                              <button
                                type="button"
                                onClick={() =>
                                  void updateChecklistItem(item, {
                                    evidenceNote: draft,
                                  })
                                }
                                className="shrink-0 rounded-lg bg-[#111827] p-1.5 text-white hover:bg-[#374151] cursor-pointer"
                                title="保存备注"
                              >
                                <Check className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <CustomSelect<ComplianceStatus>
                            ariaLabel="合规核查状态"
                            size="sm"
                            align="right"
                            value={item.status}
                            onChange={(nextStatus) =>
                              void updateChecklistItem(item, {
                                status: nextStatus,
                              })
                            }
                            menuClassName="min-w-[132px]"
                            options={STATUS_OPTIONS}
                          />

                          {item.itemCode.startsWith("CUSTOM_") && (
                            <button
                              type="button"
                              disabled={savingId === item.id}
                              onClick={() => void handleDeleteItem(item.id)}
                              className="rounded-lg p-1.5 text-[#9CA3AF] hover:bg-red-50 hover:text-red-600 cursor-pointer"
                              title="删除自定义核查项"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
