/**
 * 欧跨 ERP 首页「谷歌过去 3 天（72h）英德热搜风向标」核心引擎（纯类型与确定性逻辑，客户端/服务端共用）
 *
 * 1. 四级热度重要度分级（L1 现象爆点 / L2 极速飙升 / L3 明显升温 / L4 初期观察）
 * 2. 两项专项标识：🏛️ 新闻政策（重点提权） & 🇬🇧🇩🇪 英德共振
 * 3. 带明确时间窗口的真实增速表述（近 X 小时 +Y% / 近 X 小时突发 · 量级 / 持续在榜 X 小时）
 * 4. 重复词条去重与相似关键词聚类合并（大小写/复数/重音归一化 + 关联新闻URL/标题实体重合）
 */

import type { FilteredOutEntry, TrendEntityType } from "./trends-noise-filter";

export type TrendHeatTier = "L1" | "L2" | "L3" | "L4";

export type TrendSiteCode = "UK" | "DE";

export interface TrafficSnapshotPoint {
  ts: number; // epoch ms
  trafficNum: number;
}

export interface TrendNewsItem {
  title: string;
  zhTitle?: string;
  snippet?: string;
  url?: string;
  source?: string;
}

export interface RawTrendObservation {
  id: string;
  site: TrendSiteCode;
  term: string;
  zhTerm: string;
  approxTraffic: string;
  trafficNum: number;
  pubDateMs: number;
  pubDateIso: string;
  firstSeenAtMs: number;
  lastSeenAtMs: number;
  trafficHistory: TrafficSnapshotPoint[];
  newsItems: TrendNewsItem[];
  entityType?: TrendEntityType;
  productable?: boolean;
  productAngle?: string;
}

export interface MergedSubTerm {
  site: TrendSiteCode;
  term: string;
  zhTerm: string;
  trafficNum: number;
  approxTraffic: string;
}

export interface ClusteredTrendTopic {
  id: string;
  primaryTerm: string;
  primaryZhTerm: string;
  ukTerm: string;
  deTerm: string;
  sites: TrendSiteCode[];
  isUkDeResonance: boolean;

  tier: TrendHeatTier;
  tierLabel: string;
  tierRank: number; // 1 (highest) .. 4

  isPolicyNews: boolean;
  policyCategory: string; // e.g. "能源与油气电价" | "环保与供暖法规" | "税改与财政补贴" | "罢工与物流民生" | "极端天气预警" | "新闻与消费动向"
  policyReason: string;

  maxTrafficNum: number;
  ukTrafficLabel: string;
  deTrafficLabel: string;
  combinedTrafficLabel: string;

  growthPct: number | null; // numeric % when snapshot comparison exists
  growthWindowHours: number | null;
  growthBadge: string; // ALWAYS explicit time horizon, e.g. "近 12 小时 +160%" or "近 4 小时突发 · 20K+"

  ageHours: number; // hours since earliest pubDate or firstSeen
  dwellHours: number; // hours observed in 72h window
  latestPubDateIso: string;
  latestPubDateLabel: string;

  mergedTerms: MergedSubTerm[];
  mergedCount: number;
  newsItems: TrendNewsItem[];
  scoreWeight: number; // deterministic ranking weight (policy boosted)
  entityType?: TrendEntityType;
  productAngle?: string;
}

export interface GoogleTrends72hResponse {
  lastFetchedAtMs: number;
  lastFetchedAt: string; // YYYY-MM-DD HH:mm
  nextAutoFetchAtMs: number;
  nextAutoFetchAt: string; // YYYY-MM-DD HH:mm
  msUntilNextAutoFetch: number;
  autoRefreshIntervalHours: number; // 12
  retentionHours: number; // 72
  dataFreshness: "live" | "cache" | "empty";
  autoRefreshedNow: boolean;
  counts: {
    totalTopics: number;
    rawMergedCount: number;
    filteredNonProductCount: number;
    policyCount: number;
    resonanceCount: number;
    ukCount: number;
    deCount: number;
    l1Count: number;
    l2Count: number;
    l3Count: number;
    l4Count: number;
  };
  filterSummary?: {
    totalFiltered: number;
    l1Count: number;
    l2Count: number;
    l3Count: number;
    customCount: number;
    aiQualified: boolean;
  };
  filteredOut: FilteredOutEntry[];
  customBlocklist: string[];
  topics: ClusteredTrendTopic[];
  error?: string;
}

