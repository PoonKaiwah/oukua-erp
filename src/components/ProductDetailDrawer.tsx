"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  X,
  Save,
  Loader2,
  Check,
  AlertCircle,
  Lock,
  ExternalLink,
  Plus,
  Trash2,
  Pencil,
  Upload,
  FileText,
  Compass,
  Package,
  ShieldCheck,
  Rocket,
  ImagePlus,
  Calculator,
  Link2,
} from "lucide-react";
import {
  analyzeFbaSizeAndThreshold,
  calculate3ScenarioProfitMatrix,
} from "@/lib/erp-rules-engine";
import {
  buildAmazonDpUrl,
  checkProductPublishReadiness,
  COMPLIANCE_FLAG_OPTIONS,
  LISTING_STATUS_META,
  PRODUCT_STATUS_META,
  type ComplianceFlag,
  type ListingStatus,
  type MappingMarketplace,
  type ProductStatus,
  type SerializedMapping,
  type SerializedProduct,
} from "@/lib/product-types";
import { build1688SearchUrl } from "@/lib/sourcing";
import {
  ProductThumbnail,
  QUANT_VERDICT_BADGE_META,
  QuantVerdictBadge,
} from "./Badges";
import { CustomSelect } from "./CustomSelect";
import { NumberInput } from "./NumberInput";
import {
  FbaThresholdCard,
  PackagingBomSection,
  ProfitStressMatrixSection,
} from "./ProductPackagingAndStress";
import { ProductComplianceSection } from "./ProductComplianceSection";

interface Props {
  product: SerializedProduct | null;
  onClose: () => void;
  onUpdated: (next: SerializedProduct) => void;
  onDeleted: (deletedId: string) => void;
}

type DrawerTab = "basics" | "profit" | "compliance" | "mappings" | "selection";

interface EditableFormState {
  nameCn: string;
  nameEn: string;
  imageUrl: string;
  status: ProductStatus;
  netWeightG: number | null;
  packageLengthCm: number | null;
  packageWidthCm: number | null;
  packageHeightCm: number | null;
  grossWeightG: number | null;
  packagingNote: string;
  fnskuFileUrl: string;
  sourcingUrl: string;
  defaultPurchasePrice: number | null;
  moq: number | null;
  estimatedHeadFreight: number | null;
  qcLaborCostRmb: number;
  supplierLeadTimeDays: number;
  peakSeasonStartDate: string;
  ukSellingPriceGbp: number | null;
  deSellingPriceEur: number | null;
  customsNameCn: string;
  customsNameEn: string;
  hsCode: string;
  declaredValueUsd: number | null;
  complianceFlags: ComplianceFlag[];
  keywordsUk: string;
  keywordsDe: string;
  painPointsNote: string;
}

interface MappingDraft {
  marketplace: MappingMarketplace;
  storeName: string;
  msku: string;
  fnsku: string;
  asin: string;
  sellingPrice: number | null;
  listingStatus: ListingStatus;
}

const EMPTY_MAPPING_DRAFT: MappingDraft = {
  marketplace: "UK",
  storeName: "默认主店铺",
  msku: "",
  fnsku: "",
  asin: "",
  sellingPrice: null,
  listingStatus: "PENDING",
};

function toEditableForm(p: SerializedProduct): EditableFormState {
  return {
    nameCn: p.nameCn,
    nameEn: p.nameEn,
    imageUrl: p.imageUrl,
    status: p.status,
    netWeightG: p.netWeightG,
    packageLengthCm: p.packageLengthCm,
    packageWidthCm: p.packageWidthCm,
    packageHeightCm: p.packageHeightCm,
    grossWeightG: p.grossWeightG,
    packagingNote: p.packagingNote,
    fnskuFileUrl: p.fnskuFileUrl,
    sourcingUrl: p.sourcingUrl,
    defaultPurchasePrice: p.defaultPurchasePrice,
    moq: p.moq,
    estimatedHeadFreight: p.estimatedHeadFreight,
    qcLaborCostRmb: p.qcLaborCostRmb ?? 1.5,
    supplierLeadTimeDays: p.supplierLeadTimeDays ?? 7,
    peakSeasonStartDate: p.peakSeasonStartDate || "",
    ukSellingPriceGbp:
      p.ukSellingPriceGbp ??
      p.mappings.find((m) => m.marketplace === "UK" && m.sellingPrice)?.sellingPrice ??
      null,
    deSellingPriceEur:
      p.deSellingPriceEur ??
      p.mappings.find((m) => m.marketplace === "DE" && m.sellingPrice)?.sellingPrice ??
      null,
    customsNameCn: p.customsNameCn,
    customsNameEn: p.customsNameEn,
    hsCode: p.hsCode,
    declaredValueUsd: p.declaredValueUsd,
    complianceFlags: [...p.complianceFlags],
    keywordsUk: p.keywordsUk,
    keywordsDe: p.keywordsDe,
    painPointsNote: p.painPointsNote,
  };
}

