"use client";

import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Plus,
  Trash2,
  Zap,
} from "lucide-react";
import { resolveLaunchDateAndDays } from "@/lib/listing-date-utils";
import { resolveAmazonSizeTierLabel } from "@/lib/fba-size-tier";
import { lookupCrossBorderDictionary } from "@/lib/translation-dict";
import { classifyMarketItemCycle } from "@/lib/market-analyzer";
import {
  useBilingualTranslations,
  useTranslationContext,
} from "./TranslationProvider";

export type UnifiedSortField =
  | "price"
  | "monthlySales"
  | "rating"
  | "reviewsCount"
  | "daysSinceLaunch"
  | "sellersCount";

export type UnifiedSortDir = "asc" | "desc";

export type UnifiedCycleKind =
  | "EVERGREEN"
  | "FORWARD_SEASONAL"
  | "OVERDUE_SEASONAL"
  | "REGULAR";

export interface UnifiedProductRow {
  rowKey: string;
  site: "UK" | "DE";
  currency: "GBP" | "EUR";
  asin: string;
  brand: string;
  title: string;
  imageUrl: string;
  subCategory: string;
  bsrRank?: number | null;
  sellerOrigin?: string;
  isAmazonRetail?: boolean;
  listingBadges?: string[];

  cycleType?: string;
  cycleBadge?: string;
  matchedSeasonKeyword?: string;
  isComplianceVacuum?: boolean;
  complianceVacuumReason?: string;

  price: number;
  fbaFee: number;
  monthlySales: number;
  salesGrowthRatePct?: number | null;
  monthlyNewReviews?: number;
  rating: number;
  reviewsCount: number;

  listingDate?: string;
  daysSinceLaunch?: number | null;

  weightG: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  sizeTier?: string;
  sellersCount: number;
}

interface UnifiedProductTableProps {
  mode: "market" | "competitors";
  rows: UnifiedProductRow[];
  sortField: UnifiedSortField;
  sortDir: UnifiedSortDir;
  onToggleSort: (field: UnifiedSortField) => void;
  emptyTitle?: string;
  emptyDescription?: string;

  // Market mode actions
  adoptingKey?: string | null;
  adoptedKeys?: Set<string>;
  existingAsinsOrNames?: Set<string>;
  sameSubCountMap?: Map<string, number>;
  onAdoptRow?: (row: UnifiedProductRow) => void;

  // Competitor mode actions
  enrichingKey?: string | null;
  onEnrichRow?: (row: UnifiedProductRow) => void;
  onDeleteRow?: (row: UnifiedProductRow) => void;
}

function resolveCycleDisplay(row: UnifiedProductRow): {
  kind: UnifiedCycleKind;
  label: string;
  tooltip: string;
} {
  let type = (row.cycleType || "").trim();
  let matchedKw = (row.matchedSeasonKeyword || "").trim();

  if (!type) {
    const inferred = classifyMarketItemCycle(row.title, "", row.subCategory || "");
    if (inferred.matchedSeasonKeyword) {
      type = inferred.cycleType;
      matchedKw = inferred.matchedSeasonKeyword;
    } else if (row.subCategory || row.title) {
      return {
        kind: "REGULAR",
        label: "常规在售",
        tooltip: "未命中特定季节/节日词根，常规在售品类",
      };
    }
  }

  if (type === "OVERDUE_SEASONAL") {
    return {
      kind: "OVERDUE_SEASONAL",
      label: "过季/临期预警",
      tooltip: matchedKw
        ? `命中季节特征词「${matchedKw}」，已临近或错过海运备货期`
        : "过季/临期季节品（慎发海运）",
    };
  }
  if (type === "FORWARD_SEASONAL") {
    return {
      kind: "FORWARD_SEASONAL",
      label: "前瞻季节（海运黄金期）",
      tooltip: matchedKw
        ? `命中前瞻季节特征词「${matchedKw}」，适合当下采购走海运备货`
        : "前瞻季节品（当前海运黄金期）",
    };
  }
  if (type === "EVERGREEN") {
    return {
      kind: "EVERGREEN",
      label: "全年常青",
      tooltip: "全年常青刚需（随时可发海运）",
    };
  }

  return {
    kind: "REGULAR",
    label: "常规在售",
    tooltip: "常规在售品类",
  };
}