export interface HeatTierVisualMeta {
  tier: TrendHeatTier;
  label: string;
  shortLabel: string;
  ruleDesc: string;
  pillClassName: string;
  leftBarClassName: string;
}

export const HEAT_TIER_META: Record<TrendHeatTier, HeatTierVisualMeta> = {
  L1: {
    tier: "L1",
    label: "🔥 现象爆点",
    shortLabel: "现象爆点",
    ruleDesc: "≥20K+ 大流量，或近 6h 内 ≥10K+ / 近 2h ≥5K+，或跨快照 ≥+200%",
    pillClassName: "border-red-200 bg-red-50 text-red-700",
    leftBarClassName: "border-l-[3px] border-l-red-500",
  },
  L2: {
    tier: "L2",
    label: "⚡ 极速飙升",
    shortLabel: "极速飙升",
    ruleDesc: "5K+~19K+ 热搜，或近 3h 内 ≥1K+ 突发增速，或跨快照 +100%~199%",
    pillClassName: "border-amber-200 bg-amber-50 text-amber-800",
    leftBarClassName: "border-l-[3px] border-l-amber-500",
  },
  L3: {
    tier: "L3",
    label: "📈 明显升温",
    shortLabel: "明显升温",
    ruleDesc: "≥2K+ 搜索，或近 6h 内 ≥500+ 起量，或跨快照 +40%~99% / 在榜 ≥18h",
    pillClassName: "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3]",
    leftBarClassName: "border-l-[3px] border-l-[#0071E3]",
  },
  L4: {
    tier: "L4",
    label: "● 初期观察",
    shortLabel: "初期观察",
    ruleDesc: "100+~200+ 起步流量且短时增速平缓",
    pillClassName: "border-[#E5E7EB] bg-[#F9FAFB] text-[#6B7280]",
    leftBarClassName: "",
  },
};

