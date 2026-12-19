"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Lightbulb,
  Sparkles,
  Plus,
  Loader2,
  X,
  CheckCircle2,
  AlertCircle,
  Search,
  BarChart3,
} from "lucide-react";
import type {
  AssociateProductsResponse,
  AssociateSignalInput,
  AssociatedProductConcept,
} from "@/lib/product-associator";
import type { SignalMarkRecord, SignalMarkStatus } from "@/lib/signal-marks";
import { SignalMarkActions } from "./SignalMarkActions";

interface Props {
  activeSignal: AssociateSignalInput | null;
  activeSignalMark?: SignalMarkRecord;
  association: AssociateProductsResponse | null;
  loadingFree: boolean;
  loadingAi: boolean;
  error: string | null;
  gbpToCny: number;
  eurToCny: number;
  onTriggerAiDeep: () => void;
  onToggleMark: (params: {
    signalId: string;
    status: SignalMarkStatus | "NONE";
    signalTitle: string;
    signalKind: "BLUE_OCEAN" | "TREND_72H" | "POLICY_RECALL";
    linkedResearchId?: string;
    linkedProductName?: string;
  }) => Promise<void>;
  open?: boolean;
  onClose?: () => void;
  onCloseMobile?: () => void;
  mobileOpen?: boolean;
}

function parseFirstPrice(band?: string, fallback = 15.99): number {
  if (!band) return fallback;
  const nums = band.match(/\d+(?:\.\d+)?/g);
  if (!nums || nums.length === 0) return fallback;
  if (nums.length >= 2) {
    const mid = (Number.parseFloat(nums[0]) + Number.parseFloat(nums[1])) / 2;
    return Number.isFinite(mid) && mid > 1 ? Math.round(mid * 100) / 100 : fallback;
  }
  const single = Number.parseFloat(nums[0]);
  return Number.isFinite(single) && single > 1 ? single : fallback;
}

function resolvePresetTrackFromSignal(signal: AssociateSignalInput | null): {
  strategyTrack: "SEA_LONG_TERM" | "AIR_FAST_TRACK";
  eventWindowDays: number;
  badgeText: string;
} {
  if (!signal) {
    return {
      strategyTrack: "SEA_LONG_TERM",
      eventWindowDays: 45,
      badgeText: "🚢 预设海运长线",
    };
  }
  if (signal.signalKind === "POLICY_RECALL") {
    return {
      strategyTrack: "AIR_FAST_TRACK",
      eventWindowDays: 45,
      badgeText: "✈️ 自动预设空运快反（政策/召回 45天窗口）",
    };
  }
  const isWeatherSignal =
    signal.channel === "WEATHER_TRIGGER" ||
    signal.signalId.startsWith("weather-") ||
    signal.signalId.startsWith("dwd-");
  if (isWeatherSignal) {
    return {
      strategyTrack: "AIR_FAST_TRACK",
      eventWindowDays: 30,
      badgeText: "✈️ 自动预设空运快反（气象 30天窗口）",
    };
  }
  if (signal.signalKind === "TREND_72H") {
    return {
      strategyTrack: "AIR_FAST_TRACK",
      eventWindowDays: 45,
      badgeText: "✈️ 自动预设空运快反（72h突发飙升 45天窗口）",
    };
  }
  return {
    strategyTrack: "SEA_LONG_TERM",
    eventWindowDays: 45,
    badgeText: "🚢 自动预设海运长线模式",
  };
}

