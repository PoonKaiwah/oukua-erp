import { prisma } from "./prisma";
import { buildCardCycleMeta } from "./cycle-meta";
import { fetchTextWithOptionalProxy } from "./proxy-fetch";
import { translateBatchServer } from "./translate-server";
import { filterGoogleTrendCandidates } from "./trends-noise-filter";
import { readTrendsCustomBlocklist } from "./trends-blocklist-server";
import {
  isNonCommercialNoise,
  type RadarCategory,
  type RadarDomainCategory,
  type RadarMarket,
  type RadarTimeWindow,
  type TrendingIdeaCard,
  type TrendingIdeasResponse,
} from "./trending-engine";

const RADAR_CACHE_KEY = "RADAR_FREE_LIVE_CACHE_V1";

function formatDateTime(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function decodeXml(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function classifyDomain(term: string): RadarDomainCategory {
  const s = term.toLowerCase();
  if (
    /kitchen|storage|organi|drawer|shelf|bath|shower|laundry|clean|window|seal|door|home|küche|aufbewahrung|regal|bad|fenster|haushalt|ordnung/.test(
      s
    )
  ) {
    return "HOME_LIVING";
  }
  if (
    /skin|sleep|posture|massage|neck|pillow|fitness|yoga|health|hair|brush|gesundheit|kissen|pflege|massage|schlaf/.test(
      s
    )
  ) {
    return "HEALTH_CARE";
  }
  if (
    /camp|garden|outdoor|bike|car|travel|pet|dog|cat|patio|bbq|garten|auto|hund|katze|fahrrad|reise|balkon/.test(
      s
    )
  ) {
    return "OUTDOOR_TRAVEL";
  }
  if (
    /gift|party|decor|birthday|wedding|easter|christmas|craft|geschenk|deko|party|ostern|weihnachten|bastel/.test(
      s
    )
  ) {
    return "FESTIVAL_SOCIAL";
  }
  return "ENERGY_TECH";
}

function parseTrafficNumber(approxTraffic: string): number {
  const cleaned = approxTraffic.replace(/[,+\s]/g, "").toUpperCase();
  const m = cleaned.match(/(\d+(?:\.\d+)?)([KM])?/);
  if (!m) return 500;
  const n = Number.parseFloat(m[1]);
  if (!Number.isFinite(n)) return 500;
  if (m[2] === "M") return Math.round(n * 1_000_000);
  if (m[2] === "K") return Math.round(n * 1_000);
  return Math.round(n);
}

interface RawFreeTerm {
  site: "UK" | "DE";
  term: string;
  traffic: string;
  trafficNum: number;
  source: "google_rss" | "amazon_suggest";
  categoryHint?: RadarDomainCategory;
  newsTitle?: string;
}

async function fetchGoogleTrendsRssLive(
  geo: "GB" | "DE"
): Promise<RawFreeTerm[]> {
  const url = `https://trends.google.com/trending/rss?geo=${geo}`;
  const res = await fetchTextWithOptionalProxy(
    url,
    {
      Accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
      "Accept-Language": geo === "DE" ? "de-DE,de;q=0.9" : "en-GB,en;q=0.9",
    },
    8000
  );
  if (!res.ok || !res.text || !res.text.includes("<item>")) return [];

  const site: "UK" | "DE" = geo === "DE" ? "DE" : "UK";
  const customBlocklist = await readTrendsCustomBlocklist();
  const rawCandidates: Array<
    RawFreeTerm & { newsTitles: string[]; newsSnippets: string[] }
  > = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(res.text)) !== null) {
    const block = match[1];
    const titleM = block.match(/<title>([\s\S]*?)<\/title>/i);
    const trafficM = block.match(/<ht:approx_traffic>([\s\S]*?)<\/ht:approx_traffic>/i);
    const newsM = block.match(/<ht:news_item_title>([\s\S]*?)<\/ht:news_item_title>/i);
    const snippetM = block.match(/<ht:news_item_snippet>([\s\S]*?)<\/ht:news_item_snippet>/i);
    const term = titleM ? decodeXml(titleM[1]) : "";
    if (!term || isNonCommercialNoise(term)) continue;
    const traffic = trafficM ? decodeXml(trafficM[1]) : "500+";
    const newsTitle = newsM ? decodeXml(newsM[1]) : "";
    const newsSnippet = snippetM ? decodeXml(snippetM[1]) : "";
    rawCandidates.push({
      site,
      term,
      traffic: `${traffic} 实测搜`,
      trafficNum: parseTrafficNumber(traffic),
      source: "google_rss",
      newsTitle,
      newsTitles: newsTitle ? [newsTitle] : [],
      newsSnippets: newsSnippet ? [newsSnippet] : [],
    });
  }
  const filtered = filterGoogleTrendCandidates(rawCandidates, geo, {
    customBlocklist,
  });
  return filtered.kept.slice(0, 12).map(({ newsTitles: _nt, newsSnippets: _ns, ...item }) => {
    void _nt;
    void _ns;
    return item;
  });
}