// ---------------------------------------------------------------------------
// 1. Noise Filter vs Policy/News Preservation
// ---------------------------------------------------------------------------
// Strictly drop pure football matches, celebrity gossip, reality TV, lottery —
// while NEVER dropping news, energy, policy, weather, tariff, strike, economy.
const SPORTS_GOSSIP_NOISE_PATTERNS: RegExp[] = [
  /\b(vs\.?|versus|score|scores|fixture|fixtures|lineup|lineups|standings|playoff|playoffs|highlights|hat-?trick)\b/i,
  /\b(premier league|champions league|europa league|bundesliga|dfb-?pokal|fa cup|carabao cup|la liga|serie a|nfl|nba|nhl|mlb|ufc|formula 1|f1|grand prix|motogp|darts|snooker|cricket|rugby|tennis|wimbledon|fußball|fussball|erstligist|sportdirektor|fc basel|fc bayern|schalke|ksc)\b/i,
  /\b(arsenal|chelsea|liverpool|man city|man utd|manchester united|manchester city|tottenham|newcastle|aston villa|west ham|everton|real madrid|barcelona|bayern münchen|bayern munich|borussia dortmund|dortmund|leverkusen|eintracht frankfurt|stuttgart|rb leipzig|werder bremen|hamburger sv)\b/i,
  /\b(bauer sucht frau|dschungelcamp|let's dance|love island|strictly come dancing|eastenders|coronation street|emmerdale|hollyoaks|big brother|x factor|britain's got talent|tatort|germany's next topmodel|bachelor|bachelorette|eurovision|box office|netflix|bbc iplayer|trailer|episode \d+|season \d+|cast)\b/i,
  /\b(prinzessin|geburtstag|nobelpreis-lunch|sänger|frontmann|tournee|tour-termine|krebsdiagnose|gala)\b/i,
  /\b(euromillions|lottozahlen|lotto 6aus49|powerball|jackpot|national lottery|set for life|horoscope|horoskop|todesanzeige|obituary|funeral)\b/i,
  /\b(transfer rumour|transfermarkt|contract talks|manager sacked|trainerwechsel)\b/i,
  // Pure non-productizable general news: crime, court, war/geopolitics, royal/celebrity personal news, pure election polls
  /\b(murder|stabbing|manslaughter|shooting|gunman|arrested|charged with|sentenced to|prison|jail|custody|verdict|trial|court case|inquest|police appeal|missing person|mord|totschlag|festnahme|prozess|gericht|urteil|polizei|fahndung)\b/i,
  /\b(died|dead at|dies aged|passed away|rip\b|tribute|cause of death|gestorben|tot aufgefunden|trauer um|beerdigung|scheidung|divorce|wedding|engaged|pregnant|baby bump|royal family|king charles|prince william|meghan markle|kate middleton)\b/i,
  /\b(ceasefire|airstrike|missile|troops|invasion|frontline|hostage|diplomat|ambassador|prime minister resignation|vote of no confidence|opinion poll|by-election|wahlumfrage|koalitionsverhandlung|vertrauensfrage|waffenstillstand|luftangriff)\b/i,
  /\b(bitcoin|crypto|ethereum|stock price|share price|nasdaq|ftse 100|dax|lottery|casino|betting|odds)\b/i,
];

const COMMERCIAL_PRODUCT_SIGNAL_PATTERNS: RegExp[] = [
  /\b(amazon|aldi|lidl|argos|ikea|b&q|screwfix|currys|john lewis|dunelm|temu|shein|costco|tk maxx|tchibo|dm|rossmann|obi|bauhaus|hornbach|mediamarkt|saturn)\b/i,
  /\b(heater|heating|radiator|blanket|kettle|air fryer|dehumidifier|humidifier|fan|cooler|thermostat|insulation|draught|seal|lamp|light|torch|charger|power bank|solar|battery|vacuum|mop|brush|storage|rack|organizer|box|cover|tent|mat|chair|grill|bbq|garden|plant|pet|dog|cat|car|dashcam|tyre|bike|helmet|jacket|boots|umbrella)\b/i,
  /\b(heizdecke|heizlüfter|heizung|entfeuchter|luftbefeuchter|ventilator|thermostat|dichtung|lampe|taschenlampe|powerbank|balkonkraftwerk|staubsauger|aufbewahrung|garten|grill|haustier|katze|hund|fahrrad|regenjacke|schuhe|geschenk|weihnachten|advent|ostern)\b/i,
  /\b(black friday|boxing day|prime day|deals?|sale|discount|voucher|dupe|recall|shortage|price hike|price rise|new rule|ban|tax|subsidy|storm|flood|snow|frost|heatwave|strike)\b/i,
];

const POLICY_CATEGORY_RULES: Array<{
  category: string;
  reason: string;
  pattern: RegExp;
}> = [
  {
    category: "能源与油气电价",
    reason: "涉及英德油价、电费、天然气或取暖燃料波动，易带动节能保暖与替代设备需求",
    pattern:
      /\b(energy|electricity|gas price|heating oil|heizöl|heizung|ölheizung|fernwärme|strompreis|gaspreis|brennstoff|ofgem|price cap|fuel|diesel|petrol|benzin|ölpreis|solar|wärmepumpe|heat pump|blackout|stromausfall|power cut)\b/i,
  },
  {
    category: "环保与合规法规",
    reason: "涉及欧洲环保禁令、产品安全/包装/电池/供暖新规，直接影响合规准入与淘汰替代",
    pattern:
      /\b(ban|verbot|gesetz|regulation|compliance|ukca|weee|verpackg|ppwr|gpsr|epc|boiler ban|heizungsgesetz|buildings? energy|recycling|pfand|plastic ban|einwegverbot|emissions|co2-steuer|ulez|umweltzone|recall|rückruf)\b/i,
  },
  {
    category: "税改与财政补贴",
    reason: "涉及政府预算、减税/关税、VAT、能源补贴或消费券政策，影响终端定价与居民消费力",
    pattern:
      /\b(budget|tax|vat|mwst|mehrwertsteuer|steuer|zoll|tariff|customs|subsidy|grant|zuschuss|förderung|kindergeld|pension|rente|interest rate|bank of england|bundesbank|ezb|ecb|inflation|mindestlohn|minimum wage|autumn statement|haushalt|kfw|winter fuel)\b/i,
  },
  {
    category: "政策与社会动态",
    reason: "涉及议会法案、公共政策变动、监管执法或消费者权益保护新闻",
    pattern:
      /\b(parliament|bundestag|regierung|minister|kanzler|prime minister|downing street|whitehall|legislation|bill|law|policy|richtlinie|verordnung|reform|datenschutz|cyber attack|data breach|ofcom|bafin|verbraucherschutz|nhs|krankenkasse)\b/i,
  },
  {
    category: "罢工与供应链民生",
    reason: "涉及铁路/邮政/港口罢工或城市通勤阻断，易推动居家办公、代步与应急囤货需求",
    pattern:
      /\b(strike|streik|warnstreik|rail|train|deutsche bahn|gdl|evg|royal mail|dhl|hermes|evri|port|airport|flughafen|verdi|lockout)\b/i,
  },
  {
    category: "极端天气与应急预警",
    reason: "涉及暴风雪、寒潮、暴雨洪涝或高温警报，强刺激防寒防潮、应急照明及户外防护用品爆发",
    pattern:
      /\b(weather warning|met office|dwd|unwetter|storm|sturm|flood|hochwasser|frost|freeze|snow|schnee|cold snap|kältewelle|heatwave|hitzewelle|ice|glatteis|wind warning)\b/i,
  },
];

export function detectPolicyNews(
  term: string,
  newsTitles: string[]
): {
  isPolicyNews: boolean;
  policyCategory: string;
  policyReason: string;
} {
  const haystack = `${term} ${newsTitles.join(" ")}`;
  for (const rule of POLICY_CATEGORY_RULES) {
    if (rule.pattern.test(haystack)) {
      return {
        isPolicyNews: true,
        policyCategory: rule.category,
        policyReason: rule.reason,
      };
    }
  }
  return {
    isPolicyNews: false,
    policyCategory: "",
    policyReason: "",
  };
}

export function isIrrelevantEntertainmentOrSports(
  term: string,
  newsTitles: string[]
): boolean {
  const haystack = `${term} ${newsTitles.join(" ")}`.trim();
  if (!term.trim() || term.trim().length < 2) return true;
  // Keep consumer/energy/eco/weather/subsidy/strike policy signals unless pure war/diplomacy/crime
  const policy = detectPolicyNews(term, newsTitles);
  if (
    policy.isPolicyNews &&
    policy.policyCategory !== "政策与社会动态"
  ) {
    return false;
  }
  if (SPORTS_GOSSIP_NOISE_PATTERNS.some((re) => re.test(haystack))) {
    return true;
  }
  // If generic politics/society news has no commercial or household impact keyword, filter it out
  if (
    policy.isPolicyNews &&
    policy.policyCategory === "政策与社会动态" &&
    !COMMERCIAL_PRODUCT_SIGNAL_PATTERNS.some((re) => re.test(haystack))
  ) {
    return true;
  }
  // For remaining uncategorized spikes, keep if commercial signal exists OR short product-like query without person/newsroom noise
  if (COMMERCIAL_PRODUCT_SIGNAL_PATTERNS.some((re) => re.test(haystack))) {
    return false;
  }
  // Filter single proper-noun person/celebrity topics whose news headlines look like pure human-interest/tabloid news
  if (
    /\b(actor|actress|singer|rapper|comedian|presenter|host|influencer|youtuber|tiktoker|billionaire|ceo|author|schauspieler|moderator|komiker)\b/i.test(
      haystack
    )
  ) {
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 2. Term Normalization, Duplicate Removal & Similar Keyword Clustering
// ---------------------------------------------------------------------------
const CLUSTER_STOPWORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "of",
  "in",
  "on",
  "for",
  "to",
  "with",
  "by",
  "uk",
  "de",
  "news",
  "today",
  "latest",
  "update",
  "updates",
  "2025",
  "2026",
  "2027",
  "der",
  "die",
  "das",
  "und",
  "für",
  "mit",
  "im",
  "am",
  "zu",
  "von",
  "aktuell",
  "nachrichten",
  "heute",
]);

function foldGermanAndAccents(raw: string): string {
  return raw
    .replace(/ä/gi, "ae")
    .replace(/ö/gi, "oe")
    .replace(/ü/gi, "ue")
    .replace(/ß/gi, "ss")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");
}

function singularizeWord(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) {
    return `${word.slice(0, -3)}y`;
  }
  if (word.length > 4 && (word.endsWith("es") || word.endsWith("en"))) {
    return word.slice(0, -2);
  }
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) {
    return word.slice(0, -1);
  }
  return word;
}

