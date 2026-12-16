"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ExternalLink,
  Lightbulb,
  Loader2,
  PackageCheck,
  Plus,
  RotateCcw,
  Scale,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import {
  STATUS_LABELS,
  TARGET_SITE_LABELS,
  type ResearchStatus,
  type TargetSite,
} from "@/lib/evaluation";
import {
  computePackagingRecommendation,
  PHYSICAL_ATTRIBUTE_OPTIONS,
  type BomChecklistItem,
  type PhysicalAttributeType,
} from "@/lib/packaging-bom-recommender";
import type { ResearchPrepProject } from "@/lib/product-prep-types";
import { CustomSelect } from "./CustomSelect";
import { NumberInput } from "./NumberInput";

interface Props {
  projects: ResearchPrepProject[];
  selectedProjectId: string | null;
  onSelectProject: (id: string) => void;
  onProjectPackagingSaved?: (
    projectId: string,
    patch: {
      lengthCm: number;
      widthCm: number;
      heightCm: number;
      weightG: number;
      packagingCostRmb: number;
      fbaSizeTier: string;
      ukFbaFeeGbp: number;
      deFbaFeeEur: number;
    }
  ) => void;
  onToast?: (msg: string) => void;
}

const SITE_OPTIONS: Array<{ value: TargetSite; label: string }> = [
  { value: "UK_DE", label: "英德双站 (UK + DE)" },
  { value: "UK", label: "英国站 (UK)" },
  { value: "DE", label: "德国站 (DE)" },
];

const CATEGORY_BADGE: Record<
  BomChecklistItem["category"],
  { label: string; cls: string }
> = {
  outer: {
    label: "外包装",
    cls: "border-[#E5E7EB] bg-[#F9FAFB] text-[#374151]",
  },
  cushion: {
    label: "缓冲防护",
    cls: "border-sky-200/80 bg-sky-50 text-sky-700",
  },
  label: {
    label: "入仓贴标",
    cls: "border-indigo-200/80 bg-indigo-50 text-indigo-700",
  },
  compliance: {
    label: "法定合规",
    cls: "border-amber-200/90 bg-amber-50 text-amber-800",
  },
};