export function ProductAssociationDrawer({
  activeSignal,
  activeSignalMark,
  association,
  loadingFree,
  loadingAi,
  error,
  gbpToCny,
  eurToCny,
  onTriggerAiDeep,
  onToggleMark,
  open,
  onClose,
  onCloseMobile,
  mobileOpen = false,
}: Props) {
  const router = useRouter();
  const [adoptingId, setAdoptingId] = useState<string | null>(null);
  const [adoptError, setAdoptError] = useState<string | null>(null);

  const isOpen = open ?? mobileOpen;
  const handleClose = onClose ?? onCloseMobile;

  useEffect(() => {
    if (!isOpen || !handleClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, handleClose]);

  const handleCreateResearchFromConcept = async (
    concept: AssociatedProductConcept
  ) => {
    if (!activeSignal || adoptingId) return;
    setAdoptingId(concept.id);
    setAdoptError(null);
    try {
      const targetSite =
        activeSignal.site === "DE"
          ? "DE"
          : activeSignal.site === "UK"
          ? "UK"
          : "UK_DE";

      const cv = concept.crossValidation;
      const offsiteNotes = [
        `【关联信号来源】${activeSignal.title}${
          activeSignal.zhTitle && activeSignal.zhTitle !== activeSignal.title
            ? ` (${activeSignal.zhTitle})`
            : ""
        }`,
        activeSignal.hotKeywords?.opportunityType
          ? `【机会类型】${activeSignal.hotKeywords.opportunityType}`
          : "",
        `【需求与差异化逻辑】${concept.demandLogic}`,
        `【国内自包装微创新建议】${concept.microInnovation}`,
        concept.sourcingKeywordCn
          ? `【1688 找货源参考词】${concept.sourcingKeywordCn}`
          : "",
        cv
          ? `【亚马逊站内交叉验证】${cv.verdictLabel} | UK ${cv.ukSuggestCount}词 / DE ${cv.deSuggestCount}词 | 样本 ${cv.sampleCount}条 · 弱竞品漏洞 ${cv.weakCompetitorCount}个 | 均价 ${cv.avgPriceText}`
          : "",
        cv?.comparisonSummary ? `【供需对比诊断】${cv.comparisonSummary}` : "",
        `【合规提醒】${concept.complianceHint}`,
      ]
        .filter(Boolean)
        .join("\n");

      const ukTargetPriceGbp = parseFirstPrice(concept.ukPriceBand, 15.99);
      const deTargetPriceEur = parseFirstPrice(concept.dePriceBand, 17.99);
      const trackPreset = resolvePresetTrackFromSignal(activeSignal);

      const res = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: concept.nameCn,
          targetSite,
          status: "RESEARCHING",
          strategyTrack: trackPreset.strategyTrack,
          eventWindowDays: trackPreset.eventWindowDays,
          airFreightPricePerKg: 58,
          packingSecondsPerUnit: 60,
          dataOrigin:
            concept.sourceEngine === "ai_deep"
              ? "首页 AI 联想与交叉验证"
              : "首页产品联想与供给探测",
          ukKeyword: concept.ukKeyword,
          deKeyword: concept.deKeyword,
          trendStatus: "RISING",
          peakMonths: "全年平稳",
          offsiteSources: [],
          offsiteNotes,
          painPoints: concept.microInnovation,
          ukExchangeRate: gbpToCny || 9.2,
          deExchangeRate: eurToCny || 7.8,
          purchasePriceRmb: 18,
          packagingCostRmb: 2.5,
          lengthCm: 22,
          widthCm: 14,
          heightCm: 5,
          weightG: 300,
          shippingRateRmbPerKg: 18,
          ukTargetPriceGbp,
          deTargetPriceEur,
          commissionRate: 15,
          ukFbaFeeGbp: 2.95,
          deFbaFeeEur: 3.55,
          adRate: 12,
          competitors: cv?.capturedCompetitors || [],
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.item?.id) {
        setAdoptError(json?.error || "转入选品立项失败，请稍后重试。");
        return;
      }
      await onToggleMark({
        signalId: activeSignal.signalId,
        status: "PICKED",
        signalTitle: activeSignal.zhTitle || activeSignal.title,
        signalKind: activeSignal.signalKind,
        linkedResearchId: json.item.id,
        linkedProductName: concept.nameCn,
      });
      router.push(`/research/${json.item.id}`);
    } catch {
      setAdoptError("网络异常，未能创建选品调研课题。");
    } finally {
      setAdoptingId(null);
    }
  };

  const renderPanelContent = () => {
    if (!activeSignal) {
      return (
        <div className="rounded-2xl border border-[#E5E7EB] bg-white p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F0F7FF] text-[#0071E3]">
                <Lightbulb className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-[#111827]">
                  产品联想与站内交叉验证工作台
                </h3>
                <p className="text-[11px] text-[#6B7280]">
                  先 AI 推演实体 SKU 并与英德亚马逊站内数据比对，再一键立项
                </p>
              </div>
            </div>
            {handleClose && (
              <button
                type="button"
                onClick={handleClose}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
                aria-label="收起联想抽屉"
              >
                <span>收起</span>
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-3.5 space-y-2 text-xs text-[#4B5563] leading-relaxed">
            <p className="font-medium text-[#111827]">全链路选品验证流程：</p>
            <p>
              1. 点击左侧任意卡片的「✨ AI 深度联想与站内交叉验证」（或点击热词矩阵中的英德词快速免费联想）。
            </p>
            <p>
              2. 系统自动并发比对 Amazon UK/DE 官方下拉词、本地历史竞品库及本地采集服务（localhost:8001），输出强推荐 / 需微创新 / 伪蓝海判定。
            </p>
            <p>
              3. 点击「一键转入选品立项」，自动将关键词、改款建议与实采竞品样本写入工作台区块 A 与区块 B。
            </p>
          </div>
        </div>
      );
    }

    const isBusy = loadingFree || loadingAi;
    const activeTrackPreset = resolvePresetTrackFromSignal(activeSignal);

    return (
      <div className="rounded-2xl border border-[#E5E7EB] bg-white p-4 sm:p-5 space-y-3.5">
        {/* Header */}
        <div className="flex items-start justify-between gap-2 border-b border-[#E5E7EB] pb-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Lightbulb className="h-4 w-4 shrink-0 text-[#0071E3]" />
              <h3 className="text-sm font-semibold text-[#111827] truncate">
                产品联想与站内交叉验证
              </h3>
              {association?.mode === "ai" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#111827] px-2 py-0.5 text-[10px] font-medium text-white">
                  ✨ {association.aiModel || "Gemini AI"}
                </span>
              )}
            </div>
            <p className="text-xs text-[#4B5563] line-clamp-2 leading-snug">
              基于信号：{activeSignal.zhTitle || activeSignal.title}
            </p>
            <div className="pt-0.5">
              <span
                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10.5px] font-medium ${
                  activeTrackPreset.strategyTrack === "AIR_FAST_TRACK"
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-[#E5E7EB] bg-[#F9FAFB] text-[#4B5563]"
                }`}
              >
                {activeTrackPreset.badgeText}
              </span>
            </div>
            <div className="pt-1">
              <SignalMarkActions
                signalId={activeSignal.signalId}
                signalTitle={activeSignal.zhTitle || activeSignal.title}
                signalKind={activeSignal.signalKind}
                mark={activeSignalMark}
                onToggle={(p) => void onToggleMark(p)}
              />
            </div>
          </div>

          {handleClose && (
            <button
              type="button"
              onClick={handleClose}
              title="收起抽屉（保留当前联想与交叉验证结果）"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
              aria-label="收起联想抽屉"
            >
              <span>收起</span>
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* AI Deep Trigger Bar */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2">
          <span className="text-[11px] text-[#6B7280]">
            {association?.mode === "ai"
              ? association.fromCache
                ? "已命中本地 AI 交叉验证缓存（0 消耗）"
                : "已完成 AI 深度推演与站内交叉验证"
              : "当前为免费规则引擎 + 站内交叉验证"}
          </span>
          <button
            type="button"
            onClick={onTriggerAiDeep}
            disabled={isBusy}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#374151] transition disabled:opacity-60 cursor-pointer"
          >
            {loadingAi ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Sparkles className="h-3 w-3" />
            )}
            <span>{loadingAi ? "AI 推演中..." : "AI 深度分析"}</span>
          </button>
        </div>

        {(error || adoptError) && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{adoptError || error}</span>
          </div>
        )}

        {/* Loading State */}
        {isBusy && (!association || association.products.length === 0) ? (
          <div className="py-10 text-center space-y-2 text-xs text-[#6B7280]">
            <Loader2 className="mx-auto h-5 w-5 animate-spin text-[#0071E3]" />
            <p>
              {loadingAi
                ? "正在调用 AI 推演实体商品并并发交叉验证 Amazon UK/DE 站内供需..."
                : "正在匹配英德机会图谱并执行 Amazon UK/DE 站内交叉验证..."}
            </p>
          </div>
        ) : (
          <div className="space-y-3 xl:max-h-[calc(100vh-340px)] xl:overflow-y-auto pr-0.5">
            {(association?.products || []).map((p) => {
              const cv = p.crossValidation;
              const verdictTone =
                cv?.verdictLevel === "STRONG_GO"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : cv?.verdictLevel === "CAUTION"
                  ? "border-red-200 bg-red-50 text-red-700"
                  : "border-amber-200 bg-amber-50 text-amber-800";

              return (
                <div
                  key={p.id}
                  className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB]/70 p-3.5 space-y-2.5"
                >
                  {/* Product Title + Price Bands */}
                  <div className="space-y-1">
                    <h4 className="text-[13px] font-semibold text-[#111827] leading-snug">
                      {p.nameCn}
                    </h4>
                    {(p.ukPriceBand || p.dePriceBand || p.sourcingKeywordCn) && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] tabular-nums">
                        {p.ukPriceBand && (
                          <span className="rounded-md border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[#374151]">
                            🇬🇧 建议 {p.ukPriceBand}
                          </span>
                        )}
                        {p.dePriceBand && (
                          <span className="rounded-md border border-[#E5E7EB] bg-white px-1.5 py-0.5 text-[#374151]">
                            🇩🇪 建议 {p.dePriceBand}
                          </span>
                        )}
                        {p.sourcingKeywordCn && (
                          <span className="rounded-md border border-amber-200/80 bg-amber-50/70 px-1.5 py-0.5 text-amber-900">
                            🏭 {p.sourcingKeywordCn}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Independent Amazon On-Site Cross-Validation Module */}
                  {cv && (
                    <div className="rounded-xl border border-[#E5E7EB] bg-white p-2.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#111827]">
                          <BarChart3 className="h-3 w-3 text-[#0071E3]" />
                          <span>亚马逊站内交叉验证</span>
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${verdictTone}`}
                        >
                          {cv.verdictLabel}
                        </span>
                      </div>

                      {/* 4-Metric Comparison Grid */}
                      <div className="grid grid-cols-2 gap-1.5 text-[10.5px] tabular-nums">
                        <div className="rounded-lg bg-[#F9FAFB] px-2 py-1.5 border border-[#E5E7EB]/70">
                          <div className="text-[#6B7280]">UK / DE 站内联想</div>
                          <div className="font-semibold text-[#111827]">
                            {cv.ukSuggestCount} 词 / {cv.deSuggestCount} 词
                          </div>
                        </div>
                        <div className="rounded-lg bg-[#F9FAFB] px-2 py-1.5 border border-[#E5E7EB]/70">
                          <div className="text-[#6B7280]">首页弱竞品漏洞</div>
                          <div className="font-semibold text-[#111827]">
                            {cv.sampleCount > 0
                              ? `${cv.weakCompetitorCount} / ${cv.sampleCount} 样本`
                              : "待立项补采"}
                          </div>
                        </div>
                        <div className="rounded-lg bg-[#F9FAFB] px-2 py-1.5 border border-[#E5E7EB]/70">
                          <div className="text-[#6B7280]">站内实测均价</div>
                          <div className="font-semibold text-[#111827] truncate">
                            {cv.avgPriceText}
                          </div>
                        </div>
                        <div className="rounded-lg bg-[#F9FAFB] px-2 py-1.5 border border-[#E5E7EB]/70">
                          <div className="text-[#6B7280]">均星 / 均评</div>
                          <div className="font-semibold text-[#111827]">
                            {cv.avgRating !== null ? `${cv.avgRating}★` : "-"} /{" "}
                            {cv.avgReviews !== null ? `${cv.avgReviews}评` : "-"}
                          </div>
                        </div>
                      </div>

                      <p className="text-[11px] text-[#374151] leading-relaxed">
                        {cv.comparisonSummary}
                      </p>

                      {/* Live Amazon Autocomplete Preview Chips */}
                      {(cv.ukSuggestSamples.length > 0 ||
                        cv.deSuggestSamples.length > 0) && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {cv.ukSuggestSamples.slice(0, 2).map((s, idx) => (
                            <span
                              key={`uk-${idx}`}
                              className="inline-flex items-center gap-0.5 rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-1.5 py-0.5 text-[10px] text-[#4B5563]"
                            >
                              <Search className="h-2.5 w-2.5 text-[#9CA3AF]" />
                              <span>🇬🇧 {s}</span>
                            </span>
                          ))}
                          {cv.deSuggestSamples.slice(0, 2).map((s, idx) => (
                            <span
                              key={`de-${idx}`}
                              className="inline-flex items-center gap-0.5 rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-1.5 py-0.5 text-[10px] text-[#4B5563]"
                            >
                              <Search className="h-2.5 w-2.5 text-[#9CA3AF]" />
                              <span>🇩🇪 {s}</span>
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="text-[10px] text-[#9CA3AF]">
                        校验源：{cv.dataSourceLabel}
                      </div>
                    </div>
                  )}

                  {/* Keywords */}
                  <div className="grid grid-cols-1 gap-1 text-[11px] bg-white rounded-lg border border-[#E5E7EB] p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#6B7280] shrink-0">🇬🇧 UK 核心词</span>
                      <span className="font-mono text-[#111827] truncate">
                        {p.ukKeyword || "-"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#6B7280] shrink-0">🇩🇪 DE 复合词</span>
                      <span className="font-mono text-[#111827] truncate">
                        {p.deKeyword || "-"}
                      </span>
                    </div>
                  </div>

                  {/* Demand + Micro-Innovation + Compliance */}
                  <div className="space-y-1 text-[11.5px] text-[#374151] leading-relaxed">
                    <p>
                      <strong className="text-[#111827]">差异化逻辑：</strong>
                      {p.demandLogic}
                    </p>
                    <p>
                      <strong className="text-[#111827]">自包装改款：</strong>
                      {p.microInnovation}
                    </p>
                    <p className="text-[11px] text-[#6B7280] flex items-start gap-1">
                      <CheckCircle2 className="h-3 w-3 shrink-0 mt-0.5 text-[#9CA3AF]" />
                      <span>{p.complianceHint}</span>
                    </p>
                  </div>

                  {/* One-click transfer to Research Workbench with keywords, analysis & captured competitors */}
                  <div className="pt-1 border-t border-[#E5E7EB]/80 flex items-center justify-between gap-2">
                    <span className="text-[10.5px] text-[#6B7280] tabular-nums">
                      {cv && cv.capturedCompetitors.length > 0
                        ? `将带入 ${cv.capturedCompetitors.length} 条竞品样本`
                        : "将预填区块 A 关键词与分析"}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCreateResearchFromConcept(p)}
                      disabled={adoptingId === p.id}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-3 py-1.5 text-[11.5px] font-medium text-white hover:bg-[#374151] transition disabled:opacity-60 cursor-pointer"
                    >
                      {adoptingId === p.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Plus className="h-3 w-3" />
                      )}
                      <span>一键转入选品立项</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-[1.5px] transition-opacity"
      onClick={(e) => {
        if (e.target === e.currentTarget && handleClose) {
          handleClose();
        }
      }}
    >
      <aside className="h-full w-full max-w-[580px] overflow-y-auto border-l border-[#E5E7EB] bg-[#F9FAFB] p-4 sm:p-5 shadow-2xl">
        {renderPanelContent()}
      </aside>
    </div>
  );
}