export function normalizeTrendStem(raw: string): string {
  const folded = foldGermanAndAccents(String(raw || "").toLowerCase());
  const tokens = folded
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !CLUSTER_STOPWORDS.has(t))
    .map(singularizeWord);
  const unique = Array.from(new Set(tokens)).sort();
  return unique.join(" ");
}

function tokenizeForSimilarity(raw: string): Set<string> {
  const folded = foldGermanAndAccents(String(raw || "").toLowerCase());
  const tokens = folded
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((t) => singularizeWord(t.trim()))
    .filter((t) => t.length >= 3 && !CLUSTER_STOPWORDS.has(t));
  return new Set(tokens);
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const tok of a) {
    if (b.has(tok)) inter += 1;
  }
  if (inter === 0) return 0;
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

function shouldMergeObservations(
  a: RawTrendObservation,
  b: RawTrendObservation
): boolean {
  // 1. Exact stemmed match (e.g. "Heat Pump" == "heat pumps", "Strompreis" == "strompreise")
  const stemA = normalizeTrendStem(a.term);
  const stemB = normalizeTrendStem(b.term);
  if (stemA && stemB && stemA === stemB) return true;

  // 2. Shared non-empty news URL
  const urlsA = new Set(
    a.newsItems.map((n) => (n.url || "").trim()).filter(Boolean)
  );
  for (const nb of b.newsItems) {
    const u = (nb.url || "").trim();
    if (u && urlsA.has(u)) return true;
  }

  // 3. Term token overlap >= 0.6 (multi-word near-duplicates) or containment with >= 2 shared tokens
  const termTokensA = tokenizeForSimilarity(a.term);
  const termTokensB = tokenizeForSimilarity(b.term);
  const termJaccard = jaccardSimilarity(termTokensA, termTokensB);
  if (termJaccard >= 0.55) return true;

  if (
    a.site === b.site &&
    termTokensA.size >= 1 &&
    termTokensB.size >= 1
  ) {
    let overlap = 0;
    for (const t of termTokensA) {
      if (termTokensB.has(t)) overlap += 1;
    }
    if (
      overlap >= 1 &&
      (termTokensA.size === 1 || termTokensB.size === 1) &&
      (stemA.includes(stemB) || stemB.includes(stemA))
    ) {
      // Only merge single-word containment if within same country & related topic/news
      const newsTokensA = tokenizeForSimilarity(
        a.newsItems.map((n) => n.title).join(" ")
      );
      const newsTokensB = tokenizeForSimilarity(
        b.newsItems.map((n) => n.title).join(" ")
      );
      if (
        jaccardSimilarity(newsTokensA, newsTokensB) >= 0.15 ||
        Math.abs(a.pubDateMs - b.pubDateMs) <= 12 * 3600_000
      ) {
        return true;
      }
    }
  }

  // 4. Same news story event across keywords (Jaccard on news headline tokens >= 0.45)
  const newsA = tokenizeForSimilarity(
    `${a.term} ${a.newsItems.map((n) => n.title).join(" ")}`
  );
  const newsB = tokenizeForSimilarity(
    `${b.term} ${b.newsItems.map((n) => n.title).join(" ")}`
  );
  if (a.newsItems.length > 0 && b.newsItems.length > 0) {
    const headlineA = tokenizeForSimilarity(
      a.newsItems.map((n) => n.title).join(" ")
    );
    const headlineB = tokenizeForSimilarity(
      b.newsItems.map((n) => n.title).join(" ")
    );
    if (jaccardSimilarity(headlineA, headlineB) >= 0.45) return true;
  }
  if (jaccardSimilarity(newsA, newsB) >= 0.52) return true;

  return false;
}

