import type { CompetitorInput, ResearchFormInput } from "./evaluation";
import { TREND_LABELS } from "./evaluation";
import { normalizeCompetitorSite } from "./competitor-utils";

export type OffsiteSourceName =
  | "Google Shopping"
  | "TikTok UK"
  | "HotUKDeals"
  | "mydealz.de"
  | "idealo.de";

export type ProbeMethod = "local_shopping" | "direct" | "search_index" | "none";
export type ProbeMethodLabel =
  | "本地开源 · Google Shopping 实测"
  | "实测抓取"
  | "搜索索引命中"
  | "暂未收录";

export interface PriceDistributionStats {
  median: number;
  average: number;
  min: number;
  max: number;
  sampleCount: number;
}

export interface SourceProbeDetail {
  source: OffsiteSourceName;
  hit: boolean;
  status: "hit" | "miss" | "blocked" | "unreachable" | "skipped";
  probeMethod: ProbeMethod;
  methodLabel: ProbeMethodLabel;
  matchCount: number;
  medianPrice: number | null;
  averagePrice: number | null;
  maxPrice: number | null;
  priceStats?: PriceDistributionStats | null;
  currency: "GBP" | "EUR" | null;
  note: string;
}

export interface StructuredOffsiteInsights {
  searchStrength: string;
  conversionLogic: string;
  marketContext: string;
  sellingPoint: string;
  gbpPriceSource: string;
  eurPriceSource: string;
  gbpPriceStats?: PriceDistributionStats | null;
  eurPriceStats?: PriceDistributionStats | null;
  sourceMethods?: Partial<Record<OffsiteSourceName, ProbeMethodLabel>>;
  checkedAt?: string;
}

