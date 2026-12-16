import { prisma } from "./prisma";
import { fetchTextWithOptionalProxy } from "./proxy-fetch";
import { translateBatchServer } from "./translate-server";
import {
  clusterTrendEntries,
  isIrrelevantEntertainmentOrSports,
  type GoogleTrends72hResponse,
  type RawTrendObservation,
  type TrendNewsItem,
  type TrendSiteCode,
} from "./google-trends-72h";

export const GOOGLE_TRENDS_72H_STORE_KEY = "GOOGLE_TRENDS_72H_STORE_V1";
export const AUTO_FETCH_INTERVAL_MS = 12 * 60 * 60 * 1000; // Fixed 12 hours
export const RETENTION_WINDOW_MS = 72 * 60 * 60 * 1000; // Last 3 days (72h)

export interface PersistedGoogleTrends72hStore {
  lastFetchedAtMs: number;
  lastFetchedAt: string; // YYYY-MM-DD HH:mm (local server time)
  observations: RawTrendObservation[];
}

const globalFor72h = globalThis as unknown as {
  __erpGoogleTrends72hInFlight?: Promise<PersistedGoogleTrends72hStore>;
};

export function formatLocalDateTime(ms = Date.now()): string {
  const d = new Date(ms);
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

function extractSingleTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return m ? decodeXml(m[1]) : "";
}

function parseApproxTrafficNumber(approxTraffic: string): number {
  const cleaned = approxTraffic.replace(/[,+\s]/g, "").toUpperCase();
  const m = cleaned.match(/(\d+(?:\.\d+)?)([KM])?/);
  if (!m) return 500;
  const n = Number.parseFloat(m[1]);
  if (!Number.isFinite(n)) return 500;
  if (m[2] === "M") return Math.round(n * 1_000_000);
  if (m[2] === "K") return Math.round(n * 1_000);
  return Math.round(n);
}

function parseRssNewsItems(block: string): TrendNewsItem[] {
  const items: TrendNewsItem[] = [];
  const newsBlockRegex = /<ht:news_item>([\s\S]*?)<\/ht:news_item>/gi;
  let m: RegExpExecArray | null;
  while ((m = newsBlockRegex.exec(block)) !== null) {
    const sub = m[1];
    const title = extractSingleTag(sub, "ht:news_item_title");
    const url = extractSingleTag(sub, "ht:news_item_url");
    const source = extractSingleTag(sub, "ht:news_item_source");
    if (title) {
      items.push({ title, url: url || undefined, source: source || undefined });
    }
    if (items.length >= 3) break;
  }

  // Fallback if tags appear without <ht:news_item> wrapper
  if (items.length === 0) {
    const title = extractSingleTag(block, "ht:news_item_title");
    const url = extractSingleTag(block, "ht:news_item_url");
    const source = extractSingleTag(block, "ht:news_item_source");
    if (title) {
      items.push({ title, url: url || undefined, source: source || undefined });
    }
  }

  return items;
}

async function fetchGoogleTrendsRssFeed(
  geo: "GB" | "DE",
  nowMs: number
): Promise<RawTrendObservation[]> {
  const site: TrendSiteCode = geo === "DE" ? "DE" : "UK";
  const url = `https://trends.google.com/trending/rss?geo=${geo}`;
  const res = await fetchTextWithOptionalProxy(
    url,
    {
      Accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
      "Accept-Language": geo === "DE" ? "de-DE,de;q=0.9" : "en-GB,en;q=0.9",
    },
    16000
  );
  if (!res.ok || !res.text || !res.text.includes("<item>")) {
    return [];
  }

  const out: RawTrendObservation[] = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(res.text)) !== null) {
    const block = match[1];
    const term = extractSingleTag(block, "title");
    if (!term) continue;

    const approxTraffic = extractSingleTag(block, "ht:approx_traffic") || "500+";
    const pubDateStr = extractSingleTag(block, "pubDate");
    const parsedPub = pubDateStr ? Date.parse(pubDateStr) : NaN;
    const pubDateMs = Number.isFinite(parsedPub) ? parsedPub : nowMs;
    const newsItems = parseRssNewsItems(block);

    // Keep strictly within the past 72 hours (3 days)
    if (nowMs - pubDateMs > RETENTION_WINDOW_MS) {
      continue;
    }

    // Filter irrelevant sports matches / celebrity gossip / reality TV / lottery
    if (
      isIrrelevantEntertainmentOrSports(
        term,
        newsItems.map((n) => n.title)
      )
    ) {
      continue;
    }

    const trafficNum = parseApproxTrafficNumber(approxTraffic);
    out.push({
      id: `${site}-${term.toLowerCase().trim()}`,
      site,
      term,
      zhTerm: "",
      approxTraffic,
      trafficNum,
      pubDateMs,
      pubDateIso: new Date(pubDateMs).toISOString(),
      firstSeenAtMs: pubDateMs,
      lastSeenAtMs: nowMs,
      trafficHistory: [{ ts: nowMs, trafficNum }],
      newsItems,
    });
  }

  return out;
}