export function formatTrafficShort(trafficNum: number): string {
  if (trafficNum >= 1_000_000) {
    const m = Math.round((trafficNum / 1_000_000) * 10) / 10;
    return `${m}M+`;
  }
  if (trafficNum >= 1_000) {
    return `${Math.round(trafficNum / 1_000)}K+`;
  }
  return `${Math.max(100, trafficNum)}+`;
}

function formatMonthDayTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

/**
 * Compute explicit time-window growth rate from cross-snapshot trafficHistory,
 * or explicit burst age from RSS <pubDate> when first seen in the current cycle.
 */
function computeTimeBoundGrowthAndTier(
  cluster: RawTrendObservation[],
  nowMs: number,
  isPolicyNews: boolean,
  isResonance: boolean
): {
  tier: TrendHeatTier;
  growthPct: number | null;
  growthWindowHours: number | null;
  growthBadge: string;
  ageHours: number;
  dwellHours: number;
  maxTrafficNum: number;
  scoreWeight: number;
} {
  let maxTrafficNum = 0;
  let earliestPubMs = nowMs;
  let earliestSeenMs = nowMs;
  let latestSeenMs = 0;

  let bestGrowthPct: number | null = null;
  let bestGrowthHours: number | null = null;

  for (const obs of cluster) {
    if (obs.trafficNum > maxTrafficNum) maxTrafficNum = obs.trafficNum;
    if (obs.pubDateMs > 0 && obs.pubDateMs < earliestPubMs) {
      earliestPubMs = obs.pubDateMs;
    }
    if (obs.firstSeenAtMs > 0 && obs.firstSeenAtMs < earliestSeenMs) {
      earliestSeenMs = obs.firstSeenAtMs;
    }
    if (obs.lastSeenAtMs > latestSeenMs) {
      latestSeenMs = obs.lastSeenAtMs;
    }

    // Check historical snapshots inside this observation (12h/24h/48h delta)
    if (obs.trafficHistory.length >= 2) {
      const sortedHist = [...obs.trafficHistory].sort((x, y) => x.ts - y.ts);
      const latestPt = sortedHist[sortedHist.length - 1];
      // Compare against earliest point within 48h or immediate prior 12h snapshot
      for (let i = sortedHist.length - 2; i >= 0; i -= 1) {
        const prevPt = sortedHist[i];
        const spanHours = Math.max(
          1,
          Math.round((latestPt.ts - prevPt.ts) / 3600_000)
        );
        if (prevPt.trafficNum > 0 && latestPt.trafficNum > prevPt.trafficNum) {
          const pct = Math.round(
            ((latestPt.trafficNum - prevPt.trafficNum) / prevPt.trafficNum) * 100
          );
          if (bestGrowthPct === null || pct > bestGrowthPct) {
            bestGrowthPct = pct;
            bestGrowthHours = spanHours;
          }
        }
      }
    }
  }

  const ageHours = Math.max(
    1,
    Math.round((nowMs - Math.min(earliestPubMs, earliestSeenMs)) / 3600_000)
  );
  const dwellHours = Math.max(
    1,
    Math.round((Math.max(latestSeenMs, nowMs) - earliestSeenMs) / 3600_000)
  );

  // Determine Tier (L1..L4) using realistic UK (~68M) / DE (~84M) search volume & short-window hourly velocity
  let tier: TrendHeatTier = "L4";
  if (
    maxTrafficNum >= 20_000 ||
    (ageHours <= 6 && maxTrafficNum >= 10_000) ||
    (ageHours <= 2 && maxTrafficNum >= 5_000) ||
    (bestGrowthPct !== null && bestGrowthPct >= 200)
  ) {
    tier = "L1";
  } else if (
    maxTrafficNum >= 5_000 ||
    (ageHours <= 3 && maxTrafficNum >= 1_000) ||
    (bestGrowthPct !== null && bestGrowthPct >= 100)
  ) {
    tier = "L2";
  } else if (
    maxTrafficNum >= 2_000 ||
    (ageHours <= 6 && maxTrafficNum >= 500) ||
    (bestGrowthPct !== null && bestGrowthPct >= 40) ||
    dwellHours >= 18
  ) {
    tier = "L3";
  }

  // Always explicitly specify the time window in the growth badge
  const trafficShort = formatTrafficShort(maxTrafficNum);
  const perHour = Math.round(maxTrafficNum / Math.max(1, ageHours));
  const perHourLabel = perHour >= 1000 ? `${(perHour / 1000).toFixed(1)}K/时` : `${perHour}/时`;

  let growthBadge = "";
  if (bestGrowthPct !== null && bestGrowthHours !== null && bestGrowthPct > 0) {
    growthBadge = `近 ${bestGrowthHours} 小时 +${bestGrowthPct}%`;
  } else if (ageHours <= 12) {
    growthBadge = `近 ${ageHours} 小时飙升 · ${trafficShort} (${perHourLabel})`;
  } else if (ageHours <= 72) {
    growthBadge = `近 ${ageHours} 小时上榜 · ${trafficShort}`;
  } else {
    growthBadge = `近 72 小时持续在榜 · ${trafficShort}`;
  }

  // Ranking score: Tier base + traffic magnitude + velocity + special policy/resonance boosts
  const tierBase =
    tier === "L1" ? 4000 : tier === "L2" ? 3000 : tier === "L3" ? 2000 : 1000;
  const policyBoost = isPolicyNews ? 900 : 0; // Highlight & elevate news/policy topics
  const resonanceBoost = isResonance ? 450 : 0;
  const volumeScore = Math.min(800, Math.round(Math.log10(Math.max(100, maxTrafficNum)) * 140));
  const growthScore = bestGrowthPct ? Math.min(500, bestGrowthPct) : Math.max(0, 120 - ageHours * 3);

  return {
    tier,
    growthPct: bestGrowthPct,
    growthWindowHours: bestGrowthHours,
    growthBadge,
    ageHours,
    dwellHours,
    maxTrafficNum,
    scoreWeight: tierBase + policyBoost + resonanceBoost + volumeScore + growthScore,
  };
}

