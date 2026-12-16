"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowRightLeft,
  Check,
  Copy,
  Loader2,
  MessageSquareWarning,
  Plug,
  Sparkles,
  Trash2,
} from "lucide-react";
import { CustomSelect } from "../CustomSelect";

interface VocReviewRow {
  id: string;
  productId: string | null;
  marketplace: string;
  asin: string;
  rating: number;
  title: string;
  content: string;
  category: string;
  aiSummary: string;
  source: string;
  createdAt: string;
  product: { id: string; localSku: string; nameCn: string } | null;
}

interface VocReportRow {
  id: string;
  productId: string | null;
  marketplace: string;
  reviewCount: number;
  categoryBreakdown: Record<string, number>;
  packagingImprovements: Array<{
    title: string;
    action: string;
    bomSuggestion?: string;
  }>;
  ukBullets: string[];
  deBullets: string[];
  modelUsed: string;
  syncedToProductAt: string | null;
  createdAt: string;
}

interface ProductOption {
  id: string;
  localSku: string;
  nameCn: string;
  packagingNote: string | null;
}

const VOC_CATEGORY_META: Record<
  string,
  { label: string; badgeClass: string }
> = {
  DAMAGE: {
    label: "运输破损",
    badgeClass: "border-red-200 bg-red-50 text-red-700",
  },
  MISSING_PARTS: {
    label: "配件缺失",
    badgeClass: "border-amber-200 bg-amber-50 text-amber-800",
  },
  MANUAL_CONFUSION: {
    label: "说明书看不懂",
    badgeClass: "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3]",
  },
  SIZE_DEVIATION: {
    label: "尺寸偏差",
    badgeClass: "border-orange-200 bg-orange-50 text-orange-800",
  },
  OTHER: {
    label: "其他体验",
    badgeClass: "border-gray-200 bg-gray-100 text-gray-600",
  },
  UNCLASSIFIED: {
    label: "待归类",
    badgeClass: "border-gray-200 bg-white text-gray-500",
  },
};

