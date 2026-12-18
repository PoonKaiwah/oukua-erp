"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  RefreshCw,
  Scale,
  ExternalLink,
  Calculator,
  Ship,
  ShieldAlert,
  Link2,
  Plane,
} from "lucide-react";
import type {
  DualMarketplaceQuantDecision,
  OnSiteMetrics,
  ProfitMetrics,
  ResearchFormInput,
  SeaFreightSummary,
  SiteProfitResult,
} from "@/lib/evaluation";
import type { SiteProfitStressMatrix } from "@/lib/erp-rules-engine";
import { build1688SearchUrl } from "@/lib/sourcing";
import { getCompetitorPriceDistributionBySite } from "@/lib/offsite-insights-shared";
import { lookupCrossBorderDictionary } from "@/lib/translation-dict";
import { NumberInput } from "./NumberInput";
import { useTranslationContext } from "./TranslationProvider";

interface Props {
  form: ResearchFormInput;
  onsite: OnSiteMetrics;
  profit: ProfitMetrics;
  seaFreight: SeaFreightSummary;
  quantDecision?: DualMarketplaceQuantDecision;
  initialRateSyncNote?: string | null;
  onChange: <K extends keyof ResearchFormInput>(
    key: K,
    value: ResearchFormInput[K]
  ) => void;
}

const UK_GUEST_CALC_URL =
  "https://sellercentral.amazon.co.uk/hz/fba/profitabilitycalculator/index?lang=en_GB";
const DE_GUEST_CALC_URL =
  "https://sellercentral.amazon.de/hz/fba/profitabilitycalculator/index?lang=de_DE";