/**
 * Deduplicate and cluster raw UK & DE Google Trends observations within the last 72h.
 */
export function clusterTrendEntries(
  observations: RawTrendObservation[],
  nowMs = Date.now()
): ClusteredTrendTopic[] {
  // Step 1: Deduplicate identical (site + normalized term) before cross-clustering
  const exactDedupMap = new Map<string, RawTrendObservation>();
  for (const obs of observations) {
    if (obs.lastSeenAtMs < nowMs - 72 * 3600_000) continue;
    const key = `${obs.site}:${obs.term.toLowerCase().trim()}`;
    const prev = exactDedupMap.get(key);
    if (!prev) {
      exactDedupMap.set(key, obs);
    } else {
      exactDedupMap.set(key, {
        ...prev,
        zhTerm: prev.zhTerm || obs.zhTerm,
        trafficNum: Math.max(prev.trafficNum, obs.trafficNum),
        approxTraffic:
          obs.trafficNum >= prev.trafficNum ? obs.approxTraffic : prev.approxTraffic,
        firstSeenAtMs: Math.min(prev.firstSeenAtMs, obs.firstSeenAtMs),
        lastSeenAtMs: Math.max(prev.lastSeenAtMs, obs.lastSeenAtMs),
        trafficHistory: [...prev.trafficHistory, ...obs.trafficHistory].slice(-12),
        newsItems: prev.newsItems.length >= obs.newsItems.length ? prev.newsItems : obs.newsItems,
      });
    }
  }

  // Sort largest traffic first so clusters pick the strongest anchor representative
  const cleanList = Array.from(exactDedupMap.values()).sort(
    (a, b) => b.trafficNum - a.trafficNum
  );

  // Step 2: Connected-component clustering for duplicates & related terms
  const clusters: RawTrendObservation[][] = [];
  for (const obs of cleanList) {
    let matchedCluster: RawTrendObservation[] | null = null;
    for (const c of clusters) {
      if (c.some((member) => shouldMergeObservations(member, obs))) {
        matchedCluster = c;
        break;
      }
    }
    if (matchedCluster) {
      matchedCluster.push(obs);
    } else {
      clusters.push([obs]);
    }
  }

  // Step 3: Build structured ClusteredTrendTopic cards
  const topics: ClusteredTrendTopic[] = clusters.map((group) => {
    // Primary representative: highest traffic
    const sorted = [...group].sort((a, b) => b.trafficNum - a.trafficNum);
    const primary = sorted[0];

    const ukItems = sorted.filter((g) => g.site === "UK");
    const deItems = sorted.filter((g) => g.site === "DE");
    const sites: TrendSiteCode[] = [
      ...(ukItems.length > 0 ? (["UK"] as const) : []),
      ...(deItems.length > 0 ? (["DE"] as const) : []),
    ];
    const isUkDeResonance = ukItems.length > 0 && deItems.length > 0;

    // Merge & deduplicate news items across the cluster
    const newsSeen = new Set<string>();
    const mergedNews: TrendNewsItem[] = [];
    for (const obs of sorted) {
      for (const n of obs.newsItems) {
        const key = (n.url || n.title).toLowerCase().trim();
        if (!key || newsSeen.has(key)) continue;
        newsSeen.add(key);
        mergedNews.push(n);
      }
    }

    const policy = detectPolicyNews(
      sorted.map((s) => s.term).join(" "),
      mergedNews.map((n) => n.title)
    );

    const calc = computeTimeBoundGrowthAndTier(
      sorted,
      nowMs,
      policy.isPolicyNews,
      isUkDeResonance
    );

    const ukMax = ukItems.length > 0 ? ukItems[0].trafficNum : 0;
    const deMax = deItems.length > 0 ? deItems[0].trafficNum : 0;
    const ukTrafficLabel = ukMax > 0 ? `UK ${formatTrafficShort(ukMax)}` : "";
    const deTrafficLabel = deMax > 0 ? `DE ${formatTrafficShort(deMax)}` : "";
    const combinedTrafficLabel = [ukTrafficLabel, deTrafficLabel]
      .filter(Boolean)
      .join(" · ");

    const mergedTerms: MergedSubTerm[] = sorted.map((s) => ({
      site: s.site,
      term: s.term,
      zhTerm: s.zhTerm || s.term,
      trafficNum: s.trafficNum,
      approxTraffic: formatTrafficShort(s.trafficNum),
    }));

    const latestPubMs = Math.max(...sorted.map((s) => s.pubDateMs || s.lastSeenAtMs));

    const tierRank =
      calc.tier === "L1" ? 1 : calc.tier === "L2" ? 2 : calc.tier === "L3" ? 3 : 4;

    const entityType = sorted.find((s) => s.entityType)?.entityType;
    const productAngle = sorted.find((s) => s.productAngle)?.productAngle;

    return {
      id: `topic-${primary.site}-${normalizeTrendStem(primary.term).replace(/\s+/g, "-") || primary.id}`,
      primaryTerm: primary.term,
      primaryZhTerm: primary.zhTerm || primary.term,
      ukTerm: ukItems[0]?.term || (primary.site === "UK" ? primary.term : ""),
      deTerm: deItems[0]?.term || (primary.site === "DE" ? primary.term : ""),
      sites,
      isUkDeResonance,
      tier: calc.tier,
      tierLabel: HEAT_TIER_META[calc.tier].label,
      tierRank,
      isPolicyNews: policy.isPolicyNews,
      policyCategory: policy.policyCategory,
      policyReason: policy.policyReason,
      maxTrafficNum: calc.maxTrafficNum,
      ukTrafficLabel,
      deTrafficLabel,
      combinedTrafficLabel: combinedTrafficLabel || formatTrafficShort(calc.maxTrafficNum),
      growthPct: calc.growthPct,
      growthWindowHours: calc.growthWindowHours,
      growthBadge: calc.growthBadge,
      ageHours: calc.ageHours,
      dwellHours: calc.dwellHours,
      latestPubDateIso: new Date(latestPubMs).toISOString(),
      latestPubDateLabel: formatMonthDayTime(latestPubMs),
      mergedTerms,
      mergedCount: mergedTerms.length,
      newsItems: mergedNews.slice(0, 4),
      scoreWeight: calc.scoreWeight,
      entityType,
      productAngle,
    };
  });

  topics.sort((a, b) => b.scoreWeight - a.scoreWeight);
  return topics;
}