export async function readGoogleTrends72hStore(): Promise<PersistedGoogleTrends72hStore | null> {
  try {
    const row = await prisma.appSetting.findUnique({
      where: { key: GOOGLE_TRENDS_72H_STORE_KEY },
    });
    if (!row?.value) return null;
    const parsed = JSON.parse(row.value) as PersistedGoogleTrends72hStore;
    if (
      typeof parsed.lastFetchedAtMs === "number" &&
      Array.isArray(parsed.observations)
    ) {
      return parsed;
    }
  } catch {
    // Ignore parse failure
  }
  return null;
}

export async function writeGoogleTrends72hStore(
  store: PersistedGoogleTrends72hStore
): Promise<void> {
  try {
    await prisma.appSetting.upsert({
      where: { key: GOOGLE_TRENDS_72H_STORE_KEY },
      update: { value: JSON.stringify(store) },
      create: {
        key: GOOGLE_TRENDS_72H_STORE_KEY,
        value: JSON.stringify(store),
      },
    });
  } catch {
    // Ignore DB persistence failure
  }
}

async function performLive72hFetchAndMerge(
  existingStore: PersistedGoogleTrends72hStore | null,
  nowMs = Date.now()
): Promise<PersistedGoogleTrends72hStore> {
  const [ukList, deList] = await Promise.all([
    fetchGoogleTrendsRssFeed("GB", nowMs),
    fetchGoogleTrendsRssFeed("DE", nowMs),
  ]);
  const incoming = [...ukList, ...deList];

  // If remote RSS temporarily failed, preserve existing non-expired observations
  if (incoming.length === 0 && existingStore && existingStore.observations.length > 0) {
    const retained = existingStore.observations.filter(
      (o) => nowMs - Math.max(o.lastSeenAtMs, o.pubDateMs) <= RETENTION_WINDOW_MS
    );
    return {
      ...existingStore,
      observations: retained,
    };
  }

  // Merge new snapshot into 72-hour rolling observation store so 12h/24h/48h velocity can be computed accurately
  const mergedMap = new Map<string, RawTrendObservation>();
  for (const prev of existingStore?.observations ?? []) {
    if (nowMs - Math.max(prev.lastSeenAtMs, prev.pubDateMs) > RETENTION_WINDOW_MS) {
      continue;
    }
    if (
      isIrrelevantEntertainmentOrSports(
        prev.term,
        prev.newsItems.map((n) => n.title)
      )
    ) {
      continue;
    }
    const key = `${prev.site}:${prev.term.toLowerCase().trim()}`;
    mergedMap.set(key, prev);
  }

  for (const obs of incoming) {
    const key = `${obs.site}:${obs.term.toLowerCase().trim()}`;
    const prev = mergedMap.get(key);
    if (!prev) {
      mergedMap.set(key, obs);
    } else {
      const nextHistory = [...prev.trafficHistory];
      const lastPoint = nextHistory[nextHistory.length - 1];
      if (!lastPoint || nowMs - lastPoint.ts >= 60 * 60 * 1000 || obs.trafficNum !== lastPoint.trafficNum) {
        nextHistory.push({ ts: nowMs, trafficNum: obs.trafficNum });
      }
      mergedMap.set(key, {
        ...prev,
        approxTraffic:
          obs.trafficNum >= prev.trafficNum ? obs.approxTraffic : prev.approxTraffic,
        trafficNum: Math.max(prev.trafficNum, obs.trafficNum),
        pubDateMs: Math.max(prev.pubDateMs, obs.pubDateMs),
        pubDateIso:
          obs.pubDateMs >= prev.pubDateMs ? obs.pubDateIso : prev.pubDateIso,
        firstSeenAtMs: Math.min(prev.firstSeenAtMs, obs.firstSeenAtMs),
        lastSeenAtMs: nowMs,
        trafficHistory: nextHistory.slice(-14),
        newsItems: obs.newsItems.length > 0 ? obs.newsItems : prev.newsItems,
      });
    }
  }

  const mergedList = Array.from(mergedMap.values());

  // Zero-cost 3-layer batch translation for primary terms + first news headline
  const toTranslate: Array<{ text: string; lang: "en" | "de" }> = [];
  for (const item of mergedList) {
    const lang = item.site === "DE" ? ("de" as const) : ("en" as const);
    if (!item.zhTerm) {
      toTranslate.push({ text: item.term, lang });
    }
    const headline = item.newsItems[0];
    if (headline && !headline.zhTitle) {
      toTranslate.push({ text: headline.title, lang });
    }
  }

  if (toTranslate.length > 0) {
    try {
      const tr = await translateBatchServer(toTranslate, { maxItems: 140 });
      for (const item of mergedList) {
        if (!item.zhTerm) {
          item.zhTerm = tr.translations[item.term] || item.term;
        }
        if (item.newsItems[0] && !item.newsItems[0].zhTitle) {
          item.newsItems[0].zhTitle =
            tr.translations[item.newsItems[0].title] || item.newsItems[0].title;
        }
      }
    } catch {
      // Non-fatal: keep English/German text if translator fails
    }
  }

  const nextStore: PersistedGoogleTrends72hStore = {
    lastFetchedAtMs: nowMs,
    lastFetchedAt: formatLocalDateTime(nowMs),
    observations: mergedList,
  };

  if (mergedList.length > 0) {
    await writeGoogleTrends72hStore(nextStore);
  }

  return nextStore;
}