function SiteProfitCard({
  data,
  stress,
  active,
}: {
  data: SiteProfitResult;
  stress: SiteProfitStressMatrix;
  active: boolean;
}) {
  const curr = data.currency === "GBP" ? "£" : "€";
  const vatPct = Math.round(data.vatRate * 100);
  const lowMargin = data.marginWarning;
  const isDe = data.site === "DE";

  return (
    <div
      className={`rounded-2xl border p-5 transition ${
        !active
          ? "border-[#E5E7EB] bg-[#F9FAFB]/60 opacity-65"
          : lowMargin
          ? "border-red-200 bg-red-50/35"
          : "border-[#E5E7EB] bg-[#F9FAFB]"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-md border border-[#E5E7EB] bg-white px-2 py-0.5 text-xs font-semibold text-[#111827]">
            {isDe ? "德国站 DE" : "英国站 UK"}
          </span>
          <span className="text-xs text-[#6B7280]">
            VAT {vatPct}% · 退货基准 {data.returnRatePct}%
          </span>
        </div>

        {!active ? (
          <span className="text-[11px] text-[#9CA3AF]">非主目标站（参考）</span>
        ) : lowMargin ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] font-medium text-red-700">
            <AlertTriangle className="h-3 w-3" />
            基准净利率 &lt; 15% 预警
          </span>
        ) : (
          <span className="rounded-full border border-emerald-200/80 bg-emerald-50/80 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
            基准利润健康
          </span>
        )}
      </div>

      {/* Headline Metrics + Break-even Price & Max ACOS Redline */}
      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4 tabular-nums">
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-3">
          <div className="text-[10.5px] text-[#6B7280]">基准单件净利</div>
          <div
            className={`mt-1 text-base font-semibold ${
              data.netProfitRmb < 0 || lowMargin
                ? "text-red-600"
                : "text-[#111827]"
            }`}
          >
            ¥{data.netProfitRmb.toFixed(1)}
          </div>
          <div className="mt-0.5 text-[10px] text-[#9CA3AF]">
            营收 ¥{data.grossRevenueRmb.toFixed(1)}
          </div>
        </div>

        <div
          className={`rounded-xl border p-3 ${
            lowMargin
              ? "border-red-200 bg-red-50/70"
              : "border-[#E5E7EB] bg-white"
          }`}
        >
          <div
            className={`text-[10.5px] ${
              lowMargin ? "font-medium text-red-700" : "text-[#6B7280]"
            }`}
          >
            基准销售净利率
          </div>
          <div
            className={`mt-1 text-base font-semibold ${
              lowMargin ? "text-red-600" : "text-emerald-700"
            }`}
          >
            {data.marginPct.toFixed(1)}%
          </div>
          <div className="mt-0.5 text-[10px] text-[#9CA3AF]">
            {curr}
            {data.targetPrice.toFixed(2)} × {data.exchangeRate}
          </div>
        </div>

        <div className="rounded-xl border border-[#E5E7EB] bg-white p-3">
          <div className="text-[10.5px] text-[#6B7280]">保本售价</div>
          <div className="mt-1 text-base font-semibold text-[#111827]">
            {data.breakEvenPrice > 0
              ? `${curr}${data.breakEvenPrice.toFixed(2)}`
              : "--"}
          </div>
          <div className="mt-0.5 text-[10px] text-[#9CA3AF]">
            Break-even
          </div>
        </div>

        <div className="rounded-xl border border-red-200/80 bg-red-50/50 p-3">
          <div className="flex items-center gap-1 text-[10.5px] text-red-700">
            <ShieldAlert className="h-3 w-3 shrink-0" />
            <span>最大 ACOS 红线</span>
          </div>
          <div className="mt-1 text-base font-bold text-red-700">
            {data.targetPrice > 0
              ? `${data.maxBreakEvenAcosPct.toFixed(1)}%`
              : "--"}
          </div>
          <div className="mt-0.5 text-[10px] text-red-700/75">
            广告前毛利率
          </div>
        </div>
      </div>

      {/* 3-Scenario Stress Matrix (Optimistic / Baseline / Conservative) */}
      <div className="mt-4 overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
        <div className="border-b border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 flex items-center justify-between text-[11px]">
          <span className="font-semibold text-[#111827]">
            三档压力测算矩阵（乐观 / 基准 / 保守）
          </span>
          <span className="text-[#6B7280]">
            {isDe ? "德站退货 8% / 10% / 12%" : "英站退货 4% / 5% / 6%"}
          </span>
        </div>
        <table className="w-full border-collapse text-left text-[11.5px] tabular-nums">
          <thead>
            <tr className="border-b border-gray-100 text-[10.5px] text-[#6B7280]">
              <th className="py-1.5 pl-3 pr-1.5">档位</th>
              <th className="px-1.5 py-1.5 text-right">售价</th>
              <th className="px-1.5 py-1.5 text-right">退货/广告</th>
              <th className="px-1.5 py-1.5 text-right">单件净利</th>
              <th className="py-1.5 pl-1.5 pr-3 text-right">净利率</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {stress.scenarios.map((row) => {
              const isBase = row.scenario === "BASELINE";
              const tone =
                row.netMarginPct < 10
                  ? "text-red-600"
                  : row.netMarginPct < 15
                  ? "text-amber-700"
                  : "text-emerald-700";
              return (
                <tr key={row.scenario} className={isBase ? "bg-[#F9FAFB] font-medium" : ""}>
                  <td className="py-2 pl-3 pr-1.5">
                    <span
                      className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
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
                  <td className="px-1.5 py-2 text-right text-[#111827]">
                    {curr}
                    {row.sellingPrice.toFixed(2)}
                  </td>
                  <td className="px-1.5 py-2 text-right text-[#6B7280]">
                    {row.returnRatePct}% / {row.adAcosPct}%
                  </td>
                  <td className={`px-1.5 py-2 text-right font-semibold ${tone}`}>
                    {curr}
                    {row.netProfitSite.toFixed(2)} (¥{row.netProfitRmb.toFixed(1)})
                  </td>
                  <td className={`py-2 pl-1.5 pr-3 text-right font-semibold ${tone}`}>
                    {row.netMarginPct.toFixed(1)}%
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Baseline Cost & Deduction Breakdown */}
      <div className="mt-4 space-y-1.5 border-t border-[#E5E7EB] pt-3.5 text-xs tabular-nums">
        <div className="flex justify-between text-[#6B7280]">
          <span>
            {data.site} VAT ({vatPct}% 含税倒算)
          </span>
          <span className="font-medium text-[#111827]">
            -¥{data.vatRmb.toFixed(2)} ({curr}
            {data.vatLocal.toFixed(2)})
          </span>
        </div>
        <div className="flex justify-between text-[#6B7280]">
          <span>亚马逊平台佣金</span>
          <span className="font-medium text-[#111827]">
            -¥{data.commissionRmb.toFixed(2)}
          </span>
        </div>
        <div className="flex justify-between text-[#6B7280]">
          <span>
            尾程 FBA 配送费 ({curr}
            {data.effectiveFbaFee.toFixed(2)})
          </span>
          <span className="font-medium text-[#111827]">
            -¥{data.fbaFeeRmb.toFixed(2)}
          </span>
        </div>
        <div className="flex justify-between text-[#6B7280]">
          <span>基准退货损耗摊销 ({data.returnRatePct}%)</span>
          <span className="font-medium text-[#111827]">
            -¥{data.returnLossRmb.toFixed(2)}
          </span>
        </div>
        <div className="flex justify-between text-[#6B7280]">
          <span>基准站内广告费</span>
          <span className="font-medium text-[#111827]">
            -¥{data.adCostRmb.toFixed(2)}
          </span>
        </div>
        <div className="flex justify-between border-t border-dashed border-[#E5E7EB] pt-2 text-[#374151]">
          <span className="font-medium">
            落地成本（采购¥{data.purchasePriceRmb} + 包材¥{data.packagingCostRmb} + 质检¥
            {data.qcLaborCostRmb} + 头程¥{data.firstLegShippingRmb}）
          </span>
          <span className="shrink-0 font-semibold text-[#111827]">
            ¥{data.totalUnitCostRmb.toFixed(2)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function BlockProfit({
  form,
  onsite,
  profit,
  seaFreight,
  quantDecision,
  initialRateSyncNote,
  onChange,
}: Props) {
  const { bilingualEnabled } = useTranslationContext();
  const [autoEstimateByDims, setAutoEstimateByDims] = useState(false);
  const [syncingRates, setSyncingRates] = useState(false);
  const [rateNotice, setRateNotice] = useState<string | null>(
    initialRateSyncNote ?? null
  );

  useEffect(() => {
    if (initialRateSyncNote) {
      setRateNotice(initialRateSyncNote);
    }
  }, [initialRateSyncNote]);

  // Auto-fetch permanent free realtime exchange rates (`api.exchangerate.fun`, 6h cached) on page load if at defaults
  useEffect(() => {
    let cancelled = false;
    const isDefaultPair =
      Math.abs((Number(form.ukExchangeRate) || 9.2) - 9.2) < 0.01 &&
      Math.abs((Number(form.deExchangeRate) || 7.8) - 7.8) < 0.01;
    if (!isDefaultPair || initialRateSyncNote) return;

    fetch("/api/exchange-rates", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data || data.source !== "live") return;
        const gbp = Number(data.gbpToCny);
        const eur = Number(data.eurToCny);
        if (Number.isFinite(gbp) && gbp > 0) onChange("ukExchangeRate", gbp);
        if (Number.isFinite(eur) && eur > 0) onChange("deExchangeRate", eur);
        setRateNotice(
          `已自动同步免费实时牌价（${data.provider || "exchangerate.fun"}）`
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ukSuggestedFba = onsite.ukAvgFbaFeeGbp;
  const deSuggestedFba = onsite.deAvgFbaFeeEur;
  const fbaAnalysis = profit.fbaAnalysis;

  const handleSyncLiveRates = async () => {
    setSyncingRates(true);
    try {
      const res = await fetch("/api/exchange-rates?refresh=1", {
        cache: "no-store",
      });
      const data = await res.json();
      const gbp = Number(data?.gbpToCny);
      const eur = Number(data?.eurToCny);
      if (Number.isFinite(gbp) && gbp > 0) {
        onChange("ukExchangeRate", gbp);
      }
      if (Number.isFinite(eur) && eur > 0) {
        onChange("deExchangeRate", eur);
      }
      const timeLabel = String(data?.updatedAt || "").slice(11, 16);
      setRateNotice(
        data?.source === "live"
          ? `已同步最新汇率（${timeLabel || "当日牌价"}）`
          : "外网受限，已应用参考兜底汇率"
      );
    } catch {
      setRateNotice("汇率拉取异常，请手动修改或稍后重试");
    } finally {
      setSyncingRates(false);
    }
  };

  // Auto-update FBA fees whenever dimensions or weight change if toggle is active
  useEffect(() => {
    if (!autoEstimateByDims) return;
    if (form.fbaFeeAutoSync) {
      onChange("fbaFeeAutoSync", false);
    }
    if (form.ukFbaFeeGbp !== fbaAnalysis.ukFeeGbp) {
      onChange("ukFbaFeeGbp", fbaAnalysis.ukFeeGbp);
    }
    if (form.deFbaFeeEur !== fbaAnalysis.deFeeEur) {
      onChange("deFbaFeeEur", fbaAnalysis.deFeeEur);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoEstimateByDims, fbaAnalysis.ukFeeGbp, fbaAnalysis.deFeeEur]);

  const handleApplyDimensionFbaEstimate = () => {
    onChange("fbaFeeAutoSync", false);
    onChange("ukFbaFeeGbp", fbaAnalysis.ukFeeGbp);
    onChange("deFbaFeeEur", fbaAnalysis.deFeeEur);
  };

  const handleManualSyncFba = () => {
    setAutoEstimateByDims(false);
    if (ukSuggestedFba !== null) {
      onChange("ukFbaFeeGbp", ukSuggestedFba);
    }
    if (deSuggestedFba !== null) {
      onChange("deFbaFeeEur", deSuggestedFba);
    }
    onChange("fbaFeeAutoSync", true);
  };

  const ukActive = form.targetSite === "UK" || form.targetSite === "UK_DE";
  const deActive = form.targetSite === "DE" || form.targetSite === "UK_DE";
  const isAirFastTrack = form.strategyTrack === "AIR_FAST_TRACK";
  const primaryQuant = quantDecision
    ? quantDecision.primarySite === "DE"
      ? quantDecision.de
      : quantDecision.uk
    : null;

  const ukMedianRef = useMemo(() => {
    if (
      form.offsiteMaxPriceGbp !== null &&
      Number.isFinite(Number(form.offsiteMaxPriceGbp)) &&
      Number(form.offsiteMaxPriceGbp) >= 3
    ) {
      return Math.round(Number(form.offsiteMaxPriceGbp) * 100) / 100;
    }
    return (
      getCompetitorPriceDistributionBySite(form.competitors, "UK")?.median ??
      null
    );
  }, [form.offsiteMaxPriceGbp, form.competitors]);

  const deMedianRef = useMemo(() => {
    if (
      form.offsiteMaxPriceEur !== null &&
      Number.isFinite(Number(form.offsiteMaxPriceEur)) &&
      Number(form.offsiteMaxPriceEur) >= 3
    ) {
      return Math.round(Number(form.offsiteMaxPriceEur) * 100) / 100;
    }
    return (
      getCompetitorPriceDistributionBySite(form.competitors, "DE")?.median ??
      null
    );
  }, [form.offsiteMaxPriceEur, form.competitors]);

  return (
    <section
      id="section-block-c"
      className="scroll-mt-[176px] xl:scroll-mt-[132px] rounded-2xl border border-[#E5E7EB] bg-white p-6 sm:p-7"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] pb-4">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-[#111827]">
            区块 C · 确定性算账、海运倒推排期与三档利润测算
          </h2>
          <p className="mt-1 text-xs text-[#6B7280]">
            统一对齐商品中心口径：体积重 (÷5000)、FBA 尺寸临界预警、四项落地成本、三档压力测试矩阵、最大 ACOS 红线与海运最晚下单死线
          </p>
        </div>
        <span className="shrink-0 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-0.5 text-[11px] font-medium text-[#6B7280] tabular-nums">
          30 分权重
        </span>
      </div>

      {/* Group 1: Supply Chain, Self-Packaging Dimensions & Volumetric Weight (/5000) */}
      <div
        id="section-c-supply"
        className="scroll-mt-[176px] xl:scroll-mt-[132px] mt-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#6B7280]">
              1. 1688 采购、自包装成本与实测尺寸重量
            </span>
            {form.fbaSizeTier && form.fbaSizeTier.trim() && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#BFDBFE] bg-[#F0F7FF] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#0071E3]">
                <span>官方尺寸分段：</span>
                <span>
                  {(bilingualEnabled &&
                    lookupCrossBorderDictionary(form.fbaSizeTier)) ||
                    form.fbaSizeTier}
                </span>
                {bilingualEnabled &&
                  lookupCrossBorderDictionary(form.fbaSizeTier) &&
                  lookupCrossBorderDictionary(form.fbaSizeTier) !==
                    form.fbaSizeTier && (
                    <span className="font-normal opacity-75">
                      ({form.fbaSizeTier})
                    </span>
                  )}
              </span>
            )}
          </div>
          {form.name.trim() ? (
            <a
              href={
                (form.sourcingUrl || "").trim() || build1688SearchUrl(form.name)
              }
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1 text-[11px] font-medium text-[#374151] hover:border-[#111827] hover:bg-[#111827] hover:text-white transition"
            >
              <span>
                {(form.sourcingUrl || "").trim()
                  ? "打开已绑 1688 货源"
                  : "1688 搜货源"}
              </span>
              <ExternalLink className="h-3 w-3" />
            </a>
          ) : (
            <span className="text-[11px] text-[#9CA3AF]">
              填写产品名称后可一键「1688 搜货源」
            </span>
          )}
        </div>

        {/* 1688 Sourcing URL Input (synced to Product Center on approval) */}
        <div>
          <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[#374151]">
            <Link2 className="h-3.5 w-3.5 text-[#9CA3AF]" />
            <span>1688 工厂采购链接（选填，确认立项时直接同步至商品中心）</span>
          </label>
          <input
            type="text"
            value={form.sourcingUrl || ""}
            onChange={(e) => onChange("sourcingUrl", e.target.value)}
            placeholder="https://detail.1688.com/offer/... （留空则立项时自动填入 1688 搜索直达链接）"
            className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              1688 采购价 (¥)
            </label>
            <NumberInput
              min={0}
              value={form.purchasePriceRmb}
              onChange={(v) => onChange("purchasePriceRmb", v)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label
              className="mb-1.5 block text-xs font-medium text-[#374151]"
              title="飞机盒、气泡袋/OPP袋、FNSKU与欧英代贴纸等预估包材费，立项时自动生成初始包材 BOM"
            >
              预估包材成本 (¥/件)
            </label>
            <NumberInput
              min={0}
              emptyFallback={0}
              value={form.packagingCostRmb}
              onChange={(v) => onChange("packagingCostRmb", v)}
              placeholder="默认 2.5"
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              国内质检人工摊销 (¥/件)
            </label>
            <NumberInput
              min={0}
              emptyFallback={0}
              value={form.qcLaborCostRmb ?? 1.2}
              onChange={(v) => onChange("qcLaborCostRmb", v)}
              placeholder="默认 1.2"
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              头程单价 (¥/kg)
            </label>
            <NumberInput
              min={0}
              value={form.shippingRateRmbPerKg}
              onChange={(v) => onChange("shippingRateRmbPerKg", v)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              自包装长 (cm)
            </label>
            <NumberInput
              min={0}
              value={form.lengthCm}
              onChange={(v) => onChange("lengthCm", v)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              自包装宽 (cm)
            </label>
            <NumberInput
              min={0}
              value={form.widthCm}
              onChange={(v) => onChange("widthCm", v)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              自包装高 (cm)
            </label>
            <NumberInput
              min={0}
              value={form.heightCm}
              onChange={(v) => onChange("heightCm", v)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              含包装实重 (g)
            </label>
            <NumberInput
              allowDecimal={false}
              min={0}
              value={form.weightG}
              onChange={(v) => onChange("weightG", v)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label
              className="mb-1.5 block text-xs font-medium text-[#374151]"
              title="国内单件手工质检、组装、套袋、贴 FNSKU 与欧英代标签耗时（秒），用于核算打包时薪创利"
            >
              单件打包/贴标耗时 (秒)
            </label>
            <NumberInput
              allowDecimal={false}
              min={5}
              emptyFallback={60}
              value={form.packingSecondsPerUnit ?? 60}
              onChange={(v) =>
                onChange("packingSecondsPerUnit", Math.max(5, Math.round(v || 60)))
              }
              placeholder="默认 60"
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {/* Manual Packing Labor Efficiency Readout */}
        {primaryQuant && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs tabular-nums ${
              primaryQuant.packingEfficiency.warning
                ? "border-amber-200 bg-amber-50/75 text-amber-900"
                : "border-[#E5E7EB] bg-[#F9FAFB] text-[#374151]"
            }`}
          >
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-semibold text-[#111827]">
                国内手工打包人效
              </span>
              <span>
                首单 {primaryQuant.packingEfficiency.firstBatchUnits} 件预计总工时{" "}
                <strong className="text-[#111827]">
                  {primaryQuant.packingEfficiency.firstBatchPackingHours}h
                </strong>
              </span>
              <span>
                单小时打包创利{" "}
                <strong
                  className={
                    primaryQuant.packingEfficiency.warning
                      ? "text-amber-800"
                      : "text-emerald-700"
                  }
                >
                  ¥{primaryQuant.packingEfficiency.profitPerPackingHourRmb.toFixed(1)}/h
                </strong>
              </span>
            </div>
            <span className="text-[11px] opacity-85">
              {primaryQuant.packingEfficiency.warning
                ? "⚠️ 低于 ¥80/h 人效警戒线，建议简化组装或外包贴标"
                : "✓ 人效健康（≥ ¥80/h）"}
            </span>
          </div>
        )}

        {/* Air Fast-Track Strategy Panel (shown when strategyTrack === AIR_FAST_TRACK) */}
        {isAirFastTrack && (
          <div className="rounded-2xl border border-[#BFDBFE] bg-[#F0F7FF]/60 p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
                <Plane className="h-4 w-4 text-[#0071E3]" />
                <span>政策/事件空运快反参数（15 天空运 DDP 上架 · 豁免 5 年衰减与小样本锁）</span>
              </div>
              {primaryQuant && (
                <span className="rounded-full border border-[#BFDBFE] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#0071E3] tabular-nums">
                  建议防压货安全首单：{primaryQuant.cashflow.recommendedSafeBatchUnits} 件（150–300 件）
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 tabular-nums">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#374151]">
                  空运 DDP 单价 (RMB/kg)
                </label>
                <NumberInput
                  min={1}
                  emptyFallback={58}
                  value={form.airFreightPricePerKg ?? 58}
                  onChange={(v) => onChange("airFreightPricePerKg", v)}
                  placeholder="默认 58"
                  className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#111827] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#374151]">
                  预计红利窗口 (天)
                </label>
                <NumberInput
                  allowDecimal={false}
                  min={5}
                  emptyFallback={45}
                  value={form.eventWindowDays ?? 45}
                  onChange={(v) =>
                    onChange("eventWindowDays", Math.max(5, Math.round(v || 45)))
                  }
                  placeholder="政策45 / 气象30"
                  className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#111827] focus:outline-none"
                />
              </div>
              <div className="rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 flex flex-col justify-center">
                <div className="text-[11px] text-[#6B7280]">
                  扣除 15 天上架 · 有效黄金售卖期
                </div>
                <div
                  className={`mt-0.5 text-sm font-semibold ${
                    (form.eventWindowDays ?? 45) < 25
                      ? "text-red-600"
                      : "text-emerald-700"
                  }`}
                >
                  {Math.max(0, (form.eventWindowDays ?? 45) - 15)} 天
                  {(form.eventWindowDays ?? 45) < 25
                    ? "（<10天红线拦截）"
                    : "（60天快反达标）"}
                </div>
                {primaryQuant && (
                  <div className="mt-0.5 text-[10.5px] text-[#6B7280]">
                    空运计费重 {primaryQuant.freightBillableWeightG}g · 头程占售价{" "}
                    {primaryQuant.headFreightShareOfPricePct}%
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Volumetric Weight (/5000) & Landed Cost Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-3 text-xs tabular-nums">
          <div className="flex flex-wrap items-center gap-3.5 text-[#6B7280]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#111827]">
              <Scale className="h-3.5 w-3.5 text-[#6B7280]" />
              计费重对比 (÷5000)
            </span>
            <span>实重 {profit.actualWeightKg.toFixed(3)} kg</span>
            <span>体积重 {profit.volumetricWeightKg.toFixed(3)} kg</span>
            <span>
              计费重{" "}
              <strong className="text-[#111827]">
                {profit.billableWeightKg.toFixed(3)} kg
              </strong>
              {profit.isVolumetricApplied && (
                <span className="ml-1.5 rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                  按抛重
                </span>
              )}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[#6B7280]">
              头程{" "}
              <strong className="text-[#111827]">
                ¥{profit.firstLegShippingRmb.toFixed(2)}
              </strong>
            </span>
            <span className="text-gray-300">|</span>
            <span className="text-sm font-semibold text-[#111827]">
              落地成本 ¥
              {profit.stressMatrix.landedCostBreakdownRmb.totalLandedCostRmb.toFixed(
                2
              )}{" "}
              / 件
            </span>
          </div>
        </div>

        {/* FBA Size-Tier Margin-to-Threshold Alerts (SKILL.md §2.2) */}
        {fbaAnalysis.thresholdAlerts.length > 0 && (
          <div className="space-y-2">
            {fbaAnalysis.thresholdAlerts.map((alert, idx) => (
              <div
                key={`${alert.targetTierLabel}-${idx}`}
                className="flex items-start gap-2.5 rounded-xl border border-amber-200/90 bg-amber-50/75 px-4 py-3 text-xs text-amber-900"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <div className="min-w-0 flex-1 leading-relaxed">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-amber-950">
                      FBA 运费档位临界差距提示 · 压缩至「{alert.targetTierLabel}」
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

      {/* Group 2: Seasonal Sea Freight Reverse Gate (SKILL.md §2.1) */}
      <div
        id="section-c-seafreight"
        className="scroll-mt-[176px] xl:scroll-mt-[132px] mt-6 rounded-2xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#111827]">
            <Ship className="h-4 w-4 text-[#111827]" />
            <span>2. 季节性海运倒推排期闸门（最晚 1688 下单死线）</span>
          </div>
          <span className="text-[11px] text-[#6B7280]">
            旺季首日 − 上架缓冲14天 − 海运(UK 38 / DE 42天) − 质检自包6天 − 1688交期
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4 items-end tabular-nums">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              目标旺季首日（立项同步至海运排期）
            </label>
            <input
              type="date"
              value={form.peakSeasonStartDate || ""}
              onChange={(e) => onChange("peakSeasonStartDate", e.target.value)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              1688 预计交期（天）
            </label>
            <NumberInput
              allowDecimal={false}
              min={1}
              emptyFallback={7}
              value={form.supplierLeadTimeDays ?? 7}
              onChange={(v) =>
                onChange("supplierLeadTimeDays", Math.max(1, Math.round(v)))
              }
              className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-sm text-[#111827] focus:border-[#111827] focus:outline-none"
            />
          </div>

          {/* UK Deadline Readout */}
          {(["uk", "de"] as const).map((k) => {
            const g = seaFreight[k];
            const isDe = k === "de";
            const isActiveSite = isDe ? deActive : ukActive;
            const statusClasses =
              g.status === "OVERDUE_SEA_FREIGHT"
                ? "border-red-200 bg-red-50/70 text-red-700"
                : g.status === "URGENT"
                ? "border-amber-200 bg-amber-50/80 text-amber-800"
                : g.status === "ON_TRACK"
                ? "border-emerald-200 bg-emerald-50/70 text-emerald-700"
                : "border-[#E5E7EB] bg-white text-[#6B7280]";
            const dotClass =
              g.status === "OVERDUE_SEA_FREIGHT"
                ? "bg-red-500"
                : g.status === "URGENT"
                ? "bg-amber-500"
                : g.status === "ON_TRACK"
                ? "bg-emerald-500"
                : "bg-gray-300";

            return (
              <div
                key={k}
                className={`rounded-xl border px-3.5 py-2.5 ${statusClasses} ${
                  isActiveSite ? "" : "opacity-60"
                }`}
              >
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="font-semibold">
                    {isDe ? "德国站 DE (海运42天)" : "英国站 UK (海运38天)"}
                  </span>
                  <span className="inline-flex items-center gap-1 font-medium">
                    <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
                    {g.statusLabel}
                  </span>
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-[#111827]">
                  {g.latestOrderDeadline
                    ? `死线 ${g.latestOrderDeadline}`
                    : "选择旺季首日后倒推"}
                </div>
                <div className="mt-0.5 text-[10px] opacity-80">
                  全链路 {g.totalLeadTimeDays} 天
                </div>
              </div>
            );
          })}
        </div>

        {/* Red Gate Banner when OVERDUE_SEA_FREIGHT */}
        {seaFreight.hasOverdue && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50/90 px-4 py-3 text-xs text-red-800">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div>
                <span className="font-semibold text-red-900">
                  海运排期红色预警（OVERDUE_SEA_FREIGHT）：
                </span>
                <span>
                  当前日期已超过最晚 1688 下单死线——
                  <strong>赶不上海运，需按空运重算或放弃</strong>。
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onChange("shippingRateRmbPerKg", 48)}
              className="shrink-0 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-600 hover:text-white transition cursor-pointer"
            >
              一键按空派 ¥48/kg 重算
            </button>
          </div>
        )}
      </div>

      {/* Group 3: Pricing & Fees + Built-in UK/DE FBA Estimator & Guest Calculators */}
      <div
        id="section-c-pricing"
        className="scroll-mt-[176px] xl:scroll-mt-[132px] mt-6"
      >
        <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs font-medium text-[#6B7280]">
            3. 英德站点定价、汇率与平台费用
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSyncLiveRates()}
              disabled={syncingRates}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#111827] hover:bg-[#F3F4F6] transition disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw
                className={`h-3 w-3 ${syncingRates ? "animate-spin" : ""}`}
              />
              <span>{syncingRates ? "同步汇率中..." : "同步实时汇率"}</span>
            </button>

            {rateNotice && (
              <span className="rounded-full border border-emerald-200/80 bg-emerald-50/80 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700 tabular-nums">
                {rateNotice}
              </span>
            )}

            <button
              type="button"
              onClick={handleApplyDimensionFbaEstimate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-3 py-1.5 text-[11px] font-medium text-white hover:bg-[#374151] transition cursor-pointer"
            >
              <Calculator className="h-3 w-3" />
              <span>
                按尺寸重量估算 FBA 费（£{fbaAnalysis.ukFeeGbp.toFixed(2)} / €
                {fbaAnalysis.deFeeEur.toFixed(2)}）
              </span>
            </button>

            <label className="inline-flex items-center gap-1.5 text-xs text-[#374151] cursor-pointer">
              <input
                type="checkbox"
                checked={autoEstimateByDims}
                onChange={(e) => {
                  const next = e.target.checked;
                  setAutoEstimateByDims(next);
                  if (next) {
                    onChange("fbaFeeAutoSync", false);
                  }
                }}
                className="h-3.5 w-3.5 rounded border-[#D1D5DB] accent-[#111827]"
              />
              <span>随尺寸重量联动</span>
            </label>

            {(ukSuggestedFba !== null || deSuggestedFba !== null) && (
              <button
                type="button"
                onClick={handleManualSyncFba}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                同步竞品 FBA 均值
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-1.5">
              <label className="text-xs font-medium text-[#374151]">
                英国预期售价 (£)
              </label>
              {ukMedianRef !== null && (
                <button
                  type="button"
                  onClick={() => onChange("ukTargetPriceGbp", ukMedianRef)}
                  title="一键填入英国站零售中位数参考价"
                  className="text-[10.5px] font-medium text-[#0071E3] hover:underline tabular-nums cursor-pointer"
                >
                  中位数 £{ukMedianRef.toFixed(2)}
                </button>
              )}
            </div>
            <NumberInput
              min={0}
              value={form.ukTargetPriceGbp}
              onChange={(v) => onChange("ukTargetPriceGbp", v)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              英镑汇率 (默认 9.2)
            </label>
            <NumberInput
              min={0}
              emptyFallback={9.2}
              value={form.ukExchangeRate}
              onChange={(v) => onChange("ukExchangeRate", v)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-1.5">
              <label className="text-xs font-medium text-[#374151]">
                德国预期售价 (€)
              </label>
              {deMedianRef !== null && (
                <button
                  type="button"
                  onClick={() => onChange("deTargetPriceEur", deMedianRef)}
                  title="一键填入德国站零售中位数参考价"
                  className="text-[10.5px] font-medium text-[#0071E3] hover:underline tabular-nums cursor-pointer"
                >
                  中位数 €{deMedianRef.toFixed(2)}
                </button>
              )}
            </div>
            <NumberInput
              min={0}
              value={form.deTargetPriceEur}
              onChange={(v) => onChange("deTargetPriceEur", v)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              欧元汇率 (默认 7.8)
            </label>
            <NumberInput
              min={0}
              emptyFallback={7.8}
              value={form.deExchangeRate}
              onChange={(v) => onChange("deExchangeRate", v)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              平台佣金比例 (%)
            </label>
            <NumberInput
              min={0}
              max={50}
              value={form.commissionRate}
              onChange={(v) => onChange("commissionRate", v)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#374151]">
              基准广告占比 ACOS (%)
            </label>
            <NumberInput
              min={0}
              max={60}
              value={form.adRate}
              onChange={(v) => onChange("adRate", v)}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#374151]">
              <span>UK 尾程 FBA (£)</span>
              {autoEstimateByDims ? (
                <span className="text-[10px] text-[#0071E3]">分段估算</span>
              ) : (
                form.fbaFeeAutoSync &&
                ukSuggestedFba !== null && (
                  <span className="text-[10px] text-[#6B7280]">竞品均值</span>
                )
              )}
            </label>
            <NumberInput
              min={0}
              value={
                form.fbaFeeAutoSync && ukSuggestedFba !== null
                  ? ukSuggestedFba
                  : form.ukFbaFeeGbp
              }
              onChange={(v) => {
                setAutoEstimateByDims(false);
                if (form.fbaFeeAutoSync) onChange("fbaFeeAutoSync", false);
                onChange("ukFbaFeeGbp", v);
              }}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#374151]">
              <span>DE 尾程 FBA (€)</span>
              {autoEstimateByDims ? (
                <span className="text-[10px] text-[#0071E3]">分段估算</span>
              ) : (
                form.fbaFeeAutoSync &&
                deSuggestedFba !== null && (
                  <span className="text-[10px] text-[#6B7280]">竞品均值</span>
                )
              )}
            </label>
            <NumberInput
              min={0}
              value={
                form.fbaFeeAutoSync && deSuggestedFba !== null
                  ? deSuggestedFba
                  : form.deFbaFeeEur
              }
              onChange={(v) => {
                setAutoEstimateByDims(false);
                if (form.fbaFeeAutoSync) onChange("fbaFeeAutoSync", false);
                onChange("deFbaFeeEur", v);
              }}
              className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-sm tabular-nums text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {/* Guest FBA Calculator Links + Size Tier */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-[11px] text-[#6B7280]">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              当前包裹判定：
              <strong className="text-[#111827]">
                {fbaAnalysis.tierLabel} ({fbaAnalysis.tierEn})
              </strong>{" "}
              · 按标准件分段估算，实际以官方为准
            </span>
            {(() => {
              const tierMatch = (form.offsiteNotes || "").match(
                /【包装尺寸分段提示】([^\n]+)/
              );
              if (!tierMatch) return null;
              return (
                <span className="rounded-full border border-[#BFDBFE] bg-[#F0F7FF] px-2 py-0.5 text-[10.5px] font-medium text-[#0071E3]">
                  大盘原表尺寸分段：{tierMatch[1]}
                </span>
              );
            })()}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={UK_GUEST_CALC_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#374151] hover:border-[#111827] hover:text-[#111827] transition"
            >
              <span>UK 访客计算器</span>
              <ExternalLink className="h-3 w-3 text-[#9CA3AF]" />
            </a>
            <a
              href={DE_GUEST_CALC_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#374151] hover:border-[#111827] hover:text-[#111827] transition"
            >
              <span>DE 访客计算器</span>
              <ExternalLink className="h-3 w-3 text-[#9CA3AF]" />
            </a>
          </div>
        </div>
      </div>

      {/* UK & DE Live 3-Scenario Stress Matrix & Break-Even / Max ACOS Panels */}
      <div className="mt-6 grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SiteProfitCard
          data={profit.uk}
          stress={profit.stressMatrix.uk}
          active={ukActive}
        />
        <SiteProfitCard
          data={profit.de}
          stress={profit.stressMatrix.de}
          active={deActive}
        />
      </div>

      {/* 150-Unit Air-Freight Test Launch + Sea-Freight Restock Capital Planning Strip */}
      <div className="mt-5 rounded-2xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 space-y-3 tabular-nums">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#111827] text-white shrink-0">
              <Plane className="h-3.5 w-3.5" />
            </span>
            <div>
              <h3 className="text-xs font-semibold text-[#111827]">
                ✈️ 「150 件空派测款 + 海运大货补货」首单资金测算条
              </h3>
              <p className="text-[11px] text-[#6B7280]">
                首批 150 件空派快速验证英德自然转化与退货率，出单稳定后切换海运头程每件可省{" "}
                <strong className="text-emerald-700">
                  ¥{profit.airTestPlan.seaRestockUnitSavingsRmb.toFixed(2)}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <label className="text-[11px] font-medium text-[#4B5563] whitespace-nowrap">
              空派单价 (¥/kg)
            </label>
            <NumberInput
              min={10}
              max={200}
              value={form.airFreightRateRmbPerKg ?? 48}
              onChange={(v) => onChange("airFreightRateRmbPerKg", v)}
              className="w-20 rounded-xl border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-right text-xs font-semibold text-[#111827] focus:border-[#111827] focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-3">
            <div className="text-[10.5px] text-[#6B7280]">150 件首单总资金占用</div>
            <div className="mt-1 text-base font-bold text-[#111827]">
              ¥{profit.airTestPlan.totalCapitalRmb.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[10px] text-[#9CA3AF]">
              单件空派落地 ¥{profit.airTestPlan.unitAirLandedCostRmb.toFixed(2)}
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-3">
            <div className="text-[10.5px] text-[#6B7280]">采购 + 包材/质检</div>
            <div className="mt-1 text-sm font-semibold text-[#111827]">
              ¥
              {(
                profit.airTestPlan.totalPurchaseCapitalRmb +
                profit.airTestPlan.totalPackQcCapitalRmb
              ).toLocaleString()}
            </div>
            <div className="mt-0.5 text-[10px] text-[#9CA3AF]">
              货款 ¥{profit.airTestPlan.totalPurchaseCapitalRmb.toLocaleString()} · 包材 ¥
              {profit.airTestPlan.totalPackQcCapitalRmb.toLocaleString()}
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-3">
            <div className="text-[10.5px] text-[#6B7280]">150 件空派头程运费</div>
            <div className="mt-1 text-sm font-semibold text-[#111827]">
              ¥{profit.airTestPlan.totalAirFreightCapitalRmb.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[10px] text-[#9CA3AF]">
              单件空派 ¥{profit.airTestPlan.unitAirFreightRmb.toFixed(2)}（计费重{" "}
              {profit.billableWeightKg}kg）
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-3">
            <div className="text-[10.5px] text-[#6B7280]">🇬🇧 空派测款保本售价</div>
            <div className="mt-1 text-sm font-semibold text-[#111827]">
              £{profit.airTestPlan.ukBreakEvenPriceGbp.toFixed(2)}
            </div>
            <div
              className={`mt-0.5 text-[10px] font-medium ${
                profit.airTestPlan.ukAirNetProfitRmb >= 0
                  ? "text-emerald-700"
                  : "text-amber-700"
              }`}
            >
              现价单件净利 ¥{profit.airTestPlan.ukAirNetProfitRmb.toFixed(1)}
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-3">
            <div className="text-[10.5px] text-[#6B7280]">🇩🇪 空派测款保本售价</div>
            <div className="mt-1 text-sm font-semibold text-[#111827]">
              €{profit.airTestPlan.deBreakEvenPriceEur.toFixed(2)}
            </div>
            <div
              className={`mt-0.5 text-[10px] font-medium ${
                profit.airTestPlan.deAirNetProfitRmb >= 0
                  ? "text-emerald-700"
                  : "text-amber-700"
              }`}
            >
              现价单件净利 ¥{profit.airTestPlan.deAirNetProfitRmb.toFixed(1)}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