export function ProductPackagingRecommender({
  projects,
  selectedProjectId,
  onSelectProject,
  onProjectPackagingSaved,
  onToast,
}: Props) {
  const [statusScope, setStatusScope] = useState<"ALL" | ResearchStatus>("ALL");

  const scopedProjects = useMemo(() => {
    if (statusScope === "ALL") return projects;
    return projects.filter((p) => p.status === statusScope);
  }, [projects, statusScope]);

  const activeProject = useMemo(
    () =>
      projects.find((p) => p.id === selectedProjectId) ??
      scopedProjects[0] ??
      projects[0] ??
      null,
    [projects, scopedProjects, selectedProjectId]
  );

  // Bare item input state (1688 supplier bare dimensions & weight)
  const [targetSite, setTargetSite] = useState<TargetSite>(
    activeProject?.targetSite || "UK_DE"
  );
  const [bareLengthCm, setBareLengthCm] = useState<number>(
    activeProject?.lengthCm && activeProject.lengthCm > 2
      ? Math.round(Math.max(1, activeProject.lengthCm - 1.5) * 10) / 10
      : 18
  );
  const [bareWidthCm, setBareWidthCm] = useState<number>(
    activeProject?.widthCm && activeProject.widthCm > 2
      ? Math.round(Math.max(1, activeProject.widthCm - 1.5) * 10) / 10
      : 12
  );
  const [bareHeightCm, setBareHeightCm] = useState<number>(
    activeProject?.heightCm && activeProject.heightCm > 1.2
      ? Math.round(Math.max(0.5, activeProject.heightCm - 1.0) * 10) / 10
      : 4.5
  );
  const [bareWeightG, setBareWeightG] = useState<number>(
    activeProject?.weightG && activeProject.weightG > 50
      ? Math.max(10, Math.round(activeProject.weightG - 55))
      : 260
  );
  const [unitsPerPack, setUnitsPerPack] = useState<number>(1);
  const [physicalAttr, setPhysicalAttr] = useState<PhysicalAttributeType>(
    activeProject?.attrHasBattery ? "ELECTRONIC_BATTERY" : "STANDARD_NON_FRAGILE"
  );
  const [preferSoftBag, setPreferSoftBag] = useState<boolean>(false);

  // Sync inputs whenever user switches the linked research project
  useEffect(() => {
    if (!activeProject) return;
    setTargetSite(activeProject.targetSite);
    setPhysicalAttr(
      activeProject.attrHasBattery
        ? "ELECTRONIC_BATTERY"
        : "STANDARD_NON_FRAGILE"
    );
    if (
      activeProject.lengthCm > 0 &&
      activeProject.widthCm > 0 &&
      activeProject.heightCm > 0
    ) {
      setBareLengthCm(
        Math.round(Math.max(1, activeProject.lengthCm - 1.5) * 10) / 10
      );
      setBareWidthCm(
        Math.round(Math.max(1, activeProject.widthCm - 1.5) * 10) / 10
      );
      setBareHeightCm(
        Math.round(Math.max(0.5, activeProject.heightCm - 1.0) * 10) / 10
      );
    }
    if (activeProject.weightG > 0) {
      setBareWeightG(Math.max(10, Math.round(activeProject.weightG - 55)));
    }
    setUnitsPerPack(1);
    setSaveBanner(null);
  }, [activeProject?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Deterministic packaging & BOM calculation
  const computed = useMemo(
    () =>
      computePackagingRecommendation({
        productName: activeProject?.name || "未绑定商品",
        targetSite,
        bareLengthCm,
        bareWidthCm,
        bareHeightCm,
        bareWeightG,
        unitsPerPack,
        physicalAttr,
        preferSoftBagWhenEligible: preferSoftBag,
      }),
    [
      activeProject?.name,
      targetSite,
      bareLengthCm,
      bareWidthCm,
      bareHeightCm,
      bareWeightG,
      unitsPerPack,
      physicalAttr,
      preferSoftBag,
    ]
  );

  // Editable BOM state (reset whenever structural rule inputs change, while keeping manual edits smooth)
  const [bomRows, setBomRows] = useState<BomChecklistItem[]>(computed.bomItems);
  const [customOuterDims, setCustomOuterDims] = useState<{
    lengthCm: number;
    widthCm: number;
    heightCm: number;
    weightG: number;
  } | null>(null);

  useEffect(() => {
    setBomRows(computed.bomItems);
    setCustomOuterDims(null);
  }, [computed]);

  const effectiveOuter = customOuterDims ?? {
    lengthCm: computed.outerLengthCm,
    widthCm: computed.outerWidthCm,
    heightCm: computed.outerHeightCm,
    weightG: computed.grossWeightG,
  };

  const totalBomCostRmb = useMemo(
    () =>
      Math.round(
        bomRows
          .filter((r) => r.checked)
          .reduce(
            (sum, r) =>
              sum + Math.max(0, r.quantityPerUnit) * Math.max(0, r.unitPriceRmb),
            0
          ) * 100
      ) / 100,
    [bomRows]
  );

  const [saving, setSaving] = useState(false);
  const [saveBanner, setSaveBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const updateBomRow = (
    id: string,
    patch: Partial<Omit<BomChecklistItem, "id">>
  ) => {
    setBomRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  };

  const addCustomBomRow = () => {
    setBomRows((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}`,
        materialName: "自定义包材 / 说明书卡片",
        category: "label",
        specNote: "英德双语感谢卡 / 使用说明书",
        quantityPerUnit: 1,
        unitPriceRmb: 0.35,
        checked: true,
        required: false,
      },
    ]);
  };

  const removeBomRow = (id: string) => {
    setBomRows((prev) => prev.filter((r) => r.id !== id));
  };

  const handleApplyToWorkbench = async () => {
    if (!activeProject) {
      setSaveBanner({
        type: "error",
        text: "请先选择一个已同步的选品课题，再回写至工作台区块 C。",
      });
      return;
    }
    setSaving(true);
    setSaveBanner(null);
    try {
      const checkedSummary = bomRows
        .filter((r) => r.checked)
        .map(
          (r) =>
            `${r.materialName}${r.specNote ? `(${r.specNote})` : ""}×${
              r.quantityPerUnit
            }`
        )
        .join("；");

      const res = await fetch(
        `/api/research/${encodeURIComponent(activeProject.id)}/packaging`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lengthCm: effectiveOuter.lengthCm,
            widthCm: effectiveOuter.widthCm,
            heightCm: effectiveOuter.heightCm,
            weightG: effectiveOuter.weightG,
            bareWeightG: computed.bareTotalWeightG,
            packagingCostRmb: totalBomCostRmb,
            fbaSizeTier: computed.recommendedFbaSizeTier,
            ukFbaFeeGbp: computed.ukTier?.ukFeeGbp ?? 0,
            deFbaFeeEur: computed.deTier?.deFeeEur ?? 0,
            packagingNote: `${computed.outerPackageTypeLabel} ${effectiveOuter.lengthCm}×${effectiveOuter.widthCm}×${effectiveOuter.heightCm}cm（毛重 ${effectiveOuter.weightG}g）｜${checkedSummary}`,
            bomItems: bomRows.filter((r) => r.checked),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setSaveBanner({
          type: "error",
          text: data.error || "回写区块 C 失败，请稍后重试。",
        });
        return;
      }

      onProjectPackagingSaved?.(activeProject.id, {
        lengthCm: effectiveOuter.lengthCm,
        widthCm: effectiveOuter.widthCm,
        heightCm: effectiveOuter.heightCm,
        weightG: effectiveOuter.weightG,
        packagingCostRmb: totalBomCostRmb,
        fbaSizeTier: computed.recommendedFbaSizeTier,
        ukFbaFeeGbp: computed.ukTier?.ukFeeGbp ?? activeProject.ukFbaFeeGbp,
        deFbaFeeEur: computed.deTier?.deFeeEur ?? activeProject.deFbaFeeEur,
      });

      const msg =
        data.message ||
        `已成功回写外包装与包材成本 ¥${totalBomCostRmb.toFixed(2)} 到工作台区块 C！`;
      setSaveBanner({ type: "success", text: msg });
      onToast?.(msg);
    } catch {
      setSaveBanner({
        type: "error",
        text: "网络异常，回写工作台区块 C 失败。",
      });
    } finally {
      setSaving(false);
    }
  };

  const projectOptions = useMemo(() => {
    const list = scopedProjects.length > 0 ? scopedProjects : projects;
    return list.map((p) => ({
      value: p.id,
      label: `${p.name}（${STATUS_LABELS[p.status] || p.status} · ${
        TARGET_SITE_LABELS[p.targetSite] || p.targetSite
      }）`,
    }));
  }, [scopedProjects, projects]);

  const attrOptions = useMemo(
    () =>
      PHYSICAL_ATTRIBUTE_OPTIONS.map((o) => ({
        value: o.value,
        label: o.label,
      })),
    []
  );

  const selectedAttrMeta = PHYSICAL_ATTRIBUTE_OPTIONS.find(
    (o) => o.value === physicalAttr
  );

  return (
    <div className="space-y-6">
      {/* Top Project Binding & Scope Selector Bar */}
      <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#111827] text-white">
                <Box className="h-4 w-4" />
              </span>
              <h2 className="text-base font-semibold text-[#111827]">
                1688 裸品智能包装尺寸与英德合规 BOM 推荐器
              </h2>
            </div>
            <p className="text-xs text-[#6B7280]">
              输入 1688 供应商给的裸品尺寸、净重与产品物理属性，自动给出合规外包装规格、UK/DE FBA 尺寸分段、省费压缩提示与可编辑包材 BOM 清单，一键回写至选品工作台区块 C。
            </p>
          </div>

          {/* Quick Status Filter Pills */}
          <div className="inline-flex shrink-0 items-center rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-1 text-xs">
            {(
              [
                ["ALL", "全部课题"],
                ["APPROVED", "已立项"],
                ["SAMPLED", "已寄样"],
                ["RESEARCHING", "调研中"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusScope(key)}
                className={`rounded-lg px-2.5 py-1.5 font-medium transition cursor-pointer ${
                  statusScope === key
                    ? "bg-white text-[#111827] shadow-xs"
                    : "text-[#6B7280] hover:text-[#111827]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end border-t border-[#F3F4F6] pt-4">
          <div className="md:col-span-7">
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              关联选品课题（自动带入产品名、目标站点及当前区块 C 尺寸）
            </label>
            {projectOptions.length > 0 ? (
              <CustomSelect
                value={activeProject?.id || ""}
                onChange={(val) => onSelectProject(val)}
                options={projectOptions}
                ariaLabel="选择选品课题"
              />
            ) : (
              <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] px-3.5 py-2.5 text-xs text-[#6B7280]">
                暂无选品课题，仍可直接使用下方工具做裸品包材试算。
              </div>
            )}
          </div>

          <div className="md:col-span-3">
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              测算目标站点
            </label>
            <CustomSelect
              value={targetSite}
              onChange={(val) => setTargetSite(val as TargetSite)}
              options={SITE_OPTIONS}
            />
          </div>

          <div className="md:col-span-2 flex justify-end">
            {activeProject && (
              <Link
                href={`/research/${activeProject.id}`}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] hover:text-[#111827] transition"
              >
                <span>返回工作台</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        </div>
      </div>

      {saveBanner && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-medium ${
            saveBanner.type === "success"
              ? "border-emerald-200 bg-emerald-50/90 text-emerald-800"
              : "border-red-200 bg-red-50/90 text-red-700"
          }`}
        >
          <span className="flex items-center gap-2">
            {saveBanner.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
            )}
            <span>{saveBanner.text}</span>
          </span>
          {saveBanner.type === "success" && activeProject && (
            <Link
              href={`/research/${activeProject.id}`}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1 text-[11px] font-medium text-white hover:bg-emerald-800 transition"
            >
              <span>查看区块 C 利润重算</span>
              <ExternalLink className="h-3 w-3" />
            </Link>
          )}
        </div>
      )}

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left Column: 1688 Bare Item Input Parameters */}
        <div className="xl:col-span-5 space-y-5">
          <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#111827]">
                1. 输入 1688 供应商裸品参数
              </h3>
              <button
                type="button"
                onClick={() => {
                  setBareLengthCm(18);
                  setBareWidthCm(12);
                  setBareHeightCm(4.5);
                  setBareWeightG(260);
                  setUnitsPerPack(1);
                  setPhysicalAttr("STANDARD_NON_FRAGILE");
                  setPreferSoftBag(false);
                }}
                className="inline-flex items-center gap-1 text-[11px] text-[#6B7280] hover:text-[#111827] transition cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                <span>重置示例</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-[11.5px] font-medium text-[#4B5563]">
                  裸品长 (cm)
                </label>
                <NumberInput
                  value={bareLengthCm}
                  onChange={setBareLengthCm}
                  min={0}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-medium text-[#4B5563]">
                  裸品宽 (cm)
                </label>
                <NumberInput
                  value={bareWidthCm}
                  onChange={setBareWidthCm}
                  min={0}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-medium text-[#4B5563]">
                  裸品高 (cm)
                </label>
                <NumberInput
                  value={bareHeightCm}
                  onChange={setBareHeightCm}
                  min={0}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-[11.5px] font-medium text-[#4B5563]">
                  单件裸品净重 (g)
                </label>
                <NumberInput
                  value={bareWeightG}
                  onChange={setBareWeightG}
                  min={0}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11.5px] font-medium text-[#4B5563]">
                  单套包装件数 (PCS / 套装)
                </label>
                <NumberInput
                  value={unitsPerPack}
                  onChange={(v) => setUnitsPerPack(Math.max(1, Math.round(v)))}
                  min={1}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-[11.5px] font-medium text-[#4B5563]">
                商品物理属性（决定缓冲余量与防破损等级）
              </label>
              <CustomSelect
                value={physicalAttr}
                onChange={(val) =>
                  setPhysicalAttr(val as PhysicalAttributeType)
                }
                options={attrOptions}
              />
              {selectedAttrMeta && (
                <p className="mt-1.5 text-[11px] text-[#6B7280] leading-relaxed">
                  {selectedAttrMeta.description}
                </p>
              )}
            </div>

            {physicalAttr === "STANDARD_NON_FRAGILE" && (
              <label className="flex items-start gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preferSoftBag}
                  onChange={(e) => setPreferSoftBag(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 accent-[#111827]"
                />
                <span className="text-xs text-[#374151] leading-snug">
                  <strong className="font-medium text-[#111827]">
                    扁平轻量品优先改用加厚自封 PE 袋（争抢信封档）
                  </strong>
                  <span className="mt-0.5 block text-[11px] text-[#6B7280]">
                    裸品厚度 ≤ 3.2cm 且总重 ≤ 500g 时省去瓦楞纸盒厚度与重量，最大化压低 FBA 尾程费。
                  </span>
                </span>
              </label>
            )}
          </div>

          {/* Recommended Outer Package & Volumetric Weight Card */}
          <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#111827]">
                2. 推荐外包装规格与计费重核算
              </h3>
              <span className="rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-0.5 text-[11px] font-medium text-[#374151]">
                {computed.outerPackageTypeLabel}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2.5 tabular-nums">
              <div className="rounded-xl border border-[#F3F4F6] bg-[#F9FAFB] p-3">
                <div className="text-[10.5px] text-[#6B7280]">推荐外箱/袋尺寸</div>
                <div className="mt-1 text-sm font-semibold text-[#111827]">
                  {effectiveOuter.lengthCm}×{effectiveOuter.widthCm}×
                  {effectiveOuter.heightCm}
                  <span className="ml-0.5 text-[11px] font-normal text-[#6B7280]">
                    cm
                  </span>
                </div>
              </div>
              <div className="rounded-xl border border-[#F3F4F6] bg-[#F9FAFB] p-3">
                <div className="text-[10.5px] text-[#6B7280]">含包装毛重</div>
                <div className="mt-1 text-sm font-semibold text-[#111827]">
                  {effectiveOuter.weightG}g
                </div>
                <div className="mt-0.5 text-[10px] text-[#6B7280]">
                  裸品 {computed.bareTotalWeightG}g + 包材 {computed.packagingWeightG}g
                </div>
              </div>
              <div className="rounded-xl border border-[#F3F4F6] bg-[#F9FAFB] p-3">
                <div className="text-[10.5px] text-[#6B7280]">体积重 (/5000)</div>
                <div className="mt-1 text-sm font-semibold text-[#111827]">
                  {computed.volumetricWeightG}g
                </div>
                <div className="mt-0.5 text-[10px] text-[#6B7280]">
                  {computed.volumetricWeightG > effectiveOuter.weightG
                    ? "按体积重计费（抛货）"
                    : "按实际毛重计费"}
                </div>
              </div>
            </div>

            {/* UK & DE Dual-Site FBA Size Tier Cards */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 tabular-nums">
              {computed.ukTier && (
                <div className="rounded-xl border border-sky-200/80 bg-sky-50/40 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-sky-900">
                      🇬🇧 英国站 UK 分段
                    </span>
                    <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-[#111827] border border-sky-200/80">
                      {computed.ukTier.tierLabel}
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="text-lg font-bold text-[#111827]">
                      £{computed.ukTier.ukFeeGbp.toFixed(2)}
                    </span>
                    <span className="text-[11px] text-[#6B7280]">
                      计费重 {computed.ukTier.billableWeightG}g
                    </span>
                  </div>
                  <div className="mt-1 text-[10.5px] text-[#6B7280]">
                    本档上限 {computed.ukTier.maxAllowedDimsCm.join("×")}cm ·{" "}
                    {computed.ukTier.maxAllowedWeightG}g
                  </div>
                </div>
              )}

              {computed.deTier && (
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-amber-900">
                      🇩🇪 德国站 DE 分段
                    </span>
                    <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-[#111827] border border-amber-200/80">
                      {computed.deTier.tierLabel}
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between">
                    <span className="text-lg font-bold text-[#111827]">
                      €{computed.deTier.deFeeEur.toFixed(2)}
                    </span>
                    <span className="text-[11px] text-[#6B7280]">
                      计费重 {computed.deTier.billableWeightG}g
                    </span>
                  </div>
                  <div className="mt-1 text-[10.5px] text-[#6B7280]">
                    本档上限 {computed.deTier.maxAllowedDimsCm.join("×")}cm ·{" "}
                    {computed.deTier.maxAllowedWeightG}g
                  </div>
                </div>
              )}
            </div>

            {/* Compression & FBA Fee Savings Banner */}
            {computed.compressionTips.length > 0 ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                  <Lightbulb className="h-4 w-4 text-amber-600 shrink-0" />
                  <span>💡 压缩尺寸省 FBA 费建议（距下一更便宜档位 ≤ 1.5cm / 30g）</span>
                </div>
                <ul className="space-y-1 text-[11.5px] text-amber-900/90 leading-relaxed">
                  {computed.compressionTips.map((tip, idx) => (
                    <li key={idx}>• {tip}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/60 px-3.5 py-2.5 text-xs text-emerald-800">
                <Scale className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  当前推荐外包装尺寸位于合理档位区间，未触及 1.5cm / 30g 临界浪费边界。
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Editable Compliant Packaging BOM Checklist + One-Click Write-Back */}
        <div className="xl:col-span-7 flex flex-col">
          <div className="flex-1 rounded-2xl border border-[#E5E7EB] bg-white p-5 flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#111827] flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-[#0071E3]" />
                    <span>3. 英德合规包材 BOM 清单（可编辑单耗与单价）</span>
                  </h3>
                  <p className="mt-0.5 text-[11.5px] text-[#6B7280]">
                    已自动校验亚马逊塑料袋 5 英寸（12.7cm）防窒息警示贴规则、FNSKU 条码、原产地标及德国 VerpackG / GPSR 贴纸。
                  </p>
                </div>

                <button
                  type="button"
                  onClick={addCustomBomRow}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>新增包材项</span>
                </button>
              </div>

              {/* Suffocation Auto-Rule Alert Strip */}
              {computed.requiresSuffocationWarning && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200/90 bg-amber-50/75 px-3.5 py-2.5 text-[11.5px] text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    <strong>防窒息警示自动触发：</strong>当前包装袋开口宽约{" "}
                    <span className="font-semibold tabular-nums">
                      {computed.polybagOpeningCm}cm
                    </span>{" "}
                    ≥ 12.7cm（5 英寸），已自动为您勾选「防窒息警示贴 / 警示袋」，避免英国/德国 FBA 仓库拒收或强制收取高额代贴费。
                  </span>
                </div>
              )}

              {/* BOM Table */}
              <div className="overflow-x-auto rounded-xl border border-[#E5E7EB]">
                <table className="w-full border-collapse text-left text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] bg-[#F9FAFB] text-[11px] font-medium text-[#6B7280]">
                      <th className="w-10 py-2.5 pl-3 pr-2 text-center">选用</th>
                      <th className="px-2.5 py-2.5 min-w-[210px]">包材 / 合规贴标名称</th>
                      <th className="px-2 py-2.5 w-[76px] text-right">单耗</th>
                      <th className="px-2 py-2.5 w-[92px] text-right">单价 (¥)</th>
                      <th className="px-2.5 py-2.5 w-[76px] text-right">小计 (¥)</th>
                      <th className="w-9 py-2.5 pr-2 text-center" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6]">
                    {bomRows.map((row) => {
                      const sub =
                        Math.round(
                          Math.max(0, row.quantityPerUnit) *
                            Math.max(0, row.unitPriceRmb) *
                            100
                        ) / 100;
                      const badge = CATEGORY_BADGE[row.category];
                      return (
                        <tr
                          key={row.id}
                          className={`transition-colors ${
                            row.checked ? "bg-white" : "bg-[#F9FAFB]/60 opacity-60"
                          }`}
                        >
                          <td className="py-2.5 pl-3 pr-2 text-center align-top">
                            <input
                              type="checkbox"
                              checked={row.checked}
                              onChange={(e) =>
                                updateBomRow(row.id, {
                                  checked: e.target.checked,
                                })
                              }
                              className="mt-1 h-4 w-4 rounded border-gray-300 accent-[#111827] cursor-pointer"
                            />
                          </td>
                          <td className="px-2.5 py-2.5 align-top">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[9.5px] font-medium ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                              {row.required && (
                                <span className="rounded bg-[#111827] px-1.5 py-0.5 text-[9.5px] font-medium text-white">
                                  必选
                                </span>
                              )}
                            </div>
                            <input
                              type="text"
                              value={row.materialName}
                              onChange={(e) =>
                                updateBomRow(row.id, {
                                  materialName: e.target.value,
                                })
                              }
                              className="mt-1 w-full rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-xs font-medium text-[#111827] hover:border-[#E5E7EB] focus:border-[#111827] focus:bg-white focus:outline-none"
                            />
                            <input
                              type="text"
                              value={row.specNote}
                              onChange={(e) =>
                                updateBomRow(row.id, {
                                  specNote: e.target.value,
                                })
                              }
                              placeholder="规格说明..."
                              className="mt-0.5 w-full rounded-lg border border-transparent bg-transparent px-1 py-0.5 text-[11px] text-[#6B7280] hover:border-[#E5E7EB] focus:border-[#111827] focus:bg-white focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-2.5 align-top">
                            <NumberInput
                              value={row.quantityPerUnit}
                              onChange={(v) =>
                                updateBomRow(row.id, {
                                  quantityPerUnit: Math.max(0, v),
                                })
                              }
                              min={0}
                              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2 py-1 text-right text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
                            />
                          </td>
                          <td className="px-2 py-2.5 align-top">
                            <NumberInput
                              value={row.unitPriceRmb}
                              onChange={(v) =>
                                updateBomRow(row.id, {
                                  unitPriceRmb: Math.max(0, v),
                                })
                              }
                              min={0}
                              className="w-full rounded-lg border border-[#E5E7EB] bg-white px-2 py-1 text-right text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
                            />
                          </td>
                          <td className="px-2.5 py-2.5 text-right align-top font-semibold text-[#111827]">
                            ¥{sub.toFixed(2)}
                          </td>
                          <td className="py-2.5 pr-2 text-center align-top">
                            {!row.required && (
                              <button
                                type="button"
                                onClick={() => removeBomRow(row.id)}
                                title="移除该包材项"
                                className="rounded-lg p-1 text-[#9CA3AF] hover:bg-red-50 hover:text-red-600 transition cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Bottom Summary & One-Click Write-Back Action Bar */}
            <div className="rounded-2xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1 tabular-nums">
                <div className="text-xs text-[#6B7280]">
                  已勾选 {bomRows.filter((r) => r.checked).length} 项包材与合规贴标 · 单件包材 BOM 合计
                </div>
                <div className="flex flex-wrap items-baseline gap-3">
                  <span className="text-2xl font-bold tracking-tight text-[#111827]">
                    ¥{totalBomCostRmb.toFixed(2)}
                    <span className="ml-1 text-xs font-normal text-[#6B7280]">
                      / 件
                    </span>
                  </span>
                  <span className="text-[11.5px] text-[#6B7280]">
                    100套预算 ¥{(totalBomCostRmb * 100).toFixed(0)} · 500套预算 ¥
                    {(totalBomCostRmb * 500).toFixed(0)}
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled={saving || !activeProject}
                onClick={() => void handleApplyToWorkbench()}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#111827] px-5 py-2.5 text-xs sm:text-sm font-medium text-white hover:bg-[#374151] transition cursor-pointer disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <PackageCheck className="h-4 w-4" />
                )}
                <span>
                  {saving ? "回写中..." : "✓ 一键回写工作台区块 C"}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
