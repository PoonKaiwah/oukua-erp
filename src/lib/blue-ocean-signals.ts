/**
 * 欧跨 ERP 首页「高需求 · 低关注 / 英德买家全链路蓝海信号雷达」核心类型与热词生成器（客户端/服务端共用）
 *
 * 覆盖七大零成本自动信号通道 + 手动解析通道：
 * 1. PAIN_GAP: Google 全品类 32+ 痛点探针 × Amazon UK/DE 联想供需曲线校验
 * 2. BUYER_FORUM_QA: 英德本土买家求助问答（Arctic Shift Reddit 英德社区 + gutefrage.net + MoneySavingExpert）
 * 3. PRICE_DROP_SURGE: 英德比价与商超外溢异动（CamelCamelCamel UK/DE + DealDoktor + LatestDeals + HotUKDeals + mydealz）
 * 4. MAKER_PROTOTYPE: 海外创客结构微创新原型（Printables / Thingiverse / functionalprint / Core77）
 * 5. DIY_GARDEN: 垂直社区高频痛点（StackExchange 居家/园艺/宠物/骑行/户外/厨房 + 英德消费媒体）
 * 6. YOUTUBE_REVIEWS: 英德家居/DIY/收纳/园艺/数码测评频道官方 Atom RSS
 * 7. WEATHER_TRIGGER: Open-Meteo 14 天英德极端气象突变 + 德国 DWD 官方灾害预警
 * 8. TIKTOK_MANUAL: 用户手动触发单条视频/标签解析（严禁自动/定时爬取）
 */

export type BlueOceanChannel =
  | "PAIN_GAP"
  | "BUYER_FORUM_QA"
  | "PRICE_DROP_SURGE"
  | "MAKER_PROTOTYPE"
  | "DIY_GARDEN"
  | "YOUTUBE_REVIEWS"
  | "WEATHER_TRIGGER"
  | "TIKTOK_MANUAL";

export type NicheFocusCategory =
  | "HOME_SEALING"
  | "KITCHEN_CLEAN"
  | "PETS"
  | "CYCLING_OUTDOOR"
  | "GARDEN"
  | "TECH_DESIGN"
  | "OTHER";

export interface SignalHotKeywords {
  ukKeywords: string[];
  deKeywords: string[];
  longtailKeywords: string[];
  sourcingKeywordsCn: string[];
}

export interface BlueOceanSignalItem {
  id: string;
  channel: BlueOceanChannel;
  channelLabel: string;
  nicheCategory: NicheFocusCategory;
  site: "UK" | "DE" | "BOTH";
  sourceName: string;
  title: string;
  zhTitle: string;
  summary: string;
  zhSummary: string;
  url: string;
  publishedAtMs: number;
  publishedAtLabel: string;

  /** 核心量化指标 */
  blueOceanScore: number; // 0-100
  demandBadge: string;
  supplyGapBadge: string;
  metricValue: number;

  /** 供给与商品联想元数据 */
  domainCategory: string;
  tags: string[];
  ukProbeTerm: string;
  deProbeTerm: string;
  hotKeywords: SignalHotKeywords;
  amazonSuggestCount?: number;
  amazonSuggestPreview?: string[];
  merchantName?: string;
  priceLabel?: string;
  thumbnailUrl?: string;
  authorName?: string;
}

export interface WeatherPulseSummary {
  id: string;
  site: "UK" | "DE";
  cityLabel: string;
  severity: "ALERT" | "WATCH" | "NORMAL";
  headline: string;
  triggerType: "FROST" | "WIND" | "RAIN" | "HEAT" | "MILD";
  windowDays: number;
  metricBadge: string;
  probeTermUk: string;
  probeTermDe: string;
}

export interface BlueOceanSignalsResponse {
  lastFetchedAtMs: number;
  lastFetchedAt: string;
  nextAutoFetchAtMs: number;
  nextAutoFetchAt: string;
  msUntilNextAutoFetch: number;
  dataFreshness: "live" | "cache" | "empty";
  autoRefreshedNow: boolean;
  counts: {
    total: number;
    painGapCount: number;
    buyerForumCount: number;
    priceDropCount: number;
    makerProtoCount: number;
    diyGardenCount: number;
    youtubeCount: number;
    weatherCount: number;
    ukCount: number;
    deCount: number;
  };
  weatherPulses: WeatherPulseSummary[];
  items: BlueOceanSignalItem[];
  error?: string;
}

export const BLUE_OCEAN_CHANNEL_META: Record<
  BlueOceanChannel,
  { label: string; shortLabel: string; desc: string; pillClassName: string }
> = {
  PAIN_GAP: {
    label: "🔍 痛点真空",
    shortLabel: "痛点真空",
    desc: "Google 32+ 刚需痛点探针 × Amazon UK/DE 联想供需曲线校验（优选 2-7 联想词黄金区间）",
    pillClassName: "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3]",
  },
  BUYER_FORUM_QA: {
    label: "💬 问答求助",
    shortLabel: "问答求助",
    desc: "英德本土买家真实求助推荐帖（Reddit 英德社区 + gutefrage.net + MoneySavingExpert）",
    pillClassName: "border-cyan-200 bg-cyan-50 text-cyan-800",
  },
  PRICE_DROP_SURGE: {
    label: "📉 商超与比价异动",
    shortLabel: "商超与比价异动",
    desc: "CamelCamelCamel UK/DE 降价异动 + DealDoktor + HotUKDeals + mydealz 商超先火",
    pillClassName: "border-amber-200 bg-amber-50 text-amber-800",
  },
  MAKER_PROTOTYPE: {
    label: "🧩 创客原型",
    shortLabel: "创客原型",
    desc: "海外创客居家理线、工具挂架、户外维修结构微创新原型（Printables / functionalprint / Core77）",
    pillClassName: "border-purple-200 bg-purple-50 text-purple-800",
  },
  DIY_GARDEN: {
    label: "🛠️ 垂直痛点",
    shortLabel: "垂直痛点",
    desc: "StackExchange 居家修缮、宠物、骑行、户外、厨房高浏览痛点与垂直媒体",
    pillClassName: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  YOUTUBE_REVIEWS: {
    label: "🎬 YouTube 测评",
    shortLabel: "YouTube 测评",
    desc: "英德家居、DIY、收纳清洁、园艺与数码测评频道最新官方 Atom RSS 视频",
    pillClassName: "border-rose-200 bg-rose-50 text-rose-800",
  },
  WEATHER_TRIGGER: {
    label: "🌦️ 14天气象触发",
    shortLabel: "14天气象触发",
    desc: "Open-Meteo 未来 14 天英德霜冻/大风/强降水 & DWD 官方灾害预警",
    pillClassName: "border-indigo-200 bg-indigo-50 text-indigo-800",
  },
  TIKTOK_MANUAL: {
    label: "🎵 TikTok 手动解析",
    shortLabel: "TikTok 手动",
    desc: "仅由用户手动提交链接或标签触发解析（严禁后台定时自动爬取）",
    pillClassName: "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-800",
  },
};

export const NICHE_FOCUS_META: Array<{
  key: NicheFocusCategory;
  label: string;
}> = [
  { key: "HOME_SEALING", label: "居家密封/修缮" },
  { key: "KITCHEN_CLEAN", label: "厨房收纳/清洁" },
  { key: "PETS", label: "宠物用品" },
  { key: "CYCLING_OUTDOOR", label: "骑行与户外" },
  { key: "GARDEN", label: "庭院园艺" },
  { key: "TECH_DESIGN", label: "数码桌搭/创客" },
];
