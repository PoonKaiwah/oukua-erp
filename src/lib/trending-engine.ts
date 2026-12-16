import type { TargetSite, TrendStatus } from "./evaluation";
import type { CardCycleType } from "./cycle-meta";

export type RadarMarket = TargetSite; // "UK" | "DE" | "UK_DE"
export type RadarTimeWindow = "24h" | "48h" | "7d" | "30d";

export type RadarCategory =
  | "ALL"
  | "HOME_LIVING"
  | "HEALTH_CARE"
  | "OUTDOOR_TRAVEL"
  | "FESTIVAL_SOCIAL"
  | "ENERGY_TECH";

export type RadarDomainCategory = Exclude<RadarCategory, "ALL">;

export type TermIntent = "PAIN_SCENE" | "TREND_TOPIC" | "DIRECT_PRODUCT";

export const TERM_INTENT_META: Record<
  TermIntent,
  { label: string; shortLabel: string }
> = {
  PAIN_SCENE: { label: "痛点/场景词", shortLabel: "痛点场景" },
  TREND_TOPIC: { label: "趋势/话题词", shortLabel: "趋势话题" },
  DIRECT_PRODUCT: { label: "直接商品词", shortLabel: "直接商品" },
};

export const RADAR_DOMAIN_ORDER: RadarDomainCategory[] = [
  "HOME_LIVING",
  "HEALTH_CARE",
  "OUTDOOR_TRAVEL",
  "FESTIVAL_SOCIAL",
  "ENERGY_TECH",
];

export const RADAR_CATEGORY_LABELS: Record<RadarCategory, string> = {
  ALL: "全部领域",
  HOME_LIVING: "家居生活",
  HEALTH_CARE: "健康与个护",
  OUTDOOR_TRAVEL: "户外与出行",
  FESTIVAL_SOCIAL: "节日与社交",
  ENERGY_TECH: "能源与数码",
};

export const RADAR_WINDOW_OPTIONS: Array<{
  value: RadarTimeWindow;
  label: string;
  desc: string;
}> = [
  { value: "24h", label: "近 24 小时飙升", desc: "Google Trends 英德官方实时热搜 RSS" },
  { value: "48h", label: "近 48 小时热点", desc: "英德真实热点与亚马逊搜索词交叉" },
  { value: "7d", label: "近 7 天趋势", desc: "亚马逊英国/德国官方联想稳定长尾词" },
  { value: "30d", label: "近 30 天应季风向", desc: "当前真实热词与常青消费词聚合" },
];

export interface RecommendedProductIdea {
  id: string;
  name: string;
  buyingReason: string;
  sellingPoint: string;
  ukPriceRange: string;
  dePriceRange: string;
  ukSuggestedPrice: number;
  deSuggestedPrice: number;
  ukKeyword: string;
  deKeyword: string;
}

export interface TrendingIdeaCard {
  id: string;
  term: string;
  ukTerm: string;
  deTerm: string;
  zhTitle: string;
  termIntent: TermIntent;
  market: RadarMarket;
  category: RadarDomainCategory;
  heatIndex: number;
  ukHeatIndex: number;
  deHeatIndex: number;
  surgePct: number;
  volumeLabel: string;
  surgeLabel: string;
  growthBadge: string;
  sourceLabel: string;
  trendStatus: TrendStatus;
  peakMonths: string;
  cycleType?: CardCycleType;
  cycleBadge?: string;
  targetSalesMonths?: string;
  latestShipMonth?: string;
  daysUntilPeak?: number | null;
  isUrgentShipping?: boolean;
  historicalRiseLogic?: string;
  originType?: "gemini" | "openai" | "custom" | "builtin" | "free_live";
  originBadge?: string;
  originModel?: string;
  savedAt?: string;
  fetchedAt?: string;
  dataFreshness?: "live" | "cache";
  contextNote: string;
  recommendedProducts: RecommendedProductIdea[];
}

export interface TrendingIdeasResponse {
  market: RadarMarket;
  window: RadarTimeWindow;
  category: RadarCategory;
  dataSourceMode: "google_live" | "sqlite_cache" | "empty";
  dataFreshness: "live" | "cache" | "empty";
  fetchedAt: string; // YYYY-MM-DD HH:mm
  dataSourceSummary: string;
  updatedAt: string;
  items: TrendingIdeaCard[];
}

const NON_COMMERCIAL_PATTERNS: RegExp[] = [
  /\b(vs|v\.|versus|score|scores|fixtures?|standings|table|highlights|lineups?|playoffs?)\b/i,
  /\b(premier league|champions league|bundesliga|europa league|fa cup|carabao|nfl|nba|f1|ufc|cricket|rugby|tennis|darts)\b/i,
  /\b(arsenal|chelsea|liverpool|man city|man utd|manchester|tottenham|newcastle|everton|bayern|dortmund|schalke|leverkusen|frankfurt|stuttgart|leipzig|hsv)\b/i,
  /\b(election|parliament|mp |minister|president|senate|congress|bundestag|kanzler|wahl|partei|regierung|cdu|spd|afd|grüne|labour|tory|starmer|trump|biden|putin|ukraine|gaza|israel)\b/i,
  /\b(died|death|dead|obituary|funeral|murder|killed|shooting|arrested|prison|trial|court|verdict|tot|verstorben|unfall|polizei|mord|gericht)\b/i,
  /\b(lottery|euromillions|lotto|powerball|jackpot|share price|stock price|aktie|kurs|bitcoin price)\b/i,
  /\b(episode|season \d|cast|netflix|bbc iplayer|strictly|tatort|dschungelcamp|box office|trailer)\b/i,
];

export function isNonCommercialNoise(term: string): boolean {
  const s = term.trim();
  if (!s || s.length < 2) return true;
  return NON_COMMERCIAL_PATTERNS.some((re) => re.test(s));
}