/**
 * Main entrypoint for Homepage Google 72h Trends Dashboard:
 * - First empty-DB visit OR elapsed >= 12 hours -> automatically fetches live Google Trends UK & DE RSS once.
 * - < 12 hours since last fetch (and not forceRefresh) -> serves instantly from SQLite cache.
 */
export async function getGoogleTrends72hFeed(opts?: {
  forceRefresh?: boolean;
  nowMs?: number;
}): Promise<GoogleTrends72hResponse> {
  const nowMs = opts?.nowMs ?? Date.now();
  const forceRefresh = Boolean(opts?.forceRefresh);

  let store = await readGoogleTrends72hStore();
  const isFirstEmpty = !store || store.observations.length === 0;
  const isDue12h =
    !store || nowMs - store.lastFetchedAtMs >= AUTO_FETCH_INTERVAL_MS;

  let autoRefreshedNow = false;
  let freshness: "live" | "cache" | "empty" = "cache";

  if (forceRefresh || isFirstEmpty || isDue12h) {
    if (!globalFor72h.__erpGoogleTrends72hInFlight) {
      globalFor72h.__erpGoogleTrends72hInFlight = performLive72hFetchAndMerge(
        store,
        nowMs
      ).finally(() => {
        globalFor72h.__erpGoogleTrends72hInFlight = undefined;
      });
    }
    store = await globalFor72h.__erpGoogleTrends72hInFlight;
    if (store.observations.length > 0 && store.lastFetchedAtMs === nowMs) {
      freshness = "live";
      autoRefreshedNow = true;
    } else if (store.observations.length === 0) {
      freshness = "empty";
    }
  }

  const activeRaw = (store?.observations ?? []).filter(
    (o) => nowMs - Math.max(o.lastSeenAtMs, o.pubDateMs) <= RETENTION_WINDOW_MS
  );
  const activeObs = activeRaw.filter(
    (o) =>
      !isIrrelevantEntertainmentOrSports(
        o.term,
        o.newsItems.map((n) => n.title)
      )
  );
  const filteredNonProductCount = Math.max(0, activeRaw.length - activeObs.length);

  if (activeObs.length === 0) {
    freshness = "empty";
  }

  const topics = clusterTrendEntries(activeObs, nowMs);
  const lastFetchedAtMs = store?.lastFetchedAtMs || nowMs;
  const nextAutoFetchAtMs = lastFetchedAtMs + AUTO_FETCH_INTERVAL_MS;

  return {
    lastFetchedAtMs,
    lastFetchedAt: store?.lastFetchedAt || formatLocalDateTime(lastFetchedAtMs),
    nextAutoFetchAtMs,
    nextAutoFetchAt: formatLocalDateTime(nextAutoFetchAtMs),
    msUntilNextAutoFetch: Math.max(0, nextAutoFetchAtMs - nowMs),
    autoRefreshIntervalHours: 12,
    retentionHours: 72,
    dataFreshness: freshness,
    autoRefreshedNow,
    counts: {
      totalTopics: topics.length,
      rawMergedCount: activeObs.length,
      filteredNonProductCount,
      policyCount: topics.filter((t) => t.isPolicyNews).length,
      resonanceCount: topics.filter((t) => t.isUkDeResonance).length,
      ukCount: topics.filter((t) => t.sites.includes("UK")).length,
      deCount: topics.filter((t) => t.sites.includes("DE")).length,
      l1Count: topics.filter((t) => t.tier === "L1").length,
      l2Count: topics.filter((t) => t.tier === "L2").length,
      l3Count: topics.filter((t) => t.tier === "L3").length,
      l4Count: topics.filter((t) => t.tier === "L4").length,
    },
    topics,
  };
}