function CyclePill({ row }: { row: UnifiedProductRow }) {
  const { kind, label, tooltip } = resolveCycleDisplay(row);

  const cls =
    kind === "OVERDUE_SEASONAL"
      ? "border-red-200/90 bg-red-50/85 text-red-700"
      : kind === "FORWARD_SEASONAL"
      ? "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3]"
      : kind === "EVERGREEN"
      ? "border-emerald-200/90 bg-emerald-50/80 text-emerald-700"
      : "border-[#E5E7EB] bg-[#F9FAFB] text-[#4B5563]";

  const dot =
    kind === "OVERDUE_SEASONAL"
      ? "bg-red-500"
      : kind === "FORWARD_SEASONAL"
      ? "bg-[#0071E3]"
      : kind === "EVERGREEN"
      ? "bg-emerald-500"
      : "bg-[#9CA3AF]";

  return (
    <div className="flex flex-col items-start gap-1">
      <span
        title={tooltip}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10.5px] font-medium whitespace-nowrap ${cls}`}
      >
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
        <span>{label}</span>
      </span>
      {row.isComplianceVacuum && (
        <span
          title={
            row.complianceVacuumReason ||
            "高需求 + 头部大量 ≤120天新品或低评 + 低品牌垄断，疑似 GPSR/PPWR/EPR 合规洗牌腾出的蓝海真空"
          }
          className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 whitespace-nowrap"
        >
          🛡️ 合规洗牌真空
        </span>
      )}
    </div>
  );
}

export function UnifiedProductTable({
  mode,
  rows,
  sortField,
  sortDir,
  onToggleSort,
  emptyTitle = "暂无商品样本数据",
  emptyDescription = "请先上传大盘文件或通过 Chrome 插件采集亚马逊英德站竞品。",
  adoptingKey,
  adoptedKeys,
  existingAsinsOrNames,
  sameSubCountMap,
  onAdoptRow,
  enrichingKey,
  onEnrichRow,
  onDeleteRow,
}: UnifiedProductTableProps) {
  const { bilingualEnabled, getTranslation } = useTranslationContext();
  const [hoverPreview, setHoverPreview] = useState<{
    src: string;
    title: string;
    top: number;
    left: number;
  } | null>(null);

  // Batch-request translations for ALL visible rows (titles, subcategories, size tiers)
  const visibleTexts = useMemo(() => {
    const list: string[] = [];
    for (const r of rows) {
      if (r.title) list.push(r.title);
      if (r.subCategory) list.push(r.subCategory);
      if (r.sizeTier) list.push(r.sizeTier);
    }
    return list;
  }, [rows]);

  const dominantLang = useMemo<"en" | "de" | "auto">(() => {
    if (rows.length === 0) return "auto";
    const allDe = rows.every((r) => r.site === "DE");
    if (allDe) return "de";
    const allUk = rows.every((r) => r.site === "UK");
    if (allUk) return "en";
    return "auto";
  }, [rows]);

  useBilingualTranslations(visibleTexts, dominantLang);

  const renderSortIcon = (field: UnifiedSortField) => {
    if (sortField !== field) {
      return (
        <ArrowUpDown className="h-3 w-3 text-[#D1D5DB] group-hover:text-[#6B7280]" />
      );
    }
    return sortDir === "asc" ? (
      <ArrowUp className="h-3 w-3 text-[#111827]" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[#111827]" />
    );
  };

  const handleThumbEnter = (
    e: React.MouseEvent<HTMLDivElement>,
    src: string,
    title: string
  ) => {
    if (!src) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const previewSize = 228;
    const left =
      rect.right + 12 + previewSize < window.innerWidth
        ? rect.right + 12
        : Math.max(12, rect.left - previewSize - 12);
    const top = Math.min(
      Math.max(72, rect.top - 40),
      window.innerHeight - previewSize - 24
    );
    setHoverPreview({ src, title, top, left });
  };

  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[#D1D5DB] bg-[#F9FAFB] py-12 px-4 text-center">
        <p className="text-sm font-medium text-[#374151]">{emptyTitle}</p>
        <p className="mt-1.5 text-xs text-[#6B7280]">{emptyDescription}</p>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white">
      <div
        className="overflow-x-auto"
        onScroll={() => setHoverPreview(null)}
      >
        <table className="w-full border-collapse text-left text-xs tabular-nums">
          <thead>
            <tr className="border-b border-[#E5E7EB] bg-[#F9FAFB] text-[11px] font-medium text-[#6B7280]">
              {/* Col 1 */}
              <th className="py-3 pl-4 pr-2.5 whitespace-nowrap">
                站点 / ASIN &amp; 品牌
              </th>
              {/* Col 2 */}
              <th className="px-2.5 py-3 min-w-[290px] whitespace-nowrap">
                商品信息 &amp; 所属小类目
              </th>
              {/* Col 3 */}
              <th className="px-2.5 py-3 whitespace-nowrap">
                周期属性 / 状态
              </th>
              {/* Col 4 */}
              <th className="px-2.5 py-3 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => onToggleSort("price")}
                  className="group inline-flex items-center justify-end gap-1 hover:text-[#111827] transition cursor-pointer"
                >
                  <span>售价 / FBA</span>
                  {renderSortIcon("price")}
                </button>
              </th>
              {/* Col 5 */}
              <th className="px-2.5 py-3 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => onToggleSort("monthlySales")}
                  className="group inline-flex items-center justify-end gap-1 hover:text-[#111827] transition cursor-pointer"
                >
                  <span>月销量 / 动能</span>
                  {renderSortIcon("monthlySales")}
                </button>
              </th>
              {/* Col 6 */}
              <th className="px-2.5 py-3 text-right whitespace-nowrap">
                <div className="inline-flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => onToggleSort("rating")}
                    className="group inline-flex items-center gap-0.5 hover:text-[#111827] transition cursor-pointer"
                    title="按星级评分排序"
                  >
                    <span>评分</span>
                    {renderSortIcon("rating")}
                  </button>
                  <span className="text-[#D1D5DB]">/</span>
                  <button
                    type="button"
                    onClick={() => onToggleSort("reviewsCount")}
                    className="group inline-flex items-center gap-0.5 hover:text-[#111827] transition cursor-pointer"
                    title="按总评论数排序"
                  >
                    <span>评论</span>
                    {renderSortIcon("reviewsCount")}
                  </button>
                </div>
              </th>
              {/* Col 7 */}
              <th className="px-2.5 py-3 whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => onToggleSort("daysSinceLaunch")}
                  className="group inline-flex items-center gap-1 hover:text-[#111827] transition cursor-pointer"
                  title="按上架天数排序"
                >
                  <span>上架日期 / 天数</span>
                  {renderSortIcon("daysSinceLaunch")}
                </button>
              </th>
              {/* Col 8 */}
              <th className="px-2.5 py-3 whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => onToggleSort("sellersCount")}
                  className="group inline-flex items-center gap-1 hover:text-[#111827] transition cursor-pointer"
                  title="按跟卖卖家数排序"
                >
                  <span>实测尺寸 / 跟卖</span>
                  {renderSortIcon("sellersCount")}
                </button>
              </th>
              {/* Col 9 */}
              <th className="py-3 pl-2.5 pr-4 text-right whitespace-nowrap">
                操作
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F3F4F6]">
            {rows.map((row) => {
              const currSymbol = row.site === "DE" ? "€" : "£";
              const amazonUrl = `https://www.${
                row.site === "DE" ? "amazon.de" : "amazon.co.uk"
              }/dp/${row.asin}`;
              const sellersNum = Math.max(1, Number(row.sellersCount) || 1);

              // Reconcile listingDate <-> daysSinceLaunch strictly on live Date
              const dateInfo = resolveLaunchDateAndDays({
                listingDate: row.listingDate,
                daysSinceLaunch: row.daysSinceLaunch,
              });
              const isNewListing =
                dateInfo.daysSinceLaunch !== null &&
                dateInfo.daysSinceLaunch <= 180;

              // Bilingual title, subcategory & size tier
              const zhTitle = bilingualEnabled ? getTranslation(row.title) : null;
              const showTitleTranslated = Boolean(zhTitle && zhTitle !== row.title);

              const subRaw = (row.subCategory || "").trim();
              const zhSub =
                bilingualEnabled && subRaw
                  ? getTranslation(subRaw) || lookupCrossBorderDictionary(subRaw)
                  : null;
              const showSubTranslated = Boolean(zhSub && zhSub !== subRaw);

              const hasDims =
                row.weightG > 0 ||
                (row.lengthCm > 0 && row.widthCm > 0 && row.heightCm > 0);

              const tierRaw = resolveAmazonSizeTierLabel({
                site: row.site,
                sizeTier: row.sizeTier,
                lengthCm: row.lengthCm,
                widthCm: row.widthCm,
                heightCm: row.heightCm,
                weightG: row.weightG,
              });
              const zhTier =
                bilingualEnabled && tierRaw
                  ? getTranslation(tierRaw) || lookupCrossBorderDictionary(tierRaw)
                  : null;
              const displayTier = zhTier || tierRaw;

              const isAdopted =
                Boolean(adoptedKeys?.has(row.rowKey)) ||
                Boolean(existingAsinsOrNames?.has(row.asin));
              const isAdopting = adoptingKey === row.rowKey;
              const isEnriching = enrichingKey === row.rowKey;
              const sameSubCount = sameSubCountMap?.get(subRaw) ?? 0;

              return (
                <tr
                  key={row.rowKey}
                  className="hover:bg-[#F9FAFB]/85 transition-colors align-middle"
                >
                  {/* Col 1: 站点 / ASIN & 品牌 */}
                  <td className="py-3 pl-4 pr-2.5 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                          row.site === "DE"
                            ? "border-amber-200/90 bg-amber-50/80 text-amber-900"
                            : "border-sky-200/90 bg-sky-50/80 text-sky-900"
                        }`}
                      >
                        <span aria-hidden="true">
                          {row.site === "DE" ? "🇩🇪" : "🇬🇧"}
                        </span>
                        <span>{row.site}</span>
                      </span>
                      <a
                        href={amazonUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 font-mono text-[11.5px] font-semibold text-[#111827] hover:text-[#0071E3] hover:underline"
                      >
                        <span>{row.asin}</span>
                        <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                      </a>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1 max-w-[165px]">
                      <span
                        className="truncate text-[11px] font-medium text-[#4B5563] max-w-[110px]"
                        title={row.brand}
                      >
                        {row.brand || "未知品牌"}
                      </span>
                      {row.sellerOrigin && (
                        <span
                          className={`rounded px-1 py-0.5 text-[9.5px] font-semibold ${
                            row.sellerOrigin.toUpperCase() === "CN"
                              ? "border border-amber-200 bg-amber-50 text-amber-800"
                              : "bg-[#F3F4F6] text-[#6B7280]"
                          }`}
                        >
                          {row.sellerOrigin}
                        </span>
                      )}
                      {row.isAmazonRetail && (
                        <span className="rounded bg-[#111827] px-1 py-0.5 text-[9.5px] font-medium text-white">
                          AMZ自营
                        </span>
                      )}
                    </div>
                    {row.listingBadges && row.listingBadges.length > 0 && (
                      <div className="mt-1 flex flex-wrap items-center gap-1 max-w-[175px]">
                        {row.listingBadges.slice(0, 3).map((b) => (
                          <span
                            key={b}
                            className="rounded border border-[#E5E7EB] bg-[#F9FAFB] px-1 py-0.2 text-[9.5px] font-medium text-[#374151]"
                          >
                            {(bilingualEnabled &&
                              lookupCrossBorderDictionary(b)) ||
                              b}
                          </span>
                        ))}
                      </div>
                    )}
                  </td>

                  {/* Col 2: 商品信息 & 所属小类目 (48x48 hover-zoom + Bilingual Primary) */}
                  <td className="px-2.5 py-3 max-w-[360px]">
                    <div className="flex items-start gap-2.5">
                      <div
                        onMouseEnter={(e) =>
                          handleThumbEnter(e, row.imageUrl, zhTitle || row.title)
                        }
                        onMouseLeave={() => setHoverPreview(null)}
                        className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-[#E5E7EB] bg-white flex items-center justify-center cursor-zoom-in"
                      >
                        {row.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={row.imageUrl}
                            alt={row.asin}
                            className="h-full w-full object-contain p-0.5"
                          />
                        ) : (
                          <ImageIcon className="h-4 w-4 text-[#D1D5DB]" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div
                          className="line-clamp-2 text-[12px] font-semibold leading-snug text-[#111827]"
                          title={showTitleTranslated ? `${zhTitle}\n${row.title}` : row.title}
                        >
                          {showTitleTranslated ? zhTitle : row.title}
                        </div>
                        {showTitleTranslated && (
                          <div
                            className="mt-0.5 truncate text-[10.5px] text-[#9CA3AF]"
                            title={row.title}
                          >
                            {row.title}
                          </div>
                        )}
                        {subRaw && (
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            <span
                              title={subRaw}
                              className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 text-[10px] text-[#374151]"
                            >
                              <span className="shrink-0 text-[#9CA3AF]">小类：</span>
                              <span className="truncate font-medium">
                                {showSubTranslated ? zhSub : subRaw}
                              </span>
                              {showSubTranslated && (
                                <span className="hidden truncate text-[#9CA3AF] sm:inline max-w-[120px]">
                                  ({subRaw})
                                </span>
                              )}
                            </span>
                            {row.bsrRank && row.bsrRank > 0 && (
                              <span className="rounded-full bg-[#F3F4F6] px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-[#4B5563]">
                                #{row.bsrRank.toLocaleString()}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>

                  {/* Col 3: 周期属性 / 竞争状态 */}
                  <td className="px-2.5 py-3 whitespace-nowrap">
                    <CyclePill row={row} />
                  </td>

                  {/* Col 4: 售价 / FBA 费 */}
                  <td className="px-2.5 py-3 text-right whitespace-nowrap">
                    <div className="text-[12.5px] font-semibold text-[#111827]">
                      {row.price > 0
                        ? `${currSymbol}${row.price.toFixed(2)}`
                        : "-"}
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-[#6B7280]">
                      {row.fbaFee > 0 ? (
                        <span>
                          FBA {currSymbol}
                          {row.fbaFee.toFixed(2)}
                        </span>
                      ) : (
                        <span className="text-[#9CA3AF]">待抓取</span>
                      )}
                    </div>
                  </td>

                  {/* Col 5: 月销量 / 增长动能 */}
                  <td className="px-2.5 py-3 text-right whitespace-nowrap">
                    <div className="text-[12.5px] font-semibold text-[#111827]">
                      {row.monthlySales.toLocaleString()}
                    </div>
                    <div className="mt-0.5 text-[10.5px]">
                      {row.salesGrowthRatePct !== null &&
                      row.salesGrowthRatePct !== undefined ? (
                        <span
                          className={`font-medium ${
                            row.salesGrowthRatePct >= 0
                              ? "text-emerald-700"
                              : "text-red-600"
                          }`}
                        >
                          环比 {row.salesGrowthRatePct >= 0 ? "+" : ""}
                          {row.salesGrowthRatePct.toFixed(1)}%
                        </span>
                      ) : row.monthlyNewReviews && row.monthlyNewReviews > 0 ? (
                        <span className="font-medium text-emerald-700">
                          月增评 +{row.monthlyNewReviews}
                        </span>
                      ) : (
                        <span className="text-[#9CA3AF]">-</span>
                      )}
                    </div>
                  </td>

                  {/* Col 6: 评分 / 评论数 */}
                  <td className="px-2.5 py-3 text-right whitespace-nowrap">
                    <div
                      className={`text-[12px] font-semibold ${
                        row.rating > 0 && row.rating < 4.1
                          ? "text-amber-700"
                          : "text-[#111827]"
                      }`}
                    >
                      {row.rating > 0 ? `${row.rating.toFixed(1)}★` : "-"}
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-[#6B7280]">
                      {row.reviewsCount.toLocaleString()} 评
                    </div>
                  </td>

                  {/* Col 7: 上架日期 & 上架天数（强制双行完整展示） */}
                  <td className="px-2.5 py-3 whitespace-nowrap">
                    <div className="text-[11.5px] font-medium text-[#111827]">
                      {dateInfo.listingDate || "-"}
                    </div>
                    <div className="mt-0.5">
                      {dateInfo.daysSinceLaunch !== null ? (
                        isNewListing ? (
                          <span className="inline-flex items-center rounded-md border border-emerald-200/80 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            已上架 {dateInfo.daysSinceLaunch} 天
                          </span>
                        ) : (
                          <span className="text-[10.5px] text-[#9CA3AF]">
                            已上架 {dateInfo.daysSinceLaunch} 天
                          </span>
                        )
                      ) : (
                        <span className="text-[10.5px] text-[#9CA3AF]">-</span>
                      )}
                    </div>
                  </td>

                  {/* Col 8: 实测尺寸 / 跟卖卖家 */}
                  <td className="px-2.5 py-3 whitespace-nowrap">
                    <div className="text-[11px] text-[#374151]">
                      {hasDims ? (
                        <span>
                          {row.weightG > 0 ? `${row.weightG}g` : "-"} ·{" "}
                          {row.lengthCm > 0
                            ? `${row.lengthCm}×${row.widthCm}×${row.heightCm}cm`
                            : "-"}
                        </span>
                      ) : (
                        <span className="text-[#9CA3AF]">详情页可补采</span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      {displayTier && (
                        <span
                          title={tierRaw}
                          className="rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-1.5 py-0.5 text-[10px] font-medium text-[#374151]"
                        >
                          {displayTier}
                        </span>
                      )}
                      {sellersNum > 1 ? (
                        <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                          {sellersNum}卖家
                        </span>
                      ) : (
                        <span className="rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-1.5 py-0.5 text-[10px] font-medium text-[#6B7280]">
                          1家独卖
                        </span>
                      )}
                    </div>
                  </td>

                  {/* Col 9: 操作列 */}
                  <td className="py-3 pl-2.5 pr-4 text-right whitespace-nowrap">
                    {mode === "market" ? (
                      <button
                        type="button"
                        disabled={isAdopting || isAdopted}
                        onClick={() => onAdoptRow?.(row)}
                        title={
                          isAdopted
                            ? "该商品已在调研池中"
                            : `回填区块 A 价格中位数与周期、区块 B 同小类目 ${sameSubCount} 款竞品、区块 C 实测 FBA 与尺寸`
                        }
                        className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-medium transition ${
                          isAdopted
                            ? "border border-emerald-200 bg-emerald-50 text-emerald-700 cursor-default"
                            : "bg-[#111827] text-white hover:bg-[#374151] cursor-pointer disabled:opacity-60"
                        }`}
                      >
                        {isAdopting ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : isAdopted ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Plus className="h-3 w-3" />
                        )}
                        <span>{isAdopted ? "已在调研池" : "纳入调研"}</span>
                      </button>
                    ) : (
                      <div className="inline-flex items-center justify-end gap-1">
                        {onEnrichRow && (!hasDims || !dateInfo.listingDate) && (
                          <button
                            type="button"
                            onClick={() => onEnrichRow(row)}
                            disabled={isEnriching}
                            title="调用本地免费开源 Amazon 服务（8001）按需补采重量、尺寸与上架日期（0 成本）"
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2 py-1 text-[10.5px] font-medium text-[#374151] hover:border-[#111827] hover:text-[#111827] transition cursor-pointer disabled:opacity-60"
                          >
                            {isEnriching ? (
                              <Loader2 className="h-3 w-3 animate-spin text-[#0071E3]" />
                            ) : (
                              <Zap className="h-3 w-3" />
                            )}
                            <span>{isEnriching ? "补采中" : "补采"}</span>
                          </button>
                        )}
                        {onDeleteRow && (
                          <button
                            type="button"
                            onClick={() => onDeleteRow(row)}
                            title="移除该竞品"
                            className="rounded-lg p-1.5 text-[#9CA3AF] hover:bg-red-50 hover:text-red-600 transition cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Fixed Hover Magnifier Preview for 48x48 Product Thumbnails */}
      {hoverPreview && (
        <div
          style={{ top: hoverPreview.top, left: hoverPreview.left }}
          className="pointer-events-none fixed z-50 w-[228px] rounded-2xl border border-[#E5E7EB] bg-white p-2.5 shadow-[0_14px_34px_rgba(0,0,0,0.12)]"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={hoverPreview.src}
            alt={hoverPreview.title}
            className="h-[204px] w-full rounded-xl object-contain bg-white"
          />
          <p className="mt-1.5 line-clamp-2 text-[10.5px] leading-snug text-[#374151]">
            {hoverPreview.title}
          </p>
        </div>
      )}
    </div>
  );
}