export interface OffsiteSignalResult {
  offsiteSources: string[];
  offsiteMaxPriceGbp: number | null; // Persisted UK retail MEDIAN price reference
  offsiteMaxPriceEur: number | null; // Persisted DE retail MEDIAN price reference
  gbpPriceStats: PriceDistributionStats | null;
  eurPriceStats: PriceDistributionStats | null;
  gbpPriceSource: string;
  eurPriceSource: string;
  offsiteNotes: string;
  structuredInsights: StructuredOffsiteInsights;
  probeDetails: SourceProbeDetail[];
  proxyUsed: boolean;
  checkedAt: string;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Compute robust retail price distribution (Median, Average, Min, Max) after filtering out
 * obvious low-price accessory outliers (< £3 / < €3) and extreme upper banner outliers.
 */
export function computePriceDistribution(
  rawPrices: number[],
  opts?: { minPrice?: number; maxPrice?: number }
): PriceDistributionStats | null {
  const minThreshold = opts?.minPrice ?? 3;
  const maxThreshold = opts?.maxPrice ?? 1500;

  const valid = rawPrices
    .map((p) => Number(p))
    .filter(
      (p) => Number.isFinite(p) && p >= minThreshold && p <= maxThreshold
    )
    .sort((a, b) => a - b);

  if (valid.length === 0) return null;

  // Discard extreme upper outliers when enough samples exist
  let pool = valid;
  if (valid.length >= 4) {
    const roughMed = valid[Math.floor(valid.length / 2)];
    const upperCap = Math.max(roughMed * 3.5, roughMed + 60);
    const trimmed = valid.filter((p) => p <= upperCap);
    if (trimmed.length >= 2) {
      pool = trimmed;
    }
  }

  const n = pool.length;
  const mid = Math.floor(n / 2);
  const median =
    n % 2 === 1 ? pool[mid] : (pool[mid - 1] + pool[mid]) / 2;
  const average = pool.reduce((sum, p) => sum + p, 0) / n;

  return {
    median: round2(median),
    average: round2(average),
    min: round2(pool[0]),
    max: round2(pool[n - 1]),
    sampleCount: n,
  };
}

/**
 * Compute retail price distribution (Median / Avg / Range) from Block B competitors
 * for a given Amazon site (UK or DE), excluding < 3 low-price accessory noise.
 */
export function getCompetitorPriceDistributionBySite(
  competitors: CompetitorInput[] | undefined,
  site: "UK" | "DE"
): PriceDistributionStats | null {
  const prices = (competitors ?? [])
    .filter((c) => normalizeCompetitorSite(c.site, c.currency) === site)
    .map((c) => Number(c.price));
  return computePriceDistribution(prices, { minPrice: 3, maxPrice: 10000 });
}

/**
 * Backward-compatible alias returning site competitor median price.
 */
export function getHighestCompetitorPriceBySite(
  competitors: CompetitorInput[] | undefined,
  site: "UK" | "DE"
): number | null {
  return getCompetitorPriceDistributionBySite(competitors, site)?.median ?? null;
}

function serializeStatsToken(stats?: PriceDistributionStats | null): string {
  if (!stats) return "none";
  return `median=${stats.median.toFixed(2)},avg=${stats.average.toFixed(
    2
  )},min=${stats.min.toFixed(2)},max=${stats.max.toFixed(2)},n=${
    stats.sampleCount
  }`;
}

function parseStatsToken(raw?: string): PriceDistributionStats | null {
  if (!raw || raw.trim() === "none") return null;
  const med = Number(raw.match(/median=([\d.]+)/)?.[1]);
  const avg = Number(raw.match(/avg=([\d.]+)/)?.[1]);
  const min = Number(raw.match(/min=([\d.]+)/)?.[1]);
  const max = Number(raw.match(/max=([\d.]+)/)?.[1]);
  const n = Number(raw.match(/n=(\d+)/)?.[1]);
  if (
    Number.isFinite(med) &&
    med > 0 &&
    Number.isFinite(avg) &&
    avg > 0 &&
    Number.isFinite(min) &&
    Number.isFinite(max)
  ) {
    return {
      median: round2(med),
      average: round2(avg),
      min: round2(min),
      max: round2(max),
      sampleCount: Number.isFinite(n) && n > 0 ? n : 1,
    };
  }
  return null;
}

/**
 * Format 4 structured insight sections + price distribution + probe channel tags into canonical offsiteNotes text.
 */
export function serializeStructuredOffsiteNotes(
  insights: StructuredOffsiteInsights
): string {
  const lines = [
    `【核心搜索强度】${insights.searchStrength}`,
    `【衍生转化逻辑】${insights.conversionLogic}`,
    `【市场需求背景】${insights.marketContext}`,
    `【建议切入卖点】${insights.sellingPoint}`,
    `【价格参考来源】UK: ${insights.gbpPriceSource} | DE: ${insights.eurPriceSource}`,
  ];
  if (insights.gbpPriceStats || insights.eurPriceStats) {
    lines.push(
      `【价格分布统计】UK: ${serializeStatsToken(
        insights.gbpPriceStats
      )} | DE: ${serializeStatsToken(insights.eurPriceStats)}`
    );
  }
  if (insights.sourceMethods && Object.keys(insights.sourceMethods).length > 0) {
    const methodParts = (
      [
        "Google Shopping",
        "TikTok UK",
        "HotUKDeals",
        "mydealz.de",
        "idealo.de",
      ] as OffsiteSourceName[]
    )
      .filter((s) => insights.sourceMethods?.[s])
      .map((s) => `${s}: ${insights.sourceMethods?.[s]}`);
    if (methodParts.length > 0) {
      lines.push(`【探测渠道】${methodParts.join(" | ")}`);
    }
  }
  if (insights.checkedAt) {
    lines.push(`【检测时间】${insights.checkedAt}`);
  }
  return lines.join("\n");
}

/**
 * Extract median (midpoint) price from a radar range string like "£16.99 - £24.99".
 */
export function extractMaxPriceFromRange(
  rangeText?: string | null,
  fallback?: number | null
): number | null {
  if (rangeText) {
    const matches = Array.from(
      String(rangeText).matchAll(/(\d+(?:[.,]\d{1,2})?)/g)
    )
      .map((m) => Number.parseFloat(m[1].replace(",", ".")))
      .filter((n) => Number.isFinite(n) && n >= 3);
    if (matches.length > 0) {
      const avg = matches.reduce((a, b) => a + b, 0) / matches.length;
      return round2(avg);
    }
  }
  if (typeof fallback === "number" && Number.isFinite(fallback) && fallback >= 3) {
    return round2(fallback);
  }
  return null;
}

/**
 * Parse stored offsiteNotes into 4 read-only structured sections,
 * UK/DE median+average+range stats, and per-source probe channel tags.
 */
export function parseOffsiteNotesToStructured(
  offsiteNotes: string,
  context: {
    name?: string;
    ukKeyword?: string;
    deKeyword?: string;
    trendStatus?: ResearchFormInput["trendStatus"];
    peakMonths?: string;
    offsiteSources?: string[];
    offsiteMaxPriceGbp?: number | null;
    offsiteMaxPriceEur?: number | null;
    competitors?: CompetitorInput[];
  }
): StructuredOffsiteInsights {
  const raw = String(offsiteNotes || "").trim();
  const extractSection = (labels: string[]): string => {
    for (const label of labels) {
      const regex = new RegExp(`【${label}】([^\\n]+)`, "i");
      const m = raw.match(regex);
      if (m && m[1].trim()) return m[1].trim();
    }
    return "";
  };

  let gbpPriceSource = "";
  let eurPriceSource = "";
  const sourceLine = extractSection(["价格参考来源"]);
  if (sourceLine) {
    const ukM = sourceLine.match(/UK:\s*([^|]+)/i);
    const deM = sourceLine.match(/DE:\s*([^|]+)/i);
    if (ukM) gbpPriceSource = ukM[1].trim();
    if (deM) eurPriceSource = deM[1].trim();
  }

  let gbpPriceStats: PriceDistributionStats | null = null;
  let eurPriceStats: PriceDistributionStats | null = null;
  const distLine = extractSection(["价格分布统计"]);
  if (distLine) {
    const ukDist = distLine.match(/UK:\s*([^|]+)/i)?.[1];
    const deDist = distLine.match(/DE:\s*([^|]+)/i)?.[1];
    gbpPriceStats = parseStatsToken(ukDist);
    eurPriceStats = parseStatsToken(deDist);
  }

  const sourceMethods: Partial<Record<OffsiteSourceName, ProbeMethodLabel>> = {};
  const channelLine = extractSection(["探测渠道"]);
  if (channelLine) {
    const pairs = channelLine.split("|").map((s) => s.trim());
    for (const pair of pairs) {
      const idx = pair.indexOf(":");
      if (idx <= 0) continue;
      const src = pair.slice(0, idx).trim() as OffsiteSourceName;
      const lbl = pair.slice(idx + 1).trim() as ProbeMethodLabel;
      if (
        (src === "Google Shopping" ||
          src === "TikTok UK" ||
          src === "HotUKDeals" ||
          src === "mydealz.de" ||
          src === "idealo.de") &&
        (lbl === "本地开源 · Google Shopping 实测" ||
          lbl === "实测抓取" ||
          lbl === "搜索索引命中" ||
          lbl === "暂未收录")
      ) {
        sourceMethods[src] = lbl;
      }
    }
  }

  const sources = context.offsiteSources ?? [];
  const ukCompStats = getCompetitorPriceDistributionBySite(
    context.competitors,
    "UK"
  );
  const deCompStats = getCompetitorPriceDistributionBySite(
    context.competitors,
    "DE"
  );

  if (!gbpPriceSource) {
    if (sources.includes("HotUKDeals") && context.offsiteMaxPriceGbp) {
      gbpPriceSource = "来自 HotUKDeals 实测样本";
    } else if (ukCompStats) {
      gbpPriceSource = "参考英国站内竞品样本";
    } else if (context.offsiteMaxPriceGbp) {
      gbpPriceSource = "来自雷达参考价带";
    } else {
      gbpPriceSource = "点击「自动检测站外信号」获取";
    }
  }

  if (!eurPriceSource) {
    if (sources.includes("idealo.de") && context.offsiteMaxPriceEur) {
      eurPriceSource = "来自 idealo.de 实测样本";
    } else if (sources.includes("mydealz.de") && context.offsiteMaxPriceEur) {
      eurPriceSource = "来自 mydealz.de 实测样本";
    } else if (deCompStats) {
      eurPriceSource = "参考德国站内竞品样本";
    } else if (context.offsiteMaxPriceEur) {
      eurPriceSource = "来自雷达参考价带";
    } else {
      eurPriceSource = "点击「自动检测站外信号」获取";
    }
  }

  const trendText = context.trendStatus
    ? TREND_LABELS[context.trendStatus]
    : "平稳刚需";
  const kwSummary = [context.ukKeyword, context.deKeyword]
    .filter(Boolean)
    .join(" / ");

  const searchStrength =
    extractSection(["核心搜索强度", "灵感雷达来源"]) ||
    (sources.length > 0
      ? `趋势处于「${trendText}」阶段${
          context.peakMonths ? `（旺季 ${context.peakMonths}）` : ""
        }，已命中 ${sources.join("、")} 共 ${
          sources.length
        } 项站外热度信号，核心词「${kwSummary || context.name || "待补充"}」具备明确自然需求支撑。`
      : `当前趋势判定为「${trendText}」，建议点击上方「自动检测站外信号」探测英德社区与社媒热度。`);

  const conversionLogic =
    extractSection(["衍生转化逻辑"]) ||
    `用户搜索「${
      context.ukKeyword || context.deKeyword || context.name || "核心词"
    }」时意图明确，站外种草/比价后再回流亚马逊比对评分与 Prime 配送时效，主图首屏直观呈现核心功能与套装内容即可承接高转化。`;

  const displayGbp =
    gbpPriceStats?.median ??
    (context.offsiteMaxPriceGbp && context.offsiteMaxPriceGbp >= 3
      ? context.offsiteMaxPriceGbp
      : ukCompStats?.median ?? null);
  const displayEur =
    eurPriceStats?.median ??
    (context.offsiteMaxPriceEur && context.offsiteMaxPriceEur >= 3
      ? context.offsiteMaxPriceEur
      : deCompStats?.median ?? null);

  const priceRangeHint = [
    displayGbp ? `英国零售中位数 £${Number(displayGbp).toFixed(2)}` : null,
    displayEur ? `德国零售中位数 €${Number(displayEur).toFixed(2)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const marketContext =
    extractSection(["市场需求背景", "需求背景"]) ||
    (raw && !raw.includes("【")
      ? raw
      : `面向亚马逊英德双站消费场景${
          priceRangeHint ? `（${priceRangeHint}）` : ""
        }，英国买家重视性价比与社媒口碑，德国买家注重材质耐用度、参数严谨度与德语本地化说明。`);

  const sellingPoint =
    extractSection(["建议切入卖点"]) ||
    `围绕「材质升级 + 实用附赠配件 + 德英双语说明书与彩盒」打造中高端差异化组合，避开纯通货低价内卷并守住扣除英德 VAT 后的健康毛利带。`;

  const checkedAt = extractSection(["检测时间"]) || undefined;

  return {
    searchStrength,
    conversionLogic,
    marketContext,
    sellingPoint,
    gbpPriceSource,
    eurPriceSource,
    gbpPriceStats,
    eurPriceStats,
    sourceMethods,
    checkedAt,
  };
}
