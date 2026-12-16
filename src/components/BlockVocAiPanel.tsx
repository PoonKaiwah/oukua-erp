"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Box,
  Loader2,
  MessageSquareWarning,
  Plug,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type {
  AiPackagingAdviceItem,
  CompliancePrecheckItem,
  EvaluationResult,
  ResearchFormInput,
} from "@/lib/evaluation";

interface ExtReview {
  id: string;
  marketplace: string;
  asin: string;
  rating: number;
  title: string;
  content: string;
  source: string;
}

interface Props {
  researchId: string | null;
  form: ResearchFormInput;
  evaluation: EvaluationResult;
  onChange: <K extends keyof ResearchFormInput>(
    key: K,
    value: ResearchFormInput[K]
  ) => void;
  onAppliedVocResult?: (
    patch: Partial<ResearchFormInput>,
    noticeText: string
  ) => void;
}

export function BlockVocAiPanel({
  researchId,
  form,
  evaluation,
  onChange,
  onAppliedVocResult,
}: Props) {
  const [extReviews, setExtReviews] = useState<ExtReview[]>([]);
  const [loadingExt, setLoadingExt] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [modelNotice, setModelNotice] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const loadExtReviews = useCallback(async () => {
    if (!researchId) return;
    setLoadingExt(true);
    try {
      const res = await fetch(
        `/api/extension/reviews?researchId=${encodeURIComponent(researchId)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        setExtReviews(Array.isArray(data.items) ? data.items : []);
      }
    } catch {
      // Silent ignore
    } finally {
      setLoadingExt(false);
    }
  }, [researchId]);

  useEffect(() => {
    void loadExtReviews();
  }, [loadExtReviews]);

  const handleRunVocEvaluation = async () => {
    setAnalyzing(true);
    setErrorText(null);
    try {
      const res = await fetch("/api/research/voc-evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          researchId: researchId || undefined,
          name: form.name,
          targetSite: form.targetSite,
          ukKeyword: form.ukKeyword,
          deKeyword: form.deKeyword,
          attrHasBattery: Boolean(form.attrHasBattery),
          attrFoodOrChild: Boolean(form.attrFoodOrChild),
          attrHasBrandOrDesign: Boolean(form.attrHasBrandOrDesign),
          rawReviewsText: form.vocRawReviewsText || "",
          competitorCount: evaluation.onsite.sampleCount,
          avgRating: evaluation.onsite.avgRating,
          top3MonopolyPct: evaluation.onsite.top3MonopolyPct,
          ukMarginPct: evaluation.profit.uk.marginPct,
          deMarginPct: evaluation.profit.de.marginPct,
        }),
      });
      const data = await res.json();
      window.dispatchEvent(new Event("erp-ai-usage-updated"));
      if (!res.ok) {
        setErrorText(data.error || "生成 VOC 评估失败，请稍后重试");
        return;
      }

      const patch: Partial<ResearchFormInput> = {
        vocRawReviewsText: form.vocRawReviewsText || "",
        aiMarketSummary: String(data.marketEvaluation || ""),
        aiPackagingAdvice: (data.packagingInnovations ??
          []) as AiPackagingAdviceItem[],
        aiCompliancePrecheck: (data.compliancePrecheck ??
          []) as CompliancePrecheckItem[],
        painPoints: String(data.painPointsText || form.painPoints || ""),
      };

      if (onAppliedVocResult) {
        onAppliedVocResult(
          patch,
          `VOC 与自包装/合规初筛已更新（${data.modelUsed || "已保存"}）`
        );
      } else {
        onChange("aiMarketSummary", patch.aiMarketSummary);
        onChange("aiPackagingAdvice", patch.aiPackagingAdvice);
        onChange("aiCompliancePrecheck", patch.aiCompliancePrecheck);
        if (patch.painPoints !== undefined) {
          onChange("painPoints", patch.painPoints);
        }
      }

      setModelNotice(
        `已分析 ${data.totalReviewsAnalyzed ?? 0} 条差评样本 · 引擎：${
          data.modelUsed || "AI"
        }`
      );
    } catch {
      setErrorText("网络异常，无法连接 VOC 评估服务");
    } finally {
      setAnalyzing(false);
    }
  };

  const packagingList = form.aiPackagingAdvice ?? [];
  const complianceList = form.aiCompliancePrecheck ?? [];
  const statutoryItems = complianceList.filter(
    (c) => c.requirementType === "STATUTORY"
  );
  const aiAdviceComplianceItems = complianceList.filter(
    (c) => c.requirementType === "AI_SUGGESTED"
  );

  return (
    <div className="mt-5 rounded-2xl border border-[#E5E7EB] bg-white p-5 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E7EB] pb-4">
        <div className="flex items-start gap-2.5">
          <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#111827] text-white">
            <MessageSquareWarning className="h-3.5 w-3.5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-semibold text-[#111827]">
                竞品差评 VOC 痛点输入 · AI 自包装微创新与英德合规初筛
              </h3>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 text-[10.5px] font-medium text-[#4B5563]">
                <Plug className="h-3 w-3 text-[#0071E3]" />
                兼容 /api/extension/reviews（已收插件差评 {extReviews.length} 条）
              </span>
            </div>
            <p className="mt-1 text-[11px] text-[#6B7280]">
              粘贴竞品 1–3 星差评或接收 Chrome 插件推送，AI 将同时输出市场研判、国内自包装微创新方案与严格区分法定红线/AI建议的英德合规初筛，立项时自动同步至商品中心
            </p>
          </div>
        </div>

        {researchId && (
          <button
            type="button"
            disabled={loadingExt}
            onClick={() => void loadExtReviews()}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1.5 text-[11px] font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
          >
            <RefreshCw
              className={`h-3 w-3 ${loadingExt ? "animate-spin" : ""}`}
            />
            <span>刷新插件差评</span>
          </button>
        )}
      </div>

      {/* Extension-pushed reviews preview strip */}
      {extReviews.length > 0 && (
        <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3 space-y-1.5">
          <div className="text-[11px] font-medium text-[#374151]">
            已通过 Chrome 插件（/api/extension/reviews）接收的竞品差评预览（最新{" "}
            {Math.min(3, extReviews.length)} / {extReviews.length} 条）：
          </div>
          <div className="space-y-1">
            {extReviews.slice(0, 3).map((r) => (
              <div
                key={r.id}
                className="flex items-start gap-2 text-[11.5px] text-[#4B5563]"
              >
                <span className="shrink-0 rounded border border-gray-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#111827]">
                  {r.marketplace} {r.rating}★
                </span>
                <span className="line-clamp-1">{r.content}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Manual Negative Reviews Input Area */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-medium text-[#374151]">
            手动粘贴竞品 1–3 星差评文本（每行或段落分隔一条，自动合并插件差评一起分析）
          </label>
          <button
            type="button"
            disabled={analyzing}
            onClick={() => void handleRunVocEvaluation()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#374151] transition cursor-pointer disabled:opacity-60"
          >
            {analyzing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>
              {analyzing
                ? "AI 正在生成市场/自包装/合规评估..."
                : "✨ AI 生成自包装改款与英德合规初筛"}
            </span>
          </button>
        </div>

        <textarea
          rows={4}
          value={form.vocRawReviewsText || ""}
          onChange={(e) => onChange("vocRawReviewsText", e.target.value)}
          placeholder={
            "可直接粘贴亚马逊 UK / DE 竞品的 1–3 星差评原文，例如：\nArrived dented in a thin poly bag, lid cracked during shipping.\nKeine deutsche Anleitung dabei und eine Dichtung fehlt.\n2cm shorter than listed dimensions, does not fit UK standard frame."
          }
          className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-xs leading-relaxed text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
        />

        {modelNotice && (
          <div className="text-[11px] font-medium text-emerald-700">
            ✓ {modelNotice}
          </div>
        )}
        {errorText && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {errorText}
          </div>
        )}
      </div>

      {/* Structured AI Outputs: Market Summary + Self-Packaging Innovations + Statutory vs AI Compliance */}
      {(form.aiMarketSummary ||
        packagingList.length > 0 ||
        complianceList.length > 0) && (
        <div className="space-y-4 border-t border-[#E5E7EB] pt-4">
          {form.aiMarketSummary && (
            <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
              <div className="text-xs font-semibold text-[#111827]">
                市场与差评综合研判
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#374151]">
                {form.aiMarketSummary}
              </p>
            </div>
          )}

          {/* Domestic Self-Packaging Micro-Innovations */}
          {packagingList.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
                  <Box className="h-3.5 w-3.5" />
                  <span>国内自包装微创新建议（立项自动写入 SKU 包材备注）</span>
                </div>
                <span className="inline-flex items-center gap-1 rounded-md border border-[#BFDBFE] bg-[#F0F7FF] px-2 py-0.5 text-[10px] font-semibold text-[#0071E3]">
                  <Sparkles className="h-2.5 w-2.5" />
                  AI 辅助建议 · AI_SUGGESTED
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {packagingList.map((item, idx) => (
                  <div
                    key={`${item.title}-${idx}`}
                    className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5 space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-[#111827]">
                        {idx + 1}. {item.title}
                      </span>
                      {typeof item.estimatedCostRmb === "number" && (
                        <span className="shrink-0 rounded-full border border-gray-200 bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#374151] tabular-nums">
                          约 +¥{item.estimatedCostRmb.toFixed(2)}/件
                        </span>
                      )}
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-[#4B5563]">
                      {item.action}
                    </p>
                    {item.bomSuggestion && (
                      <div className="text-[11px] font-medium text-[#6B7280]">
                        推荐包材 BOM：{item.bomSuggestion}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* UK & DE Compliance Pre-screen: STRICT separation of STATUTORY vs AI_SUGGESTED */}
          {complianceList.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>英德合规初筛清单（立项自动同步至商品合规核查表）</span>
                </div>
                <span className="text-[11px] text-[#6B7280] tabular-nums">
                  法定硬性 {statutoryItems.length} 项 · AI 辅助建议{" "}
                  {aiAdviceComplianceItems.length} 项
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {/* Statutory Hard Requirements */}
                <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-md border border-[#111827] bg-[#111827] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      法定硬性 · STATUTORY
                    </span>
                    <span className="text-[11px] font-medium text-[#374151]">
                      确定性法规红线（不可省略）
                    </span>
                  </div>
                  <ul className="space-y-2">
                    {statutoryItems.map((c, idx) => (
                      <li
                        key={`${c.itemCode}-${idx}`}
                        className="rounded-lg border border-gray-200 bg-white p-2.5 text-xs"
                      >
                        <div className="flex items-center gap-1.5 font-medium text-[#111827]">
                          <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#374151]">
                            {c.marketplace}
                          </span>
                          <span>{c.title}</span>
                        </div>
                        {c.reason && (
                          <p className="mt-1 text-[11px] leading-relaxed text-[#6B7280]">
                            {c.reason}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>

                {/* AI Suggested Operational Precautions */}
                <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#BFDBFE] bg-[#F0F7FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#0071E3]">
                      <Sparkles className="h-2.5 w-2.5" />
                      AI 辅助建议 · AI_SUGGESTED
                    </span>
                    <span className="text-[11px] font-medium text-[#374151]">
                      品类实操与避坑建议（供人工参考）
                    </span>
                  </div>
                  <ul className="space-y-2">
                    {aiAdviceComplianceItems.map((c, idx) => (
                      <li
                        key={`${c.itemCode}-${idx}`}
                        className="rounded-lg border border-gray-200 bg-white p-2.5 text-xs"
                      >
                        <div className="flex items-center gap-1.5 font-medium text-[#111827]">
                          <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#374151]">
                            {c.marketplace}
                          </span>
                          <span>{c.title}</span>
                        </div>
                        {c.reason && (
                          <p className="mt-1 text-[11px] leading-relaxed text-[#6B7280]">
                            {c.reason}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