export function VocTab({
  onToast,
}: {
  onToast: (type: "success" | "error", text: string) => void;
}) {
  const [reviews, setReviews] = useState<VocReviewRow[]>([]);
  const [reports, setReports] = useState<VocReportRow[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedProductId, setSelectedProductId] = useState<string>("");
  const [marketplace, setMarketplace] = useState<"UK" | "DE">("UK");
  const [asin, setAsin] = useState("");
  const [rawText, setRawText] = useState("");
  const [submittingReviews, setSubmittingReviews] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [syncTargetProductId, setSyncTargetProductId] = useState<string>("");
  const [syncingReportId, setSyncingReportId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = selectedProductId
        ? `?productId=${encodeURIComponent(selectedProductId)}`
        : "";
      const res = await fetch(`/api/operations/voc${qs}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setReviews(data.reviews ?? []);
        setReports(data.reports ?? []);
        const prods = (data.products ?? []) as ProductOption[];
        setProducts(prods);
        if (!syncTargetProductId && prods.length > 0) {
          setSyncTargetProductId(prods[0].id);
        }
      }
    } catch {
      onToast("error", "加载 VOC 差评数据失败");
    } finally {
      setLoading(false);
    }
  }, [selectedProductId, syncTargetProductId, onToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleIngestManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawText.trim()) {
      onToast("error", "请粘贴至少一条 1–3 星竞品差评文本");
      return;
    }
    setSubmittingReviews(true);
    try {
      const res = await fetch("/api/extension/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: selectedProductId || undefined,
          marketplace,
          asin: asin.trim(),
          rawText,
          source: "MANUAL",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast("error", data.error || "收录差评失败");
        return;
      }
      setRawText("");
      setAsin("");
      onToast("success", data.message || "差评样本已入库");
      await loadData();
    } catch {
      onToast("error", "网络异常，收录差评失败");
    } finally {
      setSubmittingReviews(false);
    }
  };

  const handleAnalyze = async () => {
    setAnalyzing(true);
    try {
      const res = await fetch("/api/operations/voc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "analyze",
          productId: selectedProductId || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast("error", data.error || "VOC AI 归类分析失败");
        return;
      }
      onToast(
        "success",
        `已完成差评归类并生成自包装改款与英德五点草稿（${data.modelUsed}）`
      );
      await loadData();
    } catch {
      onToast("error", "网络异常，VOC 分析失败");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSyncToProduct = async (reportId: string, fallbackProdId?: string | null) => {
    const targetId = fallbackProdId || syncTargetProductId;
    if (!targetId) {
      onToast("error", "请先在商品与包材中心创建至少 1 个本地 SKU");
      return;
    }
    setSyncingReportId(reportId);
    try {
      const res = await fetch("/api/operations/voc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "sync_to_product",
          reportId,
          productId: targetId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast("error", data.error || "同步至 SKU 包材备注失败");
        return;
      }
      onToast("success", data.message || "已同步至 SKU 包材备注");
      await loadData();
    } catch {
      onToast("error", "网络异常，同步失败");
    } finally {
      setSyncingReportId(null);
    }
  };

  const handleDeleteReview = async (id: string) => {
    const res = await fetch(`/api/operations/voc?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setReviews((prev) => prev.filter((r) => r.id !== id));
    }
  };

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      onToast("error", "复制失败，请手动选中复制");
    }
  };

  const latestReport = reports[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Extension API Endpoint Callout + Manual Paste Card */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-4 lg:col-span-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-[#111827]">
                <MessageSquareWarning className="h-4 w-4" />
                <span>收录竞品 1–3 星差评样本</span>
              </div>
              <p className="mt-1 text-xs text-[#6B7280]">
                支持手动批量粘贴（每行或空行分隔 1 条），同时已预留 Chrome 插件直推接口
              </p>
            </div>
          </div>

          {/* Chrome Extension Webhook Box */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-[11px]">
            <div className="flex min-w-0 items-center gap-2">
              <Plug className="h-3.5 w-3.5 shrink-0 text-[#0071E3]" />
              <span className="truncate font-mono text-[#374151]">
                POST /api/extension/reviews
              </span>
            </div>
            <button
              type="button"
              onClick={() =>
                void copyText(
                  "endpoint",
                  "http://localhost:3000/api/extension/reviews"
                )
              }
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
            >
              {copiedKey === "endpoint" ? (
                <Check className="h-3 w-3 text-emerald-600" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
              <span>{copiedKey === "endpoint" ? "已复制" : "复制接口"}</span>
            </button>
          </div>

          <form onSubmit={handleIngestManual} className="space-y-3">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                  关联本地 SKU（可选）
                </label>
                <CustomSelect
                  ariaLabel="关联本地 SKU"
                  size="sm"
                  fullWidth
                  value={selectedProductId}
                  onChange={setSelectedProductId}
                  options={[
                    { value: "", label: "全部 / 暂不绑定 SKU" },
                    ...products.map((p) => ({
                      value: p.id,
                      label: `${p.localSku} · ${p.nameCn}`,
                      triggerLabel: p.localSku,
                    })),
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                  差评来源站点
                </label>
                <CustomSelect<"UK" | "DE">
                  ariaLabel="差评站点"
                  size="sm"
                  fullWidth
                  value={marketplace}
                  onChange={setMarketplace}
                  options={[
                    { value: "UK", label: "英国站 (amazon.co.uk)", badge: "UK" },
                    { value: "DE", label: "德国站 (amazon.de)", badge: "DE" },
                  ]}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                竞品 ASIN（可选）
              </label>
              <input
                type="text"
                value={asin}
                onChange={(e) => setAsin(e.target.value.toUpperCase())}
                placeholder="例如：B0CXXXXXXX"
                className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-1.5 font-mono text-xs uppercase text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#374151]">
                粘贴 1–3 星差评文本（每行或段落分隔一条）
              </label>
              <textarea
                rows={5}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={
                  "例如：\nArrived dented because the box was flimsy and had no bubble wrap.\nFehlende Schrauben im Paket und keine deutsche Anleitung dabei!\nSize is 2cm shorter than described, does not fit standard UK door."
                }
                className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3 py-2 text-xs leading-relaxed text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="submit"
                disabled={submittingReviews}
                className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition cursor-pointer disabled:opacity-60"
              >
                {submittingReviews && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                <span>收录至差评库</span>
              </button>

              <button
                type="button"
                disabled={analyzing || reviews.length === 0}
                onClick={() => void handleAnalyze()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2 text-xs font-medium text-white hover:bg-[#374151] transition cursor-pointer disabled:opacity-50"
              >
                {analyzing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>
                  {analyzing
                    ? "AI 归类与生成中..."
                    : `AI 归类与改款方案 (${reviews.length}条)`}
                </span>
              </button>
            </div>
          </form>
        </div>

        {/* Latest VOC AI Packaging & Bilingual Listing Output */}
        <div className="rounded-2xl border border-gray-200 bg-white p-5 space-y-5 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[#111827]">
                  自包装改款建议 & 英德双语五点草稿
                </h2>
                <span className="inline-flex items-center gap-1 rounded-md border border-[#BFDBFE] bg-[#F0F7FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#0071E3]">
                  <Sparkles className="h-2.5 w-2.5" />
                  AI 辅助建议 · 人工核定后执行
                </span>
              </div>
              {latestReport && (
                <p className="mt-1 text-[11px] text-[#6B7280]">
                  最近分析 {latestReport.reviewCount} 条差评 · 引擎：{latestReport.modelUsed}
                </p>
              )}
            </div>

            {latestReport && products.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <CustomSelect
                  ariaLabel="选择同步目标 SKU"
                  size="sm"
                  align="right"
                  value={latestReport.productId || syncTargetProductId}
                  onChange={setSyncTargetProductId}
                  options={products.map((p) => ({
                    value: p.id,
                    label: `${p.localSku} · ${p.nameCn}`,
                    triggerLabel: p.localSku,
                  }))}
                />
                <button
                  type="button"
                  disabled={syncingReportId === latestReport.id}
                  onClick={() =>
                    void handleSyncToProduct(
                      latestReport.id,
                      latestReport.productId || syncTargetProductId
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071E3] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0077ED] transition cursor-pointer disabled:opacity-60"
                >
                  {syncingReportId === latestReport.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ArrowRightLeft className="h-3.5 w-3.5" />
                  )}
                  <span>同步至 SKU 包材备注</span>
                </button>
              </div>
            )}
          </div>

          {!latestReport ? (
            <div className="rounded-xl border border-dashed border-gray-200 bg-[#F9FAFB] py-14 text-center text-xs text-[#6B7280]">
              请在左侧粘贴或通过插件推送 1–3 星差评，点击「AI 归类与改款方案」即可自动输出归因分布、国内自包装改款建议与英德双语 Listing 五点草稿。
            </div>
          ) : (
            <div className="space-y-5">
              {/* 5-Category Breakdown */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5 tabular-nums">
                {(
                  [
                    "DAMAGE",
                    "MISSING_PARTS",
                    "MANUAL_CONFUSION",
                    "SIZE_DEVIATION",
                    "OTHER",
                  ] as const
                ).map((cat) => {
                  const count = latestReport.categoryBreakdown[cat] ?? 0;
                  const meta = VOC_CATEGORY_META[cat];
                  return (
                    <div
                      key={cat}
                      className="rounded-xl border border-gray-200 bg-[#F9FAFB] p-3"
                    >
                      <div className="text-[11px] text-[#6B7280]">
                        {meta.label}
                      </div>
                      <div className="mt-1 text-lg font-semibold text-[#111827]">
                        {count}
                        <span className="ml-1 text-[11px] font-normal text-[#9CA3AF]">
                          条
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Packaging Improvements */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#111827]">
                  国内自包装与质检改款建议
                </div>
                <div className="space-y-2">
                  {latestReport.packagingImprovements.map((imp, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-gray-200 bg-[#F9FAFB] p-3.5 space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#111827]">
                          {idx + 1}. {imp.title}
                        </span>
                        {imp.bomSuggestion && (
                          <span className="rounded-full border border-gray-200 bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#4B5563]">
                            BOM 建议：{imp.bomSuggestion}
                          </span>
                        )}
                      </div>
                      <p className="text-xs leading-relaxed text-[#4B5563]">
                        {imp.action}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              {/* UK & DE 5-Bullet Drafts */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#111827]">
                      英国站 Listing 五点草稿 (en-GB)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText("uk", latestReport.ukBullets.join("\n"))
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2 py-1 text-[11px] text-[#4B5563] hover:bg-[#F3F4F6] cursor-pointer"
                    >
                      {copiedKey === "uk" ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedKey === "uk" ? "已复制" : "复制五点"}</span>
                    </button>
                  </div>
                  <ul className="space-y-1.5 text-[11.5px] leading-relaxed text-[#374151]">
                    {latestReport.ukBullets.map((b, i) => (
                      <li key={i} className="flex gap-1.5">
                        <span className="shrink-0 font-mono text-[#9CA3AF]">
                          {i + 1}.
                        </span>
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#111827]">
                      德国站 Listing 五点草稿 (de-DE)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyText("de", latestReport.deBullets.join("\n"))
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2 py-1 text-[11px] text-[#4B5563] hover:bg-[#F3F4F6] cursor-pointer"
                    >
                      {copiedKey === "de" ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedKey === "de" ? "已复制" : "复制五点"}</span>
                    </button>
                  </div>
                  <ul className="space-y-1.5 text-[11.5px] leading-relaxed text-[#374151]">
                    {latestReport.deBullets.map((b, i) => (
                      <li key={i} className="flex gap-1.5">
                        <span className="shrink-0 font-mono text-[#9CA3AF]">
                          {i + 1}.
                        </span>
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Stored Reviews Table */}
      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-3.5">
          <h3 className="text-xs font-semibold text-[#111827]">
            已收录差评样本库（{reviews.length} 条）
          </h3>
        </div>
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs text-[#6B7280]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>加载差评记录...</span>
          </div>
        ) : reviews.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#9CA3AF]">
            暂无差评记录，可手动粘贴或通过 Chrome 插件推送 1–3 星差评。
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {reviews.map((rev) => {
              const catMeta =
                VOC_CATEGORY_META[rev.category] ?? VOC_CATEGORY_META.UNCLASSIFIED;
              return (
                <div
                  key={rev.id}
                  className="flex items-start justify-between gap-4 px-5 py-3.5 text-xs hover:bg-[#F9FAFB]/70"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md border border-gray-200 bg-[#F9FAFB] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#111827]">
                        {rev.marketplace}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${catMeta.badgeClass}`}
                      >
                        {catMeta.label}
                      </span>
                      <span className="text-[11px] font-medium text-amber-600">
                        {"★".repeat(rev.rating)}
                      </span>
                      {rev.asin && (
                        <span className="font-mono text-[10.5px] text-[#6B7280]">
                          {rev.asin}
                        </span>
                      )}
                      {rev.product && (
                        <span className="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[10.5px] text-[#374151]">
                          {rev.product.localSku}
                        </span>
                      )}
                      <span className="text-[10.5px] text-[#9CA3AF]">
                        {rev.source === "EXTENSION" ? "插件推送" : "手动录入"}
                      </span>
                    </div>
                    <p className="leading-relaxed text-[#111827]">
                      {rev.content}
                    </p>
                    {rev.aiSummary && (
                      <p className="text-[11px] text-[#6B7280]">
                        归因摘要：{rev.aiSummary}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteReview(rev.id)}
                    className="shrink-0 rounded-lg p-1.5 text-[#9CA3AF] hover:bg-red-50 hover:text-red-600 cursor-pointer"
                    title="删除该差评"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