const AMAZON_CATEGORY_ANCHORS: Array<{
  site: "UK" | "DE";
  prefix: string;
  category: RadarDomainCategory;
}> = [
  { site: "UK", prefix: "kitchen organizer", category: "HOME_LIVING" },
  { site: "UK", prefix: "storage box", category: "HOME_LIVING" },
  { site: "UK", prefix: "garden accessories", category: "OUTDOOR_TRAVEL" },
  { site: "UK", prefix: "dog grooming", category: "OUTDOOR_TRAVEL" },
  { site: "UK", prefix: "desk cable", category: "ENERGY_TECH" },
  { site: "UK", prefix: "sleep pillow", category: "HEALTH_CARE" },
  { site: "UK", prefix: "gift box", category: "FESTIVAL_SOCIAL" },
  { site: "DE", prefix: "küche organizer", category: "HOME_LIVING" },
  { site: "DE", prefix: "aufbewahrungsbox", category: "HOME_LIVING" },
  { site: "DE", prefix: "garten zubehör", category: "OUTDOOR_TRAVEL" },
  { site: "DE", prefix: "kabel organizer", category: "ENERGY_TECH" },
  { site: "DE", prefix: "nackenkissen", category: "HEALTH_CARE" },
  { site: "DE", prefix: "geschenkbox", category: "FESTIVAL_SOCIAL" },
];

