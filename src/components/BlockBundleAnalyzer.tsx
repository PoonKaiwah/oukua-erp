"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Gift,
  Loader2,
  PackagePlus,
  Sparkles,
  Wrench,
} from "lucide-react";
import type {
  BundleAnalysisPayload,
  BundleSchemeItem,
  ResearchFormInput,
} from "@/lib/evaluation";

interface Props {
  researchId?: string | null;
  form: ResearchFormInput;
  onChangeField: <K extends keyof ResearchFormInput>(
    field: K,
    value: ResearchFormInput[K]
  ) => void;
  onBundleBomSynced?: (nextPackagingCostRmb: number, msg: string) => void;
}

export function BlockBundleAnalyzer({
  researchId,
  form,
  onChangeField,
  onBundleBomSynced,
}: Props) {
  const [analyzing, setAnalyzing] = useState(false);
  const [syncingSchemeId, setSyncingSchemeId] = useState<string | null>(null);
  const [syncedSchemeIds, setSyncedSchemeIds] = useState<Set<string>>(
    new Set()
  );
  const [notice, setNotice] = useState<{
    type: "success" | "error" | "info";
    text: string;
  } | null>(null);

  const capturedReviewsCount = useMemo(() => {
    let count = 0;
    for (const c of form.competitors || []) {
      count += c.criticalReviews?.length ?? 0;
    }
    const manualLines = (form.vocRawReviewsText || "")
      .split(/\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 8).length;
    return count + manualLines;
  }, [form.competitors, form.vocRawReviewsText]);

  const analysis: BundleAnalysisPayload | null = form.aiBundleAnalysis ?? null;

  const handleAnalyzeBundle = async () => {
    setAnalyzing(true);
    setNotice(null);
    try {
      const res = await fetch("/api/research/bundle-analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          researchId: researchId || undefined,
          productName: form.name,
          ukKeyword: form.ukKeyword,
          deKeyword: form.deKeyword,
          extraReviewsText: form.vocRawReviewsText || "",
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.data) {
        setNotice({
          type: "error",
          text: json.error || "生成差评痛点拆解与防比价 Bundle 方案失败",
        });
        return;
      }
      onChangeField("aiBundleAnalysis", json.data as BundleAnalysisPayload);
      window.dispatchEvent(new Event("erp-ai-usage-updated"));
      setNotice({
        type: "success",
        text:
          json.notice ||
          "已完成 1–3 星差评归类并生成 2 套防比价 Bundle 组合方案。",
      });
    } catch {
      setNotice({
        type: "error",
        text: "请求 /api/research/bundle-analyze 网络异常，请稍后重试。",
      });
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSyncToBom = async (scheme: BundleSchemeItem) => {
    if (!researchId) {
      // Unsaved draft: apply directly to local Block C packagingCostRmb
      const nextCost =
        Math.round(
          ((Number(form.packagingCostRmb) || 0) + scheme.addedCostRmb) * 100
        ) / 100;
      onChangeField("packagingCostRmb", nextCost);
      setSyncedSchemeIds((prev) => new Set(prev).add(scheme.id));
      setNotice({
        type: "info",
        text: `已将「${scheme.schemeTitle}」配件成本 +¥${scheme.addedCostRmb.toFixed(
          2
        )} 叠加至区块 C 包材杂费（¥${nextCost.toFixed(
          2
        )}）；保存并立项后将自动同步至商品中心包材 BOM。`,
      });
      return;
    }

    setSyncingSchemeId(scheme.id);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/research/${encodeURIComponent(researchId)}/sync-bundle-bom`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scheme }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setNotice({
          type: "error",
          text: data.error || "同步 Bundle 配件至商品中心包材 BOM 失败",
        });
        return;
      }
      setSyncedSchemeIds((prev) => new Set(prev).add(scheme.id));
      if (typeof data.nextPackagingCostRmb === "number") {
        onChangeField("packagingCostRmb", data.nextPackagingCostRmb);
        onBundleBomSynced?.(data.nextPackagingCostRmb, data.message);
      }
      setNotice({
        type: "success",
        text: data.message || "已一键同步至商品中心包材 BOM 并重算利润。",
      });
    } catch {
      setNotice({
        type: "error",
        text: "网络异常，同步包材 BOM 失败。",
      });
    } finally {
      setSyncingSchemeId(null);
    }
  };

  return (
    <div className="mt-6 rounded-2xl border border-[#E5E7EB] bg-[#F9FAFB] p-5 space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#111827] text-white mt-0.5">
            <Gift className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs sm:text-sm font-semibold text-[#111827]">
                🛠️ 竞品 1–3 星差评痛点拆解 &amp; 防比价场景套装（Bundle）方案
              </h3>
              <span className="rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#374151] tabular-nums">
                已汇集 {capturedReviewsCount} 条差评线索
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[#6B7280]">
              Chrome 插件采集竞品详情页时自动抓取前 20 条 1–3 星差评入库；调用{" "}
              <code>gemini-4-neon</code> 提炼 1688 改款要点及 2 套「主品 + 低成本高频小配件」防比价手工打包套装。
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={analyzing}
          onClick={() => void handleAnalyzeBundle()}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#111827] px-4 py-2 text-xs font-medium text-white hover:bg-[#374151] transition cursor-pointer disabled:opacity-60"
        >
          {analyzing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span>
            {analyzing
              ? "AI 正在拆解差评与设计防比价套装..."
              : analysis
              ? "✨ 消耗 AI 分析 · 重新生成套装方案"
              : "✨ 消耗 AI 分析 · 拆解差评与防比价套装"}
          </span>
        </button>
      </div>

      {notice && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            notice.type === "success"
              ? "border-emerald-200 bg-emerald-50/85 text-emerald-800"
              : notice.type === "error"
              ? "border-red-200 bg-red-50/85 text-red-700"
              : "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3]"
          }`}
        >
          {notice.type === "success" ? (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          )}
          <span className="leading-relaxed">{notice.text}</span>
        </div>
      )}

      {analysis && (
        <div className="space-y-4">
          {/* 1. Categorized 1-3 Star Pain Points + 1688 Fix Actions */}
          {analysis.painCategories.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
                <Wrench className="h-3.5 w-3.5 text-[#4B5563]" />
                <span>高频 1–3 星差评归因与 1688 改款 / 打包对策</span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {analysis.painCategories.map((item, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-[#E5E7EB] bg-white p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#111827]">
                        {item.category}
                      </span>
                      {item.shareHint && (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          {item.shareHint}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#6B7280] leading-relaxed">
                      差评证据：{item.evidence}
                    </p>
                    <p className="text-[11px] font-medium text-emerald-800 bg-emerald-50/70 rounded-lg px-2.5 py-1.5 leading-relaxed">
                      1688 改款/打包建议：{item.sourcing1688Fix}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 2. Two Anti-Price-War Bundle Schemes with One-Click Sync to Packaging BOM */}
          {analysis.bundleSchemes.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#111827]">
                  🎁 2 套防比价「主品 + 低成本高频搭配小配件」手工打包方案
                </span>
                {analysis.model && (
                  <span className="text-[10.5px] text-[#9CA3AF]">
                    模型：{analysis.model}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                {analysis.bundleSchemes.map((scheme, idx) => {
                  const synced = syncedSchemeIds.has(scheme.id);
                  const syncing = syncingSchemeId === scheme.id;
                  return (
                    <div
                      key={scheme.id || idx}
                      className="rounded-xl border border-[#E5E7EB] bg-white p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="rounded-full bg-[#111827] px-2.5 py-0.5 text-[10.5px] font-semibold text-white">
                            防比价方案 {idx + 1}
                          </span>
                          <div className="flex items-center gap-1.5 text-[11px] tabular-nums">
                            <span className="rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 font-medium text-[#374151]">
                              配件新增 +¥{scheme.addedCostRmb.toFixed(2)}
                            </span>
                            <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                              客单溢价 +£{scheme.estimatedUkPriceUpliftGbp.toFixed(1)} / +€
                              {scheme.estimatedDePriceUpliftEur.toFixed(1)}
                            </span>
                          </div>
                        </div>

                        <h4 className="text-xs sm:text-sm font-semibold text-[#111827]">
                          {scheme.schemeTitle}
                        </h4>
                        <p className="text-[11px] text-[#4B5563]">
                          <strong>直击痛点：</strong>
                          {scheme.targetPainPoint}
                        </p>

                        {/* Accessories mini BOM list */}
                        <div className="rounded-lg border border-[#F3F4F6] bg-[#F9FAFB] p-2.5 space-y-1.5">
                          <div className="text-[10.5px] font-medium text-[#6B7280]">
                            1688 配套小配件清单（国内自包装随箱装入）：
                          </div>
                          {scheme.accessories.map((acc, aIdx) => (
                            <div
                              key={aIdx}
                              className="flex items-center justify-between gap-2 text-[11px] tabular-nums"
                            >
                              <div className="min-w-0">
                                <span className="font-medium text-[#111827]">
                                  • {acc.name}
                                </span>
                                {acc.specNote && (
                                  <span className="ml-1 text-[#6B7280]">
                                    （{acc.specNote}）
                                  </span>
                                )}
                              </div>
                              <span className="shrink-0 font-semibold text-[#374151]">
                                ¥{acc.unitCostRmb.toFixed(2)} × {acc.quantityPerUnit}
                              </span>
                            </div>
                          ))}
                        </div>

                        <p className="text-[11px] text-[#6B7280] leading-relaxed">
                          {scheme.positioningCopy}
                        </p>
                      </div>

                      <div className="border-t border-[#F3F4F6] pt-3 flex justify-end">
                        <button
                          type="button"
                          disabled={syncing || synced}
                          onClick={() => void handleSyncToBom(scheme)}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition cursor-pointer disabled:opacity-65 ${
                            synced
                              ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border border-[#111827] bg-white text-[#111827] hover:bg-[#111827] hover:text-white"
                          }`}
                        >
                          {syncing ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : synced ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : (
                            <PackagePlus className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {synced
                              ? "✓ 已同步至包材 BOM 与区块 C"
                              : "一键同步至商品中心包材 BOM"}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