export function ProductDetailDrawer({
  product,
  onClose,
  onUpdated,
  onDeleted,
}: Props) {
  const [activeTab, setActiveTab] = useState<DrawerTab>("basics");
  const [form, setForm] = useState<EditableFormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [uploadingFnsku, setUploadingFnsku] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [notice, setNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Mapping add & inline edit states
  const [showAddMapping, setShowAddMapping] = useState(false);
  const [addDraft, setAddDraft] = useState<MappingDraft>(EMPTY_MAPPING_DRAFT);
  const [savingMapping, setSavingMapping] = useState(false);
  const [editingMappingId, setEditingMappingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<MappingDraft>(EMPTY_MAPPING_DRAFT);
  const [deletingMappingId, setDeletingMappingId] = useState<string | null>(
    null
  );
  const [mappingError, setMappingError] = useState<string | null>(null);

  const fnskuInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const prevProductIdRef = useRef<string | null>(null);

  // Sync form state whenever opening a different product (preserve unsaved form edits if only mappings updated)
  useEffect(() => {
    if (!product) {
      prevProductIdRef.current = null;
      setForm(null);
      return;
    }
    if (prevProductIdRef.current !== product.id) {
      prevProductIdRef.current = product.id;
      setForm(toEditableForm(product));
      setActiveTab("basics");
      setNotice(null);
      setMappingError(null);
      setShowAddMapping(false);
      setEditingMappingId(null);
      setAddDraft({
        ...EMPTY_MAPPING_DRAFT,
        msku: `${product.localSku}-UK`,
      });
    } else {
      // Keep status synchronized when status changes from header/publish
      setForm((prev) => (prev ? { ...prev, status: product.status } : prev));
    }
  }, [product]);

  // Close drawer on Escape
  useEffect(() => {
    if (!product) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [product, onClose]);

  const liveFba = useMemo(
    () =>
      analyzeFbaSizeAndThreshold({
        lengthCm: form?.packageLengthCm,
        widthCm: form?.packageWidthCm,
        heightCm: form?.packageHeightCm,
        grossWeightG: form?.grossWeightG,
      }),
    [
      form?.packageLengthCm,
      form?.packageWidthCm,
      form?.packageHeightCm,
      form?.grossWeightG,
    ]
  );

  const liveStress = useMemo(() => {
    const bomTotal = product?.packagingBomTotalRmb ?? 0;
    const ukPrice =
      form?.ukSellingPriceGbp ??
      product?.mappings.find((m) => m.marketplace === "UK" && m.sellingPrice)
        ?.sellingPrice ??
      null;
    const dePrice =
      form?.deSellingPriceEur ??
      product?.mappings.find((m) => m.marketplace === "DE" && m.sellingPrice)
        ?.sellingPrice ??
      null;
    return calculate3ScenarioProfitMatrix({
      purchasePriceRmb: form?.defaultPurchasePrice,
      packagingBomRmb: bomTotal,
      qcLaborRmb: form?.qcLaborCostRmb ?? 1.5,
      headFreightRmb: form?.estimatedHeadFreight,
      ukSellingPriceGbp: ukPrice,
      deSellingPriceEur: dePrice,
      ukFbaFeeGbp: liveFba.ukFeeGbp,
      deFbaFeeEur: liveFba.deFeeEur,
    });
  }, [
    product?.packagingBomTotalRmb,
    product?.mappings,
    form?.defaultPurchasePrice,
    form?.qcLaborCostRmb,
    form?.estimatedHeadFreight,
    form?.ukSellingPriceGbp,
    form?.deSellingPriceEur,
    liveFba.ukFeeGbp,
    liveFba.deFeeEur,
  ]);

  const readiness = useMemo(() => {
    if (!product || !form) return { ready: false, missingReasons: [] as string[] };
    return checkProductPublishReadiness({
      packageLengthCm: form.packageLengthCm,
      packageWidthCm: form.packageWidthCm,
      packageHeightCm: form.packageHeightCm,
      grossWeightG: form.grossWeightG,
      mappings: product.mappings,
    });
  }, [product, form]);

  if (!product || !form) return null;

  const showNotice = (type: "success" | "error", text: string) => {
    setNotice({ type, text });
    if (type === "success") {
      setTimeout(() => {
        setNotice((prev) => (prev?.text === text ? null : prev));
      }, 4000);
    }
  };

  const updateField = <K extends keyof EditableFormState>(
    key: K,
    val: EditableFormState[K]
  ) => {
    setForm((prev) => (prev ? { ...prev, [key]: val } : prev));
  };

  const toggleComplianceFlag = (flag: ComplianceFlag) => {
    setForm((prev) => {
      if (!prev) return prev;
      const exists = prev.complianceFlags.includes(flag);
      const next = exists
        ? prev.complianceFlags.filter((f) => f !== flag)
        : [...prev.complianceFlags, flag];
      return { ...prev, complianceFlags: next };
    });
  };

  const handleSaveForm = async (overrideStatus?: ProductStatus) => {
    if (!form.nameCn.trim()) {
      showNotice("error", "中文品名不能为空");
      return;
    }
    const isPublishAction = Boolean(overrideStatus);
    if (isPublishAction) setPublishing(true);
    else setSaving(true);
    setNotice(null);

    try {
      const payload = {
        ...form,
        status: overrideStatus ?? form.status,
      };
      const res = await fetch(`/api/products/${product.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showNotice("error", data.error || "保存商品主档失败");
        return;
      }
      const saved = data.item as SerializedProduct;
      setForm(toEditableForm(saved));
      onUpdated(saved);
      showNotice(
        "success",
        overrideStatus === "ACTIVE"
          ? `已发布为「在售」并同步保存全部参数（${saved.localSku}）`
          : "已保存商品主档与包装合规参数"
      );
    } catch {
      showNotice("error", "网络异常，保存失败，请重试");
    } finally {
      setSaving(false);
      setPublishing(false);
    }
  };

  const handleQuickStatusChange = async (nextStatus: ProductStatus) => {
    updateField("status", nextStatus);
    await handleSaveForm(nextStatus);
  };

  const handleUploadAsset = async (
    file: File,
    kind: "fnsku" | "image"
  ) => {
    if (kind === "fnsku") setUploadingFnsku(true);
    else setUploadingImg(true);
    setNotice(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok || !data.url) {
        showNotice("error", data.error || "上传文件失败");
        return;
      }
      if (kind === "fnsku") {
        updateField("fnskuFileUrl", data.url);
        showNotice("success", `已上传 FNSKU 条码文件（${file.name}），点击下方保存生效`);
      } else {
        updateField("imageUrl", data.url);
        showNotice("success", "已上传商品主图，点击下方保存生效");
      }
    } catch {
      showNotice("error", "上传文件网络异常");
    } finally {
      setUploadingFnsku(false);
      setUploadingImg(false);
    }
  };

  const handleAddMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addDraft.msku.trim()) {
      setMappingError("请填写平台 MSKU");
      return;
    }
    setSavingMapping(true);
    setMappingError(null);
    try {
      const res = await fetch(`/api/products/${product.id}/mappings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          marketplace: addDraft.marketplace,
          storeName: addDraft.storeName.trim() || "默认主店铺",
          msku: addDraft.msku.trim(),
          fnsku: addDraft.fnsku.trim(),
          asin: addDraft.asin.trim(),
          sellingPrice: addDraft.sellingPrice,
          listingStatus: addDraft.listingStatus,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMappingError(data.error || "新增站点映射失败");
        return;
      }
      if (data.product) {
        onUpdated(data.product as SerializedProduct);
      }
      setShowAddMapping(false);
      setAddDraft({
        ...EMPTY_MAPPING_DRAFT,
        marketplace: addDraft.marketplace === "UK" ? "DE" : "UK",
        msku: `${product.localSku}-${addDraft.marketplace === "UK" ? "DE" : "UK"}`,
      });
      showNotice("success", `已成功绑定 ${addDraft.marketplace} 站点映射（${addDraft.msku.trim()}）`);
    } catch {
      setMappingError("网络异常，添加站点映射失败");
    } finally {
      setSavingMapping(false);
    }
  };

  const startEditMapping = (m: SerializedMapping) => {
    setEditingMappingId(m.id);
    setMappingError(null);
    setEditDraft({
      marketplace: m.marketplace,
      storeName: m.storeName,
      msku: m.msku,
      fnsku: m.fnsku,
      asin: m.asin,
      sellingPrice: m.sellingPrice,
      listingStatus: m.listingStatus,
    });
  };

  const handleSaveEditMapping = async (mappingId: string) => {
    if (!editDraft.msku.trim()) {
      setMappingError("平台 MSKU 不能为空");
      return;
    }
    setSavingMapping(true);
    setMappingError(null);
    try {
      const res = await fetch(
        `/api/products/${product.id}/mappings/${mappingId}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            marketplace: editDraft.marketplace,
            storeName: editDraft.storeName.trim() || "默认主店铺",
            msku: editDraft.msku.trim(),
            fnsku: editDraft.fnsku.trim(),
            asin: editDraft.asin.trim(),
            sellingPrice: editDraft.sellingPrice,
            listingStatus: editDraft.listingStatus,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setMappingError(data.error || "更新映射失败");
        return;
      }
      if (data.product) {
        onUpdated(data.product as SerializedProduct);
      }
      setEditingMappingId(null);
      showNotice("success", "平台映射已更新并同步数据库");
    } catch {
      setMappingError("网络异常，更新映射失败");
    } finally {
      setSavingMapping(false);
    }
  };

  const handleDeleteMapping = async (mapping: SerializedMapping) => {
    if (
      !window.confirm(
        `确定解除 ${mapping.marketplace} 站点映射「${mapping.msku}」吗？`
      )
    ) {
      return;
    }
    setDeletingMappingId(mapping.id);
    setMappingError(null);
    try {
      const res = await fetch(
        `/api/products/${product.id}/mappings/${mapping.id}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) {
        setMappingError(data.error || "删除映射失败");
        return;
      }
      if (data.product) {
        onUpdated(data.product as SerializedProduct);
      }
      showNotice("success", `已移除 ${mapping.marketplace} 映射「${mapping.msku}」`);
    } catch {
      setMappingError("网络异常，删除映射失败");
    } finally {
      setDeletingMappingId(null);
    }
  };

  const handleDeleteProduct = async () => {
    if (
      !window.confirm(
        `确定永久删除本地 SKU「${product.localSku}」（${product.nameCn}）及其全部平台映射吗？`
      )
    ) {
      return;
    }
    setDeleting(true);
    try {
      const res = await fetch(`/api/products/${product.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        onDeleted(product.id);
        onClose();
      } else {
        const d = await res.json().catch(() => ({}));
        showNotice("error", d.error || "删除商品失败");
      }
    } finally {
      setDeleting(false);
    }
  };

  const ukMappings = product.mappings.filter((m) => m.marketplace === "UK");
  const deMappings = product.mappings.filter((m) => m.marketplace === "DE");

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Translucent Backdrop */}
      <div
        className="fixed inset-0 bg-black/20 backdrop-blur-[2px] transition-opacity"
        onClick={onClose}
      />

      {/* Slide-over Panel */}
      <div className="relative z-10 flex h-full w-full max-w-4xl flex-col border-l border-gray-200 bg-white shadow-2xl">
        {/* Sticky Top Header */}
        <div className="shrink-0 border-b border-gray-200 bg-white/95 px-6 py-4 backdrop-blur-md">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3.5">
              <ProductThumbnail
                src={form.imageUrl}
                alt={form.nameCn}
                className="h-12 w-12"
              />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    title="本地 SKU 编码创建后不可修改"
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-[#F9FAFB] px-2 py-0.5 font-mono text-xs font-semibold text-[#111827]"
                  >
                    <Lock className="h-3 w-3 text-[#9CA3AF]" />
                    {product.localSku}
                  </span>
                  {product.selectionId && (
                    <Link
                      href={`/research/${product.selectionId}`}
                      className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#4B5563] hover:border-[#111827] hover:text-[#111827] transition"
                    >
                      <Compass className="h-3 w-3" />
                      <span>选品溯源</span>
                      <ExternalLink className="h-2.5 w-2.5" />
                    </Link>
                  )}
                </div>
                <h2 className="mt-1 truncate text-base font-semibold tracking-tight text-[#111827]">
                  {form.nameCn || product.nameCn}
                </h2>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <CustomSelect<ProductStatus>
                ariaLabel="切换商品状态"
                size="sm"
                align="right"
                value={form.status}
                onChange={(next) => void handleQuickStatusChange(next)}
                menuClassName="min-w-[150px]"
                options={(
                  Object.keys(PRODUCT_STATUS_META) as ProductStatus[]
                ).map((s) => ({
                  value: s,
                  label: PRODUCT_STATUS_META[s].label,
                  dotClassName: PRODUCT_STATUS_META[s].dotClass,
                }))}
              />

              {form.status === "PREPARING" && (
                <button
                  type="button"
                  disabled={!readiness.ready || publishing}
                  onClick={() => void handleSaveForm("ACTIVE")}
                  title={
                    readiness.ready
                      ? "包装参数与站点映射均已就绪，点击一键发布为在售"
                      : `发布前需完成：${readiness.missingReasons.join("、")}`
                  }
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                    readiness.ready
                      ? "bg-[#0071E3] text-white hover:bg-[#0077ED] cursor-pointer"
                      : "border border-gray-200 bg-gray-100 text-gray-400 cursor-not-allowed"
                  }`}
                >
                  {publishing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Rocket className="h-3.5 w-3.5" />
                  )}
                  <span>发布为在售</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Publish Readiness Helper when PREPARING */}
          {form.status === "PREPARING" && !readiness.ready && (
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-[11.5px] text-[#6B7280]">
              <span className="font-medium text-[#111827]">发布清单：</span>
              <span>
                完成「{readiness.missingReasons.join(" + ")}」后即可一键将状态发布为「在售」
              </span>
            </div>
          )}

          {/* 5-Tab Segmented Navigation */}
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl border border-gray-200 bg-[#F3F4F6] p-1 sm:grid-cols-5">
            {(
              [
                {
                  key: "basics" as DrawerTab,
                  label: `基础与包材 (${product.packagingBomItems.length})`,
                  icon: Package,
                },
                {
                  key: "profit" as DrawerTab,
                  label: "三档算账与 ACOS",
                  icon: Calculator,
                },
                {
                  key: "compliance" as DrawerTab,
                  label: "英德合规核查",
                  icon: ShieldCheck,
                },
                {
                  key: "mappings" as DrawerTab,
                  label: `平台映射 (${product.mappings.length})`,
                  icon: Link2,
                },
                {
                  key: "selection" as DrawerTab,
                  label: "选品溯源与词库",
                  icon: Compass,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition cursor-pointer ${
                    active
                      ? "bg-white text-[#111827] border border-gray-200/80 shadow-xs"
                      : "text-[#6B7280] hover:text-[#111827] border border-transparent"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {notice && (
            <div
              className={`mt-3 flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium ${
                notice.type === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-red-200 bg-red-50 text-red-700"
              }`}
            >
              <span className="flex items-center gap-1.5">
                {notice.type === "success" ? (
                  <Check className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                )}
                {notice.text}
              </span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
          {/* ==================== TAB 1: BASICS & SELF-PACKAGING ==================== */}
          {activeTab === "basics" && (
            <>
              {/* Section 1: Basic Info & Supply Chain */}
              <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
                <div className="text-xs font-semibold text-[#111827]">
                  基础档案与供应链基准
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                      中文品名 *
                    </label>
                    <input
                      type="text"
                      value={form.nameCn}
                      onChange={(e) => updateField("nameCn", e.target.value)}
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-sm text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                      英文内部品名
                    </label>
                    <input
                      type="text"
                      value={form.nameEn}
                      onChange={(e) => updateField("nameEn", e.target.value)}
                      placeholder="例如：Insulated Sports Bottle 750ml"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {/* Image URL + Local Upload */}
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                    商品主图（支持粘贴 URL 或本地上传）
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={form.imageUrl}
                      onChange={(e) => updateField("imageUrl", e.target.value)}
                      placeholder="https://... 或点击右侧上传本地主图"
                      className="flex-1 rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                    <input
                      ref={imgInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleUploadAsset(f, "image");
                        e.target.value = "";
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingImg}
                      onClick={() => imgInputRef.current?.click()}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] transition cursor-pointer"
                    >
                      {uploadingImg ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ImagePlus className="h-3.5 w-3.5" />
                      )}
                      <span>上传主图</span>
                    </button>
                  </div>
                </div>

                {/* 1688 Sourcing URL */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-medium text-[#374151]">
                      默认 1688 采购链接
                    </label>
                    <a
                      href={
                        form.sourcingUrl.trim() ||
                        build1688SearchUrl(form.nameCn)
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0071E3] hover:underline"
                    >
                      <span>{form.sourcingUrl.trim() ? "打开采购页" : "1688 搜货源"}</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <input
                    type="text"
                    value={form.sourcingUrl}
                    onChange={(e) => updateField("sourcingUrl", e.target.value)}
                    placeholder="粘贴 1688 工厂详情页链接..."
                    className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                  />
                </div>

                {/* Purchase Price, MOQ, Head Freight, QC Labor & Scheduling */}
                <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 tabular-nums">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                      默认采购单价 (¥ RMB)
                    </label>
                    <NumberInput
                      nullable
                      min={0}
                      value={form.defaultPurchasePrice}
                      onChange={(v) => updateField("defaultPurchasePrice", v)}
                      placeholder="例如：22.00"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-sm text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                      起订量 MOQ (件)
                    </label>
                    <NumberInput
                      nullable
                      allowDecimal={false}
                      min={0}
                      value={form.moq}
                      onChange={(v) => updateField("moq", v)}
                      placeholder="例如：200"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-sm text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                      预估海运头程 (¥/件)
                    </label>
                    <NumberInput
                      nullable
                      min={0}
                      value={form.estimatedHeadFreight}
                      onChange={(v) => updateField("estimatedHeadFreight", v)}
                      placeholder="例如：6.50"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-sm text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                      国内质检人工摊销 (¥/件)
                    </label>
                    <NumberInput
                      min={0}
                      value={form.qcLaborCostRmb}
                      onChange={(v) => updateField("qcLaborCostRmb", v)}
                      placeholder="1.50"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-sm text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                      1688 供应商交期 (天)
                    </label>
                    <NumberInput
                      allowDecimal={false}
                      min={1}
                      value={form.supplierLeadTimeDays}
                      onChange={(v) => updateField("supplierLeadTimeDays", Math.max(1, v))}
                      placeholder="7"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-sm text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                      目标旺季首日（海运排期用）
                    </label>
                    <input
                      type="date"
                      value={form.peakSeasonStartDate}
                      onChange={(e) =>
                        updateField("peakSeasonStartDate", e.target.value)
                      }
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-xs text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Section 2: Self-Packaging, Volumetric Weight (/5000) & FBA Margin-to-Threshold Alerts */}
              <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[#111827]">
                    自包装实测、体积重对比与 FBA 尺寸临界点预警
                  </div>
                  <span className="text-[11px] text-[#6B7280]">
                    体积重公式：长 × 宽 × 高 ÷ 5000 (kg)
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 tabular-nums">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                      单品净重 (g)
                    </label>
                    <NumberInput
                      nullable
                      min={0}
                      value={form.netWeightG}
                      onChange={(v) => updateField("netWeightG", v)}
                      placeholder="g"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-2.5 py-2 text-sm text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                      含包装毛重 (g) *
                    </label>
                    <NumberInput
                      nullable
                      min={0}
                      value={form.grossWeightG}
                      onChange={(v) => updateField("grossWeightG", v)}
                      placeholder="g"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-2.5 py-2 text-sm text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                      包装长 (cm) *
                    </label>
                    <NumberInput
                      nullable
                      min={0}
                      value={form.packageLengthCm}
                      onChange={(v) => updateField("packageLengthCm", v)}
                      placeholder="cm"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-2.5 py-2 text-sm text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                      包装宽 (cm) *
                    </label>
                    <NumberInput
                      nullable
                      min={0}
                      value={form.packageWidthCm}
                      onChange={(v) => updateField("packageWidthCm", v)}
                      placeholder="cm"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-2.5 py-2 text-sm text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                      包装高 (cm) *
                    </label>
                    <NumberInput
                      nullable
                      min={0}
                      value={form.packageHeightCm}
                      onChange={(v) => updateField("packageHeightCm", v)}
                      placeholder="cm"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-2.5 py-2 text-sm text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {/* Live Volumetric (/5000) & FBA Margin-to-Threshold Alerts */}
                <FbaThresholdCard fba={liveFba} />

                {/* Quick Landed Cost & Max ACOS Preview Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-xs tabular-nums">
                  <div className="flex flex-wrap items-center gap-3">
                    <span>
                      <span className="text-[#6B7280]">落地成本：</span>
                      <strong className="text-[#111827]">
                        ¥{liveStress.landedCostBreakdownRmb.totalLandedCostRmb.toFixed(2)}
                      </strong>
                    </span>
                    <span className="text-gray-300">|</span>
                    <span>
                      <span className="text-[#6B7280]">UK 最大 ACOS 红线：</span>
                      <strong className="text-red-700">
                        {liveStress.uk.baseSellingPrice > 0
                          ? `${liveStress.uk.maxBreakEvenAcosPct.toFixed(1)}%`
                          : "待设售价"}
                      </strong>
                    </span>
                    <span className="text-gray-300">|</span>
                    <span>
                      <span className="text-[#6B7280]">DE 最大 ACOS 红线：</span>
                      <strong className="text-red-700">
                        {liveStress.de.baseSellingPrice > 0
                          ? `${liveStress.de.maxBreakEvenAcosPct.toFixed(1)}%`
                          : "待设售价"}
                      </strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab("profit")}
                    className="inline-flex items-center gap-1 font-medium text-[#0071E3] hover:underline cursor-pointer"
                  >
                    <span>查看三档压力测试 →</span>
                  </button>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                    自包装规格与贴标说明
                  </label>
                  <textarea
                    rows={2}
                    value={form.packagingNote}
                    onChange={(e) => updateField("packagingNote", e.target.value)}
                    placeholder="例如：飞机盒 27×9×9cm + 磨砂 OPP 袋 + 外盒右上角贴 FNSKU 与 Made in China / 欧代标签"
                    className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-xs leading-relaxed text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                  />
                </div>

                {/* FNSKU Label PDF / Image Attachment */}
                <div className="rounded-xl border border-gray-200 bg-[#F9FAFB] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <FileText className="h-4 w-4 text-[#111827]" />
                      <div>
                        <div className="text-xs font-medium text-[#111827]">
                          FNSKU 条码附件（PDF / 图片）
                        </div>
                        <div className="text-[11px] text-[#6B7280]">
                          上传后本地持久化至 <code>public/uploads</code>，方便打包随时下载打印
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        ref={fnskuInputRef}
                        type="file"
                        accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadAsset(f, "fnsku");
                          e.target.value = "";
                        }}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploadingFnsku}
                        onClick={() => fnskuInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition cursor-pointer"
                      >
                        {uploadingFnsku ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        <span>{form.fnskuFileUrl ? "重新上传" : "上传条码文件"}</span>
                      </button>
                    </div>
                  </div>

                  {form.fnskuFileUrl && (
                    <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs">
                      <a
                        href={form.fnskuFileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-w-0 items-center gap-1.5 font-mono text-[#0071E3] hover:underline truncate"
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{form.fnskuFileUrl}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                      <button
                        type="button"
                        onClick={() => updateField("fnskuFileUrl", "")}
                        className="shrink-0 text-[11px] text-[#6B7280] hover:text-red-600 cursor-pointer"
                      >
                        移除
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Section 3: Packaging BOM Sub-Table (PackagingBomItem) */}
              <PackagingBomSection
                product={product}
                onUpdated={onUpdated}
                onNotice={showNotice}
              />
            </>
          )}

          {/* ==================== TAB 2: 3-SCENARIO PROFIT STRESS MATRIX & ACOS REDLINE ==================== */}
          {activeTab === "profit" && (
            <ProfitStressMatrixSection
              stress={liveStress}
              ukSellingPriceGbp={form.ukSellingPriceGbp}
              deSellingPriceEur={form.deSellingPriceEur}
              qcLaborCostRmb={form.qcLaborCostRmb}
              onChangeUkPrice={(v) => updateField("ukSellingPriceGbp", v)}
              onChangeDePrice={(v) => updateField("deSellingPriceEur", v)}
              onChangeQcLabor={(v) => updateField("qcLaborCostRmb", v)}
            />
          )}

          {/* ==================== TAB 3: UK / DE COMPLIANCE CHECKLIST & CUSTOMS ==================== */}
          {activeTab === "compliance" && (
            <div className="space-y-5">
              {/* Structured ComplianceChecklist (STATUTORY vs AI_SUGGESTED) */}
              <ProductComplianceSection
                product={product}
                onUpdated={onUpdated}
                onNotice={showNotice}
              />

              {/* Quick Tags & Customs Declaration */}
              <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
                <div className="text-xs font-semibold text-[#111827]">
                  列表快捷合规标签与英德报关申报资料
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {COMPLIANCE_FLAG_OPTIONS.map((opt) => {
                    const checked = form.complianceFlags.includes(opt.key);
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => toggleComplianceFlag(opt.key)}
                        className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition cursor-pointer ${
                          checked
                            ? "border-[#111827] bg-[#F9FAFB]"
                            : "border-gray-200 bg-white hover:bg-[#F9FAFB]"
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            checked
                              ? "border-[#111827] bg-[#111827] text-white"
                              : "border-gray-300 bg-white"
                          }`}
                        >
                          {checked && <Check className="h-3 w-3 stroke-[3]" />}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[#111827]">
                            {opt.fullLabel}
                          </div>
                          <div className="text-[11px] text-[#6B7280]">
                            {opt.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 gap-3.5 border-t border-gray-100 pt-4 sm:grid-cols-2 tabular-nums">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#374151]">
                      中文报关品名
                    </label>
                    <input
                      type="text"
                      value={form.customsNameCn}
                      onChange={(e) =>
                        updateField("customsNameCn", e.target.value)
                      }
                      placeholder="例如：不锈钢真空保温水壶"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-xs text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#374151]">
                      英文报关品名
                    </label>
                    <input
                      type="text"
                      value={form.customsNameEn}
                      onChange={(e) =>
                        updateField("customsNameEn", e.target.value)
                      }
                      placeholder="e.g. Stainless Steel Vacuum Flask"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-xs text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#374151]">
                      HS 海关编码
                    </label>
                    <input
                      type="text"
                      value={form.hsCode}
                      onChange={(e) => updateField("hsCode", e.target.value)}
                      placeholder="例如：9617001900"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 font-mono text-xs text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[#374151]">
                      申报价值 (USD $)
                    </label>
                    <NumberInput
                      nullable
                      min={0}
                      value={form.declaredValueUsd}
                      onChange={(v) => updateField("declaredValueUsd", v)}
                      placeholder="例如：4.50"
                      className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-xs text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ==================== TAB 2: UK / DE MARKETPLACE MAPPINGS ==================== */}
          {activeTab === "mappings" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gray-200 bg-[#F9FAFB] p-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#111827]">
                    <span>英德平台 MSKU / FNSKU / ASIN 映射</span>
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 tabular-nums">
                      UK: {ukMappings.length} 条
                    </span>
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 tabular-nums">
                      DE: {deMappings.length} 条
                    </span>
                  </div>
                  <p className="text-[11.5px] text-[#6B7280]">
                    同一店铺、同一站点下的 <code>MSKU</code> 具有联合唯一约束，后续导入亚马逊销量报表时将自动精准匹配至此本地 SKU。
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setMappingError(null);
                    setShowAddMapping((prev) => !prev);
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#111827] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#374151] transition cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>添加站点链接</span>
                </button>
              </div>

              {mappingError && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="leading-relaxed">{mappingError}</span>
                </div>
              )}

              {/* Inline Add Mapping Form */}
              {showAddMapping && (
                <form
                  onSubmit={handleAddMapping}
                  className="rounded-2xl border border-gray-200 bg-[#F9FAFB] p-4 space-y-3.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#111827]">
                      新增 UK / DE 平台映射
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowAddMapping(false)}
                      className="text-xs text-[#6B7280] hover:text-[#111827] cursor-pointer"
                    >
                      收起
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                        目标站点 *
                      </label>
                      <CustomSelect<MappingMarketplace>
                        ariaLabel="选择目标站点"
                        size="sm"
                        fullWidth
                        value={addDraft.marketplace}
                        onChange={(mp) =>
                          setAddDraft((prev) => ({
                            ...prev,
                            marketplace: mp,
                            msku:
                              !prev.msku ||
                              prev.msku === `${product.localSku}-UK` ||
                              prev.msku === `${product.localSku}-DE`
                                ? `${product.localSku}-${mp}`
                                : prev.msku,
                          }))
                        }
                        options={[
                          {
                            value: "UK",
                            label: "英国站 (UK · £)",
                            triggerLabel: "英国站 UK",
                            badge: "UK",
                          },
                          {
                            value: "DE",
                            label: "德国站 (DE · €)",
                            triggerLabel: "德国站 DE",
                            badge: "DE",
                          },
                        ]}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                        店铺名称
                      </label>
                      <input
                        type="text"
                        value={addDraft.storeName}
                        onChange={(e) =>
                          setAddDraft({ ...addDraft, storeName: e.target.value })
                        }
                        placeholder="默认主店铺"
                        className="w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                        链接状态
                      </label>
                      <CustomSelect<ListingStatus>
                        ariaLabel="选择链接状态"
                        size="sm"
                        fullWidth
                        value={addDraft.listingStatus}
                        onChange={(st) =>
                          setAddDraft({ ...addDraft, listingStatus: st })
                        }
                        options={(
                          Object.keys(LISTING_STATUS_META) as ListingStatus[]
                        ).map((s) => ({
                          value: s,
                          label: LISTING_STATUS_META[s].label,
                          dotClassName: LISTING_STATUS_META[s].dotClass,
                        }))}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                        平台 MSKU *
                      </label>
                      <input
                        type="text"
                        required
                        value={addDraft.msku}
                        onChange={(e) =>
                          setAddDraft({ ...addDraft, msku: e.target.value })
                        }
                        placeholder={`${product.localSku}-${addDraft.marketplace}`}
                        className="w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 font-mono text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                        FNSKU
                      </label>
                      <input
                        type="text"
                        value={addDraft.fnsku}
                        onChange={(e) =>
                          setAddDraft({
                            ...addDraft,
                            fnsku: e.target.value.toUpperCase(),
                          })
                        }
                        placeholder="X00XXXXXXX"
                        className="w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 font-mono text-xs uppercase text-[#111827] focus:border-[#111827] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                        ASIN
                      </label>
                      <input
                        type="text"
                        value={addDraft.asin}
                        onChange={(e) =>
                          setAddDraft({
                            ...addDraft,
                            asin: e.target.value.toUpperCase(),
                          })
                        }
                        placeholder="B0XXXXXXXX"
                        className="w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 font-mono text-xs uppercase text-[#111827] focus:border-[#111827] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                        售价 ({addDraft.marketplace === "DE" ? "EUR €" : "GBP £"})
                      </label>
                      <NumberInput
                        nullable
                        min={0}
                        value={addDraft.sellingPrice}
                        onChange={(v) =>
                          setAddDraft({ ...addDraft, sellingPrice: v })
                        }
                        placeholder={
                          addDraft.marketplace === "DE" ? "24.99" : "21.99"
                        }
                        className="w-full rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs tabular-nums text-[#111827] focus:border-[#111827] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAddMapping(false)}
                      className="rounded-xl border border-gray-200 bg-white px-3.5 py-1.5 text-xs font-medium text-[#4B5563] hover:bg-[#F3F4F6] cursor-pointer"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      disabled={savingMapping}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071E3] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#0077ED] transition disabled:opacity-60 cursor-pointer"
                    >
                      {savingMapping && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      <span>保存映射</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Mappings Sub-Table */}
              {product.mappings.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-gray-300 bg-[#F9FAFB] py-12 text-center">
                  <p className="text-sm font-medium text-[#374151]">
                    尚未绑定任何英国站（UK）或德国站（DE）平台链接
                  </p>
                  <p className="mt-1 text-xs text-[#9CA3AF]">
                    点击右上角「+ 添加站点链接」录入 MSKU、FNSKU 与 ASIN，绑定后即可一键发布商品为「在售」。
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-gray-200 bg-[#F9FAFB] text-[11px] font-medium text-[#6B7280]">
                        <th className="py-2.5 pl-4 pr-2">站点 / 店铺</th>
                        <th className="px-2 py-2.5">MSKU</th>
                        <th className="px-2 py-2.5">FNSKU</th>
                        <th className="px-2 py-2.5">ASIN</th>
                        <th className="px-2 py-2.5 text-right">售价</th>
                        <th className="px-2 py-2.5">状态</th>
                        <th className="py-2.5 pl-2 pr-4 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 tabular-nums">
                      {product.mappings.map((m) => {
                        const isEditing = editingMappingId === m.id;
                        const curr = m.marketplace === "DE" ? "€" : "£";
                        const stMeta = LISTING_STATUS_META[m.listingStatus];

                        if (isEditing) {
                          return (
                            <tr key={m.id} className="bg-[#F9FAFB]">
                              <td colSpan={7} className="p-3.5">
                                <div className="space-y-3">
                                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                                    <CustomSelect<MappingMarketplace>
                                      ariaLabel="编辑站点"
                                      size="sm"
                                      fullWidth
                                      value={editDraft.marketplace}
                                      onChange={(mp) =>
                                        setEditDraft({
                                          ...editDraft,
                                          marketplace: mp,
                                        })
                                      }
                                      options={[
                                        { value: "UK", label: "英国站 UK", badge: "UK" },
                                        { value: "DE", label: "德国站 DE", badge: "DE" },
                                      ]}
                                    />
                                    <input
                                      type="text"
                                      value={editDraft.storeName}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          storeName: e.target.value,
                                        })
                                      }
                                      placeholder="店铺名称"
                                      className="rounded-xl border border-gray-200 bg-white px-2.5 py-1.5 text-xs"
                                    />
                                    <CustomSelect<ListingStatus>
                                      ariaLabel="编辑状态"
                                      size="sm"
                                      fullWidth
                                      value={editDraft.listingStatus}
                                      onChange={(st) =>
                                        setEditDraft({
                                          ...editDraft,
                                          listingStatus: st,
                                        })
                                      }
                                      options={(
                                        Object.keys(
                                          LISTING_STATUS_META
                                        ) as ListingStatus[]
                                      ).map((s) => ({
                                        value: s,
                                        label: LISTING_STATUS_META[s].label,
                                        dotClassName:
                                          LISTING_STATUS_META[s].dotClass,
                                      }))}
                                    />
                                  </div>
                                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                                    <input
                                      type="text"
                                      value={editDraft.msku}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          msku: e.target.value,
                                        })
                                      }
                                      placeholder="MSKU"
                                      className="rounded-xl border border-gray-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                                    />
                                    <input
                                      type="text"
                                      value={editDraft.fnsku}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          fnsku: e.target.value.toUpperCase(),
                                        })
                                      }
                                      placeholder="FNSKU"
                                      className="rounded-xl border border-gray-200 bg-white px-2.5 py-1.5 font-mono text-xs uppercase"
                                    />
                                    <input
                                      type="text"
                                      value={editDraft.asin}
                                      onChange={(e) =>
                                        setEditDraft({
                                          ...editDraft,
                                          asin: e.target.value.toUpperCase(),
                                        })
                                      }
                                      placeholder="ASIN"
                                      className="rounded-xl border border-gray-200 bg-white px-2.5 py-1.5 font-mono text-xs uppercase"
                                    />
                                    <NumberInput
                                      nullable
                                      min={0}
                                      value={editDraft.sellingPrice}
                                      onChange={(v) =>
                                        setEditDraft({
                                          ...editDraft,
                                          sellingPrice: v,
                                        })
                                      }
                                      placeholder="售价"
                                      className="rounded-xl border border-gray-200 bg-white px-2.5 py-1.5 text-xs"
                                    />
                                  </div>
                                  <div className="flex justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setEditingMappingId(null)}
                                      className="rounded-lg border border-gray-200 bg-white px-3 py-1 text-xs text-[#6B7280] hover:text-[#111827] cursor-pointer"
                                    >
                                      取消
                                    </button>
                                    <button
                                      type="button"
                                      disabled={savingMapping}
                                      onClick={() =>
                                        void handleSaveEditMapping(m.id)
                                      }
                                      className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-3 py-1 text-xs font-medium text-white hover:bg-[#374151] cursor-pointer"
                                    >
                                      {savingMapping && (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      )}
                                      保存
                                    </button>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          );
                        }

                        return (
                          <tr key={m.id} className="hover:bg-[#F9FAFB]/70">
                            <td className="py-3 pl-4 pr-2 whitespace-nowrap">
                              <div className="flex items-center gap-1.5">
                                <span className="rounded-md border border-gray-200 bg-[#F9FAFB] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#111827]">
                                  {m.marketplace}
                                </span>
                                <span className="text-[#4B5563]">
                                  {m.storeName}
                                </span>
                              </div>
                            </td>
                            <td className="px-2 py-3 font-mono font-medium text-[#111827] whitespace-nowrap">
                              {m.msku}
                            </td>
                            <td className="px-2 py-3 font-mono text-[#6B7280] whitespace-nowrap">
                              {m.fnsku || "-"}
                            </td>
                            <td className="px-2 py-3 font-mono whitespace-nowrap">
                              {m.asin ? (
                                <a
                                  href={buildAmazonDpUrl(m.marketplace, m.asin)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`打开亚马逊 ${m.marketplace} 商品页`}
                                  className="inline-flex items-center gap-1 font-medium text-[#0071E3] hover:underline"
                                >
                                  <span>{m.asin}</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              ) : (
                                <span className="text-[#9CA3AF]">-</span>
                              )}
                            </td>
                            <td className="px-2 py-3 text-right font-medium text-[#111827] whitespace-nowrap">
                              {m.sellingPrice !== null
                                ? `${curr}${m.sellingPrice.toFixed(2)}`
                                : "-"}
                            </td>
                            <td className="px-2 py-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${stMeta.badgeClass}`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${stMeta.dotClass}`}
                                />
                                {stMeta.label}
                              </span>
                            </td>
                            <td className="py-3 pl-2 pr-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => startEditMapping(m)}
                                  title="编辑映射"
                                  className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827] cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingMappingId === m.id}
                                  onClick={() => void handleDeleteMapping(m)}
                                  title="删除映射"
                                  className="rounded-lg p-1.5 text-[#9CA3AF] hover:bg-red-50 hover:text-red-600 cursor-pointer"
                                >
                                  {deletingMappingId === m.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ==================== TAB 3: SELECTION TRACEABILITY & KEYWORDS ==================== */}
          {activeTab === "selection" && (
            <div className="space-y-5">
              {product.selection ? (
                <div className="rounded-2xl border border-gray-200 bg-[#F9FAFB] p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#111827]">
                        <Compass className="h-4 w-4 text-[#0071E3]" />
                        <span>来源选品量化立项摘要</span>
                        {product.selection.quantDecision && (
                          <>
                            <QuantVerdictBadge
                              verdict={product.selection.quantDecision.verdict}
                            />
                            <span className="inline-flex items-center rounded-md border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#374151]">
                              {product.selection.quantDecision.strategyTrack ===
                              "AIR_FAST_TRACK"
                                ? "✈️ 空运快反轨道"
                                : "🚢 海运长线轨道"}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="mt-1 truncate text-xs text-[#4B5563]">
                        {product.selection.name}
                      </p>
                      {product.selection.quantDecision?.strategyBadge && (
                        <p className="mt-0.5 text-[11px] text-[#6B7280]">
                          {product.selection.quantDecision.strategyBadge}
                        </p>
                      )}
                    </div>
                    <Link
                      href={`/research/${product.selection.id}`}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition"
                    >
                      <span>查看原量化立项书</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  </div>

                  {product.selection.quantDecision && (
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 tabular-nums">
                      <div className="rounded-xl border border-[#E5E7EB] bg-white px-3 py-2">
                        <div className="text-[10.5px] text-[#6B7280]">
                          英德独立结论
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                          <span>
                            UK{" "}
                            {
                              QUANT_VERDICT_BADGE_META[
                                product.selection.quantDecision.ukVerdict
                              ].shortLabel
                            }
                          </span>
                          <span className="text-[#D1D5DB]">/</span>
                          <span>
                            DE{" "}
                            {
                              QUANT_VERDICT_BADGE_META[
                                product.selection.quantDecision.deVerdict
                              ].shortLabel
                            }
                          </span>
                        </div>
                      </div>

                      <div className="rounded-xl border border-[#E5E7EB] bg-white px-3 py-2">
                        <div className="text-[10.5px] text-[#6B7280]">
                          蒙特卡洛胜率 P(&gt;0)
                        </div>
                        <div
                          className={`mt-1 text-sm font-bold ${
                            product.selection.quantDecision.profitProbabilityPct >=
                            80
                              ? "text-emerald-700"
                              : product.selection.quantDecision
                                  .profitProbabilityPct < 70
                              ? "text-red-600"
                              : "text-amber-700"
                          }`}
                        >
                          {product.selection.quantDecision.profitProbabilityPct.toFixed(
                            0
                          )}
                          %
                        </div>
                      </div>

                      <div className="rounded-xl border border-[#E5E7EB] bg-white px-3 py-2">
                        <div className="text-[10.5px] text-[#6B7280]">
                          年化 ROIC / 峰值资金
                        </div>
                        <div className="mt-1 text-xs font-semibold text-[#111827]">
                          {product.selection.quantDecision.annualizedRoicPct.toFixed(
                            0
                          )}
                          % · ¥
                          {Math.round(
                            product.selection.quantDecision.peakCashTroughRmb
                          ).toLocaleString()}
                        </div>
                      </div>

                      <div className="rounded-xl border border-[#E5E7EB] bg-white px-3 py-2">
                        <div className="text-[10.5px] text-[#6B7280]">
                          锚点净利率 / 置信度
                        </div>
                        <div className="mt-1 text-xs font-semibold text-[#111827]">
                          {product.selection.quantDecision.marginAtAnchorPct !==
                          null
                            ? `${product.selection.quantDecision.marginAtAnchorPct.toFixed(
                                1
                              )}%`
                            : "--"}{" "}
                          ·{" "}
                          {product.selection.quantDecision.dataConfidencePct}%
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-gray-200 bg-[#F9FAFB] p-4 text-xs text-[#6B7280]">
                  <span>
                    该本地 SKU 为在商品中心独立新建，暂无关联选品调研记录，可直接在此维护英德核心关键词与产品改良备注。
                  </span>
                  <span className="inline-flex shrink-0 items-center rounded-full border border-[#E5E7EB] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#4B5563]">
                    手工建档 · 未经选品评估
                  </span>
                </div>
              )}

              <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                    英国站核心词（en-GB）
                  </label>
                  <input
                    type="text"
                    value={form.keywordsUk}
                    onChange={(e) => updateField("keywordsUk", e.target.value)}
                    placeholder="例如：insulated stainless steel sports water bottle 750ml"
                    className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                    德国站核心词（de-DE 复合词）
                  </label>
                  <input
                    type="text"
                    value={form.keywordsDe}
                    onChange={(e) => updateField("keywordsDe", e.target.value)}
                    placeholder="例如：Edelstahl Trinkflasche Isolierflasche 750ml auslaufsicher"
                    className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                    竞品差评痛点与微创新改良备注
                  </label>
                  <textarea
                    rows={5}
                    value={form.painPointsNote}
                    onChange={(e) =>
                      updateField("painPointsNote", e.target.value)
                    }
                    placeholder="记录从选品调研继承的竞品差评痛点、打样改良要求、质检注意事项及 Listing 文案埋词方向..."
                    className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3.5 py-2.5 text-sm leading-relaxed text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer Actions */}
        <div className="shrink-0 flex items-center justify-between gap-3 border-t border-gray-200 bg-[#F9FAFB] px-6 py-3.5">
          <button
            type="button"
            disabled={deleting}
            onClick={() => void handleDeleteProduct()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-transparent px-3 py-2 text-xs font-medium text-[#6B7280] hover:border-red-200 hover:bg-red-50 hover:text-red-600 transition cursor-pointer disabled:opacity-50"
          >
            {deleting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            <span>删除本地 SKU</span>
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] transition cursor-pointer"
            >
              关闭
            </button>
            {activeTab !== "mappings" && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveForm()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2 text-xs font-medium text-white hover:bg-[#374151] transition disabled:opacity-60 cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>
                  {saving
                    ? "保存中..."
                    : activeTab === "selection"
                    ? "保存词库与备注"
                    : activeTab === "profit"
                    ? "保存定价与人工成本"
                    : activeTab === "compliance"
                    ? "保存报关与合规标签"
                    : "保存商品主档"}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
