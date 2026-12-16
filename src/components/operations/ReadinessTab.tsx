"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { CustomSelect } from "../CustomSelect";
import type { RequirementKind } from "@/lib/erp-rules-engine";

interface ReadinessTask {
  id: string;
  code: string;
  category: string;
  marketplace: string;
  title: string;
  description: string;
  requirementType: RequirementKind;
  completed: boolean;
  completedAt: string | null;
  note: string;
  sortOrder: number;
}

interface ReadinessSummary {
  total: number;
  completedCount: number;
  completionPct: number;
  statutoryTotal: number;
  statutoryCompleted: number;
  statutoryPct: number;
}

const CATEGORY_LABELS: Record<string, string> = {
  ALL: "全部里程碑",
  STORE: "公司与店铺",
  TAX: "英德 VAT 税务",
  EPR: "德国 EPR / WEEE",
  REP: "欧代 / 英代",
  FINANCE: "跨境收款",
};

export function ReadinessTab({
  onToast,
}: {
  onToast: (type: "success" | "error", text: string) => void;
}) {
  const [tasks, setTasks] = useState<ReadinessTask[]>([]);
  const [summary, setSummary] = useState<ReadinessSummary>({
    total: 0,
    completedCount: 0,
    completionPct: 0,
    statutoryTotal: 0,
    statutoryCompleted: 0,
    statutoryPct: 0,
  });
  const [loading, setLoading] = useState(true);
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  // Add custom milestone state
  const [showAdd, setShowAdd] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newCategory, setNewCategory] = useState("STORE");
  const [newMarketplace, setNewMarketplace] = useState("BOTH");
  const [newReqType, setNewReqType] = useState<RequirementKind>("STATUTORY");
  const [adding, setAdding] = useState(false);

  const loadTasks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/operations/readiness", {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        const items = (data.items ?? []) as ReadinessTask[];
        setTasks(items);
        if (data.summary) setSummary(data.summary);
        const draftMap: Record<string, string> = {};
        for (const t of items) draftMap[t.id] = t.note || "";
        setNoteDrafts(draftMap);
      }
    } catch {
      onToast("error", "加载开店与合规筹备清单失败");
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const filteredTasks = useMemo(() => {
    if (categoryFilter === "ALL") return tasks;
    return tasks.filter((t) => t.category === categoryFilter);
  }, [tasks, categoryFilter]);

  const updateTask = async (
    id: string,
    patch: { completed?: boolean; note?: string }
  ) => {
    setSavingId(id);
    try {
      const res = await fetch("/api/operations/readiness", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, ...patch }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast("error", data.error || "更新筹备项失败");
        return;
      }
      setTasks(data.items ?? []);
      if (data.summary) setSummary(data.summary);
      if (patch.note !== undefined) {
        onToast("success", "筹备备注已保存");
      }
    } catch {
      onToast("error", "网络异常，更新失败");
    } finally {
      setSavingId(null);
    }
  };

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setAdding(true);
    try {
      const res = await fetch("/api/operations/readiness", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle.trim(),
          description: newDesc.trim(),
          category: newCategory,
          marketplace: newMarketplace,
          requirementType: newReqType,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast("error", data.error || "新增筹备里程碑失败");
        return;
      }
      const items = (data.items ?? []) as ReadinessTask[];
      setTasks(items);
      if (data.summary) setSummary(data.summary);
      const draftMap: Record<string, string> = {};
      for (const t of items) draftMap[t.id] = t.note || "";
      setNoteDrafts(draftMap);
      setNewTitle("");
      setNewDesc("");
      setShowAdd(false);
      onToast("success", "已新增开店筹备里程碑");
    } catch {
      onToast("error", "网络异常，新增失败");
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (id: string) => {
    setSavingId(id);
    try {
      const res = await fetch(
        `/api/operations/readiness?id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (res.ok) {
        setTasks(data.items ?? []);
        if (data.summary) setSummary(data.summary);
        onToast("success", "已删除自定义里程碑");
      }
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Progress Overview Card */}
      <div className="rounded-2xl border border-gray-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#111827]" />
              <h2 className="text-base font-semibold text-[#111827]">
                英德开店与合规筹备总览
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#6B7280]">
              面向尚未下店筹备期：集中追踪公司主体、亚马逊欧洲站 KYC、英国/德国 VAT、德国 VerpackG/WEEE、欧英代及收款账户进度
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#374151] transition cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新增筹备里程碑</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 tabular-nums">
          <div className="rounded-xl border border-gray-200 bg-[#F9FAFB] p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#374151]">整体筹备完成度</span>
              <span className="font-semibold text-[#111827]">
                {summary.completedCount} / {summary.total}（{summary.completionPct}%）
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-gray-200">
              <div
                className="h-full rounded-full bg-[#111827] transition-all duration-300"
                style={{ width: `${summary.completionPct}%` }}
              />
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 bg-[#F9FAFB] p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#374151]">
                法定硬性前置项（STATUTORY）
              </span>
              <span className="font-semibold text-emerald-700">
                {summary.statutoryCompleted} / {summary.statutoryTotal}（{summary.statutoryPct}%）
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-gray-200">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                style={{ width: `${summary.statutoryPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Add Custom Milestone Form */}
        {showAdd && (
          <form
            onSubmit={handleAddMilestone}
            className="rounded-xl border border-gray-200 bg-[#F9FAFB] p-4 space-y-3"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                  所属分类
                </label>
                <CustomSelect
                  ariaLabel="选择筹备分类"
                  size="sm"
                  fullWidth
                  value={newCategory}
                  onChange={setNewCategory}
                  options={[
                    { value: "STORE", label: "公司与店铺" },
                    { value: "TAX", label: "英德 VAT 税务" },
                    { value: "EPR", label: "德国 EPR / WEEE" },
                    { value: "REP", label: "欧代 / 英代" },
                    { value: "FINANCE", label: "跨境收款" },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                  适用站点
                </label>
                <CustomSelect
                  ariaLabel="选择适用站点"
                  size="sm"
                  fullWidth
                  value={newMarketplace}
                  onChange={setNewMarketplace}
                  options={[
                    { value: "BOTH", label: "英德通用" },
                    { value: "UK", label: "英国站 (UK)" },
                    { value: "DE", label: "德国站 (DE)" },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                  合规性质
                </label>
                <CustomSelect<RequirementKind>
                  ariaLabel="选择合规性质"
                  size="sm"
                  fullWidth
                  value={newReqType}
                  onChange={setNewReqType}
                  options={[
                    { value: "STATUTORY", label: "法定硬性 (STATUTORY)" },
                    { value: "AI_SUGGESTED", label: "AI 辅助建议 (AI_SUGGESTED)" },
                  ]}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                  里程碑标题 *
                </label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="例如：预约德国税务代理提交 VAT 申请材料"
                  className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                  说明 / 办理要求
                </label>
                <input
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="填写材料清单或预计耗时..."
                  className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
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
                <span>保存里程碑</span>
              </button>
            </div>
          </form>
        )}

        {/* Category Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-gray-100 pt-3">
          {Object.entries(CATEGORY_LABELS).map(([key, label]) => {
            const active = categoryFilter === key;
            const count =
              key === "ALL"
                ? tasks.length
                : tasks.filter((t) => t.category === key).length;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setCategoryFilter(key)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition cursor-pointer tabular-nums ${
                  active
                    ? "border-[#111827] bg-[#111827] text-white"
                    : "border-gray-200 bg-white text-[#4B5563] hover:bg-[#F3F4F6]"
                }`}
              >
                <span>{label}</span>
                <span className={active ? "text-white/75" : "text-[#9CA3AF]"}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Checklist Items */}
      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-14 text-xs text-[#6B7280]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>正在加载开店与合规筹备清单...</span>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {filteredTasks.map((task) => {
              const isStatutory = task.requirementType === "STATUTORY";
              const draft = noteDrafts[task.id] ?? task.note;
              const noteDirty = draft !== (task.note || "");

              return (
                <div
                  key={task.id}
                  className={`flex flex-col gap-3 p-5 transition-colors sm:flex-row sm:items-start ${
                    task.completed ? "bg-[#F9FAFB]/60" : "bg-white"
                  }`}
                >
                  <button
                    type="button"
                    disabled={savingId === task.id}
                    onClick={() =>
                      void updateTask(task.id, { completed: !task.completed })
                    }
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition cursor-pointer ${
                      task.completed
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : "border-gray-300 bg-white hover:border-[#111827]"
                    }`}
                  >
                    {task.completed && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                  </button>

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {isStatutory ? (
                        <span className="rounded-md border border-[#111827] bg-[#111827] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                          法定硬性 · STATUTORY
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#BFDBFE] bg-[#F0F7FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#0071E3]">
                          <Sparkles className="h-2.5 w-2.5" />
                          AI 辅助建议
                        </span>
                      )}
                      <span className="rounded-md border border-gray-200 bg-[#F9FAFB] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[#4B5563]">
                        {task.marketplace === "BOTH"
                          ? "UK · DE"
                          : task.marketplace}
                      </span>
                      <span className="rounded-md border border-gray-200 bg-white px-1.5 py-0.5 text-[10.5px] text-[#6B7280]">
                        {CATEGORY_LABELS[task.category] || task.category}
                      </span>
                      <h3
                        className={`text-sm font-semibold ${
                          task.completed
                            ? "text-[#9CA3AF] line-through"
                            : "text-[#111827]"
                        }`}
                      >
                        {task.title}
                      </h3>
                    </div>

                    {task.description && (
                      <p className="text-xs leading-relaxed text-[#6B7280]">
                        {task.description}
                      </p>
                    )}

                    <div className="flex items-center gap-2 pt-0.5">
                      <input
                        type="text"
                        value={draft}
                        onChange={(e) =>
                          setNoteDrafts((prev) => ({
                            ...prev,
                            [task.id]: e.target.value,
                          }))
                        }
                        onBlur={() => {
                          if (noteDirty) {
                            void updateTask(task.id, { note: draft });
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && noteDirty) {
                            e.preventDefault();
                            void updateTask(task.id, { note: draft });
                          }
                        }}
                        placeholder="添加办理备注：服务商名称、税号/LUCID/EORI 受理单号或预计下号日期..."
                        className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-1.5 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                      />
                      {noteDirty && (
                        <button
                          type="button"
                          onClick={() =>
                            void updateTask(task.id, { note: draft })
                          }
                          className="shrink-0 rounded-lg bg-[#111827] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#374151] cursor-pointer"
                        >
                          保存备注
                        </button>
                      )}
                      {task.code.startsWith("CUSTOM_") && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(task.id)}
                          className="shrink-0 rounded-lg p-1.5 text-[#9CA3AF] hover:bg-red-50 hover:text-red-600 cursor-pointer"
                          title="删除自定义里程碑"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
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