async function fetchAmazonSuggestAnchor(anchor: {
  site: "UK" | "DE";
  prefix: string;
  category: RadarDomainCategory;
}): Promise<RawFreeTerm[]> {
  const host =
    anchor.site === "DE" ? "completion.amazon.de" : "completion.amazon.co.uk";
  const mid = anchor.site === "DE" ? "A1PA6795UKMFR9" : "A1F83G8C2ARO7P";
  const url = `https://${host}/api/2017/suggestions?mid=${mid}&alias=aps&prefix=${encodeURIComponent(
    anchor.prefix
  )}`;

  let text = "";
  try {
    const directRes = await fetch(url, {
      method: "GET",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "application/json, text/plain, */*",
      },
      signal: AbortSignal.timeout(4500),
    });
    if (directRes.ok) text = await directRes.text();
  } catch {
    // Fallback to proxy-aware fetch
  }

  if (!text) {
    const res = await fetchTextWithOptionalProxy(
      url,
      { Accept: "application/json, text/plain, */*" },
      5500
    );
    if (res.ok && res.text) text = res.text;
  }

  if (!text) return [];
  try {
    const parsed = JSON.parse(text) as {
      suggestions?: Array<{ value?: string }>;
    };
    return (parsed.suggestions || [])
      .slice(0, 4)
      .map((s, idx) => {
        const val = String(s?.value || "").trim();
        if (!val) return null;
        return {
          site: anchor.site,
          term: val,
          traffic: `Amazon ${anchor.site} 热搜 #${idx + 1}`,
          trafficNum: Math.max(1000, 10000 - idx * 1800),
          source: "amazon_suggest" as const,
          categoryHint: anchor.category,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  } catch {
    return [];
  }
}

async function scrapeAllRealFreeRadarItems(): Promise<{
  fetchedAt: string;
  items: TrendingIdeaCard[];
}> {
  const fetchedAt = formatDateTime();
  const [ukRss, deRss, ...amazonBatches] = await Promise.all([
    fetchGoogleTrendsRssLive("GB"),
    fetchGoogleTrendsRssLive("DE"),
    ...AMAZON_CATEGORY_ANCHORS.map((a) => fetchAmazonSuggestAnchor(a)),
  ]);

  const rawAll: RawFreeTerm[] = [...ukRss, ...deRss, ...amazonBatches.flat()];

  const seen = new Set<string>();
  const deduped: RawFreeTerm[] = [];
  for (const r of rawAll) {
    const key = `${r.site}:${r.term.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(r);
  }

  if (deduped.length === 0) {
    return { fetchedAt, items: [] };
  }

  let translations: Record<string, string> = {};
  try {
    const tr = await translateBatchServer(
      deduped.slice(0, 60).map((d) => ({
        text: d.term,
        lang: d.site === "DE" ? ("de" as const) : ("en" as const),
      })),
      { maxItems: 60 }
    );
    translations = tr.translations;
  } catch {
    // Keep original terms if translation unavailable
  }

  const cards: TrendingIdeaCard[] = deduped.slice(0, 48).map((r, idx) => {
    const zh = translations[r.term] || r.term;
    const isRss = r.source === "google_rss";
    const category = r.categoryHint || classifyDomain(r.term);

    const heatBase = isRss
      ? Math.min(98, Math.max(66, Math.round(62 + Math.log10(Math.max(100, r.trafficNum)) * 7)))
      : Math.min(94, Math.max(70, Math.round(92 - (idx % 6) * 3)));
    const surgePct = isRss
      ? Math.min(480, Math.max(60, Math.round(r.trafficNum / 120)))
      : Math.max(25, 110 - (idx % 5) * 15);

    const ukHeat = r.site === "UK" ? heatBase : Math.max(50, heatBase - 14);
    const deHeat = r.site === "DE" ? heatBase : Math.max(50, heatBase - 14);
    const cycleMeta = buildCardCycleMeta({
      cycleType: "EVERGREEN",
      targetSalesMonths: "全年平稳",
    });

    const ukTerm = r.site === "UK" ? r.term : "";
    const deTerm = r.site === "DE" ? r.term : "";

    return {
      id: `real-${r.source}-${r.site}-${idx}-${r.term.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24)}`,
      term: r.term,
      ukTerm: ukTerm || r.term,
      deTerm: deTerm || r.term,
      zhTitle: zh,
      termIntent: isRss ? "TREND_TOPIC" : "DIRECT_PRODUCT",
      market: r.site,
      category,
      heatIndex: heatBase,
      ukHeatIndex: ukHeat,
      deHeatIndex: deHeat,
      surgePct,
      volumeLabel: r.traffic,
      surgeLabel: isRss ? `实时热搜 +${surgePct}%` : `官方联想词`,
      growthBadge: isRss ? `${r.traffic} · 实时RSS` : `Amazon ${r.site} 官方联想`,
      sourceLabel: isRss
        ? `Google Trends ${r.site} 官方 RSS`
        : `Amazon ${r.site} 官方下拉联想`,
      trendStatus: isRss ? "RISING" : "STEADY",
      peakMonths: "全年平稳",
      cycleType: cycleMeta.cycleType,
      cycleBadge: cycleMeta.cycleBadge,
      targetSalesMonths: "全年平稳",
      latestShipMonth: "随时可发海运",
      daysUntilPeak: null,
      isUrgentShipping: false,
      originType: "free_live",
      originBadge: isRss ? "Google RSS 实测" : "Amazon 官方联想",
      fetchedAt,
      dataFreshness: "live",
      contextNote: r.newsTitle
        ? `实时热点关联新闻：${r.newsTitle}`
        : `实时抓取自 ${
            isRss ? `Google Trends ${r.site} RSS` : `Amazon ${r.site} 官方下拉搜索接口`
          }（抓取于 ${fetchedAt}，0 API 费用）。`,
      recommendedProducts: [
        {
          id: `prod-${idx}`,
          name: zh,
          buyingReason: isRss
            ? `来自 Google Trends ${r.site} 当日真实飙升热词，可验证是否有对应无电无磁周边可切入。`
            : `来自 Amazon ${r.site} 真实买家搜索下拉联想词，代表前台明确购买意图。`,
          sellingPoint: `建议先以 1688 搜同款核算泡重比，再点击「+ 纳入调研」采集前台竞品差评做防比价升级。`,
          ukPriceRange: "待采竞品核价",
          dePriceRange: "待采竞品核价",
          ukSuggestedPrice: 15.99,
          deSuggestedPrice: 17.99,
          ukKeyword: r.site === "UK" ? r.term : "",
          deKeyword: r.site === "DE" ? r.term : "",
        },
      ],
    };
  });

  cards.sort((a, b) => b.heatIndex - a.heatIndex);
  return { fetchedAt, items: cards };
}

interface StoredRadarCache {
  fetchedAt: string;
  items: TrendingIdeaCard[];
}

async function readRadarSqliteCache(): Promise<StoredRadarCache | null> {
  try {
    const row = await prisma.appSetting.findUnique({
      where: { key: RADAR_CACHE_KEY },
    });
    if (!row?.value) return null;
    const parsed = JSON.parse(row.value) as StoredRadarCache;
    if (Array.isArray(parsed.items) && typeof parsed.fetchedAt === "string") {
      return parsed;
    }
  } catch {
    // Ignore parse failure
  }
  return null;
}

async function writeRadarSqliteCache(payload: StoredRadarCache): Promise<void> {
  try {
    await prisma.appSetting.upsert({
      where: { key: RADAR_CACHE_KEY },
      update: { value: JSON.stringify(payload) },
      create: { key: RADAR_CACHE_KEY, value: JSON.stringify(payload) },
    });
  } catch {
    // Ignore write failure
  }
}

export async function getTrendingIdeas(params: {
  market: RadarMarket;
  window: RadarTimeWindow;
  category: RadarCategory;
  forceRefresh?: boolean;
}): Promise<TrendingIdeasResponse> {
  const { market, window, category, forceRefresh = false } = params;

  let snapshot: StoredRadarCache | null = null;
  let freshness: "live" | "cache" | "empty" = "cache";

  if (!forceRefresh) {
    snapshot = await readRadarSqliteCache();
    if (snapshot && snapshot.items.length > 0) {
      freshness = "cache";
    }
  }

  if (!snapshot || snapshot.items.length === 0 || forceRefresh) {
    const live = await scrapeAllRealFreeRadarItems();
    if (live.items.length > 0) {
      snapshot = live;
      freshness = "live";
      await writeRadarSqliteCache(live);
    } else if (!snapshot) {
      return {
        market,
        window,
        category,
        dataSourceMode: "empty",
        dataFreshness: "empty",
        fetchedAt: live.fetchedAt,
        dataSourceSummary:
          "当前暂无本地热词缓存且免费接口暂不可达，请检查网络/代理后点击「立即从免费接口获取真实数据」。",
        updatedAt: new Date().toISOString(),
        items: [],
      };
    }
  }

  const fetchedAt = snapshot.fetchedAt;
  const allItems = snapshot.items.map((item) => ({
    ...item,
    fetchedAt,
    dataFreshness: freshness === "live" ? ("live" as const) : ("cache" as const),
  }));

  const marketFiltered = allItems.filter((it) => {
    if (market === "UK") return it.market === "UK";
    if (market === "DE") return it.market === "DE";
    return true;
  });

  const finalItems =
    category === "ALL"
      ? marketFiltered
      : marketFiltered.filter((it) => it.category === category);

  const summary =
    freshness === "live"
      ? `🟢 实时接口抓取 · 更新于 ${fetchedAt}（来自 Google Trends 英德官方 RSS + Amazon 英德官方下拉联想，共 ${allItems.length} 条真实词条，已写入 SQLite 缓存）`
      : `📦 本地缓存数据 · 抓取于 ${fetchedAt}（直接秒读 SQLite，共 ${allItems.length} 条真实词条，点击右上角「手动更新数据」可刷新）`;

  return {
    market,
    window,
    category,
    dataSourceMode: freshness === "live" ? "google_live" : "sqlite_cache",
    dataFreshness: freshness,
    fetchedAt,
    dataSourceSummary: summary,
    updatedAt: new Date().toISOString(),
    items: finalItems,
  };
}
