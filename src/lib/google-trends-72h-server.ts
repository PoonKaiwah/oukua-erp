import { prisma } from "./prisma";
import { fetchTextWithOptionalProxy } from "./proxy-fetch";
import { translateBatchServer } from "./translate-server";
import { invokeConfiguredAiJson } from "./ai-forecast";
import { readTrendsCustomBlocklist } from "./trends-blocklist-server";
import {
  filterGoogleTrendCandidates,
  isCommercialAmazonSuggestions,
  type FilteredOutEntry,
  type TrendEntityType,
} from "./trends-noise-filter";
import {
  clusterTrendEntries,
  detectPolicyNews,
  isIrrelevantEntertainmentOrSports,
  type GoogleTrends72hResponse,
  type RawTrendObservation,
  type TrendNewsItem,
  type TrendSiteCode,
} from "./google-trends-72h";

export const GOOGLE_TRENDS_72H_STORE_KEY = "GOOGLE_TRENDS_72H_STORE_V2";
export const AUTO_FETCH_INTERVAL_MS = 12 * 60 * 60 * 1000; // Fixed 12 hours
export const RETENTION_WINDOW_MS = 72 * 60 * 60 * 1000; // Last 3 days (72h)

export interface PersistedGoogleTrends72hStore {
  lastFetchedAtMs: number;
  lastFetchedAt: string; // YYYY-MM-DD HH:mm (local server time)
  observations: RawTrendObservation[];
  filteredOut: FilteredOutEntry[];
  aiQualified?: boolean;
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
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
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
    const snippet = extractSingleTag(sub, "ht:news_item_snippet");
    const url = extractSingleTag(sub, "ht:news_item_url");
    const source = extractSingleTag(sub, "ht:news_item_source");
    if (title) {
      items.push({
        title,
        snippet: snippet || undefined,
        url: url || undefined,
        source: source || undefined,
      });
    }
    if (items.length >= 3) break;
  }

  // Fallback if tags appear without <ht:news_item> wrapper
  if (items.length === 0) {
    const title = extractSingleTag(block, "ht:news_item_title");
    const snippet = extractSingleTag(block, "ht:news_item_snippet");
    const url = extractSingleTag(block, "ht:news_item_url");
    const source = extractSingleTag(block, "ht:news_item_source");
    if (title) {
      items.push({
        title,
        snippet: snippet || undefined,
        url: url || undefined,
        source: source || undefined,
      });
    }
  }

  return items;
}

function dedupeFilteredOut(entries: FilteredOutEntry[]): FilteredOutEntry[] {
  const seen = new Set<string>();
  const out: FilteredOutEntry[] = [];
  for (const e of entries) {
    const key = `${e.site || "ALL"}:${e.term.toLowerCase().trim()}`;
    if (!e.term || seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out.slice(0, 120);
}

async function fetchGoogleTrendsRssFeedRaw(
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

/**
 * L2: Free Amazon UK/DE autocomplete check (zero paid API).
 */
async function fetchFreeAmazonAutocomplete(
  term: string,
  site: TrendSiteCode
): Promise<string[]> {
  const host = site === "DE" ? "completion.amazon.de" : "completion.amazon.co.uk";
  const mid = site === "DE" ? "A1PA6795UKMFR9" : "A1F83G8C2ARO7P";
  const url = `https://${host}/api/2017/suggestions?mid=${mid}&alias=aps&prefix=${encodeURIComponent(
    term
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
      signal: AbortSignal.timeout(3500),
    });
    if (directRes.ok) text = await directRes.text();
  } catch {
    // Fallback to optional proxy
  }

  if (!text) {
    const res = await fetchTextWithOptionalProxy(
      url,
      { Accept: "application/json, text/plain, */*" },
      4000
    );
    if (res.ok && res.text) text = res.text;
  }

  if (!text) return [];
  try {
    const parsed = JSON.parse(text) as {
      suggestions?: Array<{ value?: string }>;
    };
    return (parsed.suggestions || [])
      .map((s) => String(s?.value || "").trim())
      .filter(Boolean)
      .slice(0, 10);
  } catch {
    return [];
  }
}

async function runL2AmazonFilter(
  candidates: RawTrendObservation[]
): Promise<{ kept: RawTrendObservation[]; filteredOut: FilteredOutEntry[] }> {
  const kept: RawTrendObservation[] = [];
  const filteredOut: FilteredOutEntry[] = [];
  const BATCH_SIZE = 6;

  for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
    const batch = candidates.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async (obs) => {
        // Policy / energy / extreme weather signals are evaluated on demand/event merit, not just autocomplete
        const policy = detectPolicyNews(
          obs.term,
          obs.newsItems.map((n) => n.title)
        );
        if (policy.isPolicyNews) {
          return { obs, ok: true, reason: "" };
        }
        const suggestions = await fetchFreeAmazonAutocomplete(obs.term, obs.site);
        const check = isCommercialAmazonSuggestions(suggestions);
        return { obs, ok: check.isCommercial, reason: check.reason };
      })
    );

    for (const r of results) {
      if (r.ok) {
        kept.push(r.obs);
      } else {
        filteredOut.push({
          term: r.obs.term,
          site: r.obs.site,
          reason: r.reason,
          layer: "L2_AMAZON",
          entityType: "SPORTS_MEDIA",
        });
      }
    }
  }

  return { kept, filteredOut };
}

function normalizeEntityType(raw: unknown): TrendEntityType {
  const s = String(raw || "").toUpperCase().trim();
  if (
    s === "PERSON" ||
    s === "GEO_POLITICS" ||
    s === "SPORTS_MEDIA" ||
    s === "PHYSICAL_PRODUCT" ||
    s === "EVENT_NEED"
  ) {
    return s;
  }
  return "GEO_POLITICS";
}

/**
 * L3: Single-call piggyback Gemini batch qualification (0 extra API calls beyond the 12h refresh).
 * Strictly keeps only `productable === true` AND `entityType` in `["PHYSICAL_PRODUCT", "EVENT_NEED"]`.
 * Gracefully degrades to L1+L2 when AI is unconfigured, locked by costSafeLock, or unreachable.
 */
async function runL3PiggybackAiQualification(
  items: RawTrendObservation[],
  allowManualTrigger: boolean
): Promise<{
  kept: RawTrendObservation[];
  filteredOut: FilteredOutEntry[];
  aiQualified: boolean;
}> {
  if (items.length === 0) {
    return { kept: items, filteredOut: [], aiQualified: false };
  }

  const batchSlice = items.slice(0, 40);
  const overflow = items.slice(40);

  const lines = batchSlice
    .map((obs, idx) => {
      const n0 = obs.newsItems[0];
      const newsText = n0
        ? ` | 新闻: ${n0.title.slice(0, 80)}${
            n0.snippet ? ` — ${n0.snippet.slice(0, 80)}` : ""
          }`
        : "";
      return `[${idx}] (${obs.site}) ${obs.term} | 热度 ${obs.approxTraffic}${newsText}`;
    })
    .join("\n");

  const prompt = `你是亚马逊英国站（UK）与德国站（DE）1688 跨境选品审核专家。
以下是经过规则初筛后的 Google 72 小时热搜候选词列表：
${lines}

请逐条同时完成「准确中文翻译 + 实体类型定性 + 是否可落地 1688 实体选品」审核：
- 严格区分实体类型 entityType（五选一）：
  1. "PERSON"：任何自然人名、明星、球星、网红、政要、皇室成员、主教练或个人八卦；
  2. "GEO_POLITICS"：泛国家/城市名、单纯选举/外交/战争/治安案件或无实体货品切入点的泛政经词；
  3. "SPORTS_MEDIA"：体育赛事、俱乐部、影视剧集、综艺、音乐歌曲、游戏纯攻略或纯书籍/周边IP；
  4. "PHYSICAL_PRODUCT"：直接对应具体实体商品、家居/户外/数码/汽配/宠物/个护/工具消费品或实体品牌配件；
  5. "EVENT_NEED"：能明确触发实体商品刚需爆发的政策法规、能源电价、极端天气、产品召回或民生痛点事件。
- 仅当该词能在 1688 找到对应可售实体商品/替代品/防护品时，将 productable 设为 true，并给出一句具体切入角度 productAngle（12-32字中文）；否则 productable 设为 false，productAngle 留空字符串。

严格返回纯 JSON（不要 markdown 说明）：
{
  "items": [
    {
      "index": 0,
      "zhTerm": "中文释义",
      "entityType": "PHYSICAL_PRODUCT",
      "productable": true,
      "productAngle": "可在 1688 切入的具体实体商品方向"
    }
  ]
}`;

  const aiRes = await invokeConfiguredAiJson<{
    items?: Array<{
      index?: number;
      zhTerm?: string;
      entityType?: string;
      productable?: boolean;
      productAngle?: string;
    }>;
  }>(prompt, {
    timeoutMs: 32000,
    taskProfile: "fast",
    featureName: "72h 热搜批量定性与翻译",
    manualTrigger: allowManualTrigger,
  });

  if (!aiRes.ok || !Array.isArray(aiRes.data?.items) || aiRes.data.items.length === 0) {
    return { kept: items, filteredOut: [], aiQualified: false };
  }

  const byIdx = new Map<
    number,
    {
      zhTerm: string;
      entityType: TrendEntityType;
      productable: boolean;
      productAngle: string;
    }
  >();

  for (const row of aiRes.data.items) {
    const idx = Number(row?.index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= batchSlice.length) continue;
    byIdx.set(idx, {
      zhTerm: String(row?.zhTerm || "").trim(),
      entityType: normalizeEntityType(row?.entityType),
      productable: Boolean(row?.productable),
      productAngle: String(row?.productAngle || "").trim(),
    });
  }

  const kept: RawTrendObservation[] = [];
  const filteredOut: FilteredOutEntry[] = [];

  batchSlice.forEach((obs, idx) => {
    const verdict = byIdx.get(idx);
    if (!verdict) {
      kept.push(obs);
      return;
    }
    const isAllowedEntity =
      verdict.entityType === "PHYSICAL_PRODUCT" ||
      verdict.entityType === "EVENT_NEED";

    if (verdict.productable && isAllowedEntity) {
      kept.push({
        ...obs,
        zhTerm: verdict.zhTerm || obs.zhTerm,
        entityType: verdict.entityType,
        productable: true,
        productAngle: verdict.productAngle || obs.productAngle,
      });
    } else {
      const labelMap: Record<TrendEntityType, string> = {
        PERSON: "人物/明星/政要/球星",
        GEO_POLITICS: "泛地名或纯政经新闻",
        SPORTS_MEDIA: "体育赛事/影视娱乐",
        PHYSICAL_PRODUCT: "非 1688 可落地实体商品",
        EVENT_NEED: "无明确商品转化的事件词",
      };
      filteredOut.push({
        term: obs.term,
        site: obs.site,
        reason: `AI 定性拦截：${labelMap[verdict.entityType]}（${verdict.entityType}，无法落地 1688 选品）`,
        layer: "L3_AI",
        entityType: verdict.entityType,
      });
    }
  });

  return {
    kept: [...kept, ...overflow],
    filteredOut,
    aiQualified: true,
  };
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
      return {
        ...parsed,
        filteredOut: Array.isArray(parsed.filteredOut) ? parsed.filteredOut : [],
      };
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
  nowMs = Date.now(),
  opts?: { allowManualAi?: boolean }
): Promise<PersistedGoogleTrends72hStore> {
  const [ukRaw, deRaw, customBlocklist] = await Promise.all([
    fetchGoogleTrendsRssFeedRaw("GB", nowMs),
    fetchGoogleTrendsRssFeedRaw("DE", nowMs),
    readTrendsCustomBlocklist(),
  ]);

  const allFilteredOut: FilteredOutEntry[] = [];

  // Layer 1: Deterministic rules + RSS news title/snippet person sniper + custom blocklist
  const ukL1 = filterGoogleTrendCandidates(
    ukRaw.map((obs) => ({
      ...obs,
      newsTitles: obs.newsItems.map((n) => n.title),
      newsSnippets: obs.newsItems.map((n) => n.snippet || "").filter(Boolean),
    })),
    "GB",
    { customBlocklist }
  );
  const deL1 = filterGoogleTrendCandidates(
    deRaw.map((obs) => ({
      ...obs,
      newsTitles: obs.newsItems.map((n) => n.title),
      newsSnippets: obs.newsItems.map((n) => n.snippet || "").filter(Boolean),
    })),
    "DE",
    { customBlocklist }
  );
  allFilteredOut.push(...ukL1.filteredOut, ...deL1.filteredOut);

  const l1Kept: RawTrendObservation[] = [...ukL1.kept, ...deL1.kept].map(
    ({ newsTitles: _nt, newsSnippets: _ns, ...obs }) => {
      void _nt;
      void _ns;
      return obs;
    }
  );

  // Also apply legacy safety net for anything slipping through
  const l1Safe: RawTrendObservation[] = [];
  for (const obs of l1Kept) {
    if (
      isIrrelevantEntertainmentOrSports(
        obs.term,
        obs.newsItems.map((n) => n.title)
      )
    ) {
      allFilteredOut.push({
        term: obs.term,
        site: obs.site,
        reason: "命中历史娱乐/赛事/纯八卦黑名单规则",
        layer: "L1_RULE",
        entityType: "SPORTS_MEDIA",
      });
    } else {
      l1Safe.push(obs);
    }
  }

  // Layer 2: Free Amazon UK/DE autocomplete commercial intent check
  const l2Result = await runL2AmazonFilter(l1Safe);
  allFilteredOut.push(...l2Result.filteredOut);

  // Layer 3: Single-call piggyback Gemini batch qualification (gracefully degrades to L1+L2 if unconfigured/locked)
  const l3Result = await runL3PiggybackAiQualification(
    l2Result.kept,
    Boolean(opts?.allowManualAi)
  );
  allFilteredOut.push(...l3Result.filteredOut);

  const incoming = l3Result.kept;

  // If remote RSS temporarily failed completely, preserve existing non-expired observations
  if (
    ukRaw.length === 0 &&
    deRaw.length === 0 &&
    existingStore &&
    existingStore.observations.length > 0
  ) {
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
  const existingUnexpired = (existingStore?.observations ?? []).filter(
    (prev) => nowMs - Math.max(prev.lastSeenAtMs, prev.pubDateMs) <= RETENTION_WINDOW_MS
  );
  const existingL1 = filterGoogleTrendCandidates(
    existingUnexpired.map((obs) => ({
      ...obs,
      newsTitles: obs.newsItems.map((n) => n.title),
      newsSnippets: obs.newsItems.map((n) => n.snippet || "").filter(Boolean),
    })),
    "GB",
    { customBlocklist }
  );
  allFilteredOut.push(...existingL1.filteredOut);

  for (const prevWrap of existingL1.kept) {
    const { newsTitles: _nt, newsSnippets: _ns, ...prev } = prevWrap;
    void _nt;
    void _ns;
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
      if (
        !lastPoint ||
        nowMs - lastPoint.ts >= 60 * 60 * 1000 ||
        obs.trafficNum !== lastPoint.trafficNum
      ) {
        nextHistory.push({ ts: nowMs, trafficNum: obs.trafficNum });
      }
      mergedMap.set(key, {
        ...prev,
        zhTerm: obs.zhTerm || prev.zhTerm,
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
        entityType: obs.entityType || prev.entityType,
        productable: obs.productable ?? prev.productable,
        productAngle: obs.productAngle || prev.productAngle,
      });
    }
  }

  const mergedList = Array.from(mergedMap.values());

  // Zero-cost 3-layer batch translation for any primary terms + first news headline not translated yet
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
    filteredOut: dedupeFilteredOut([
      ...allFilteredOut,
      ...(existingStore?.filteredOut ?? []),
    ]),
    aiQualified: l3Result.aiQualified || existingStore?.aiQualified || false,
  };

  if (ukRaw.length > 0 || deRaw.length > 0 || mergedList.length > 0) {
    await writeGoogleTrends72hStore(nextStore);
  }

  return nextStore;
}

/**
 * Main entrypoint for Homepage Google 72h Trends Dashboard:
 * - First empty-DB visit OR elapsed >= 12 hours -> automatically fetches live Google Trends UK & DE RSS once.
 * - < 12 hours since last fetch (and not forceRefresh) -> serves instantly from SQLite cache while still enforcing live customBlocklist.
 */
export async function getGoogleTrends72hFeed(opts?: {
  forceRefresh?: boolean;
  nowMs?: number;
}): Promise<GoogleTrends72hResponse> {
  const nowMs = opts?.nowMs ?? Date.now();
  const forceRefresh = Boolean(opts?.forceRefresh);

  let store = await readGoogleTrends72hStore();
  const isFirstEmpty = !store || (store.observations.length === 0 && store.filteredOut.length === 0);
  const isDue12h =
    !store || nowMs - store.lastFetchedAtMs >= AUTO_FETCH_INTERVAL_MS;

  let autoRefreshedNow = false;
  let freshness: "live" | "cache" | "empty" = "cache";

  if (forceRefresh || isFirstEmpty || isDue12h) {
    if (!globalFor72h.__erpGoogleTrends72hInFlight) {
      globalFor72h.__erpGoogleTrends72hInFlight = performLive72hFetchAndMerge(
        store,
        nowMs,
        { allowManualAi: forceRefresh }
      ).finally(() => {
        globalFor72h.__erpGoogleTrends72hInFlight = undefined;
      });
    }
    store = await globalFor72h.__erpGoogleTrends72hInFlight;
    if (store.lastFetchedAtMs === nowMs) {
      freshness = store.observations.length > 0 ? "live" : "empty";
      autoRefreshedNow = true;
    } else if (store.observations.length === 0) {
      freshness = "empty";
    }
  }

  const customBlocklist = await readTrendsCustomBlocklist();

  // Always enforce live L1 rules & latest customBlocklist on cached reads too
  const activeRaw = (store?.observations ?? []).filter(
    (o) => nowMs - Math.max(o.lastSeenAtMs, o.pubDateMs) <= RETENTION_WINDOW_MS
  );
  const liveL1 = filterGoogleTrendCandidates(
    activeRaw.map((obs) => ({
      ...obs,
      newsTitles: obs.newsItems.map((n) => n.title),
      newsSnippets: obs.newsItems.map((n) => n.snippet || "").filter(Boolean),
    })),
    "GB",
    { customBlocklist }
  );

  const activeObs: RawTrendObservation[] = liveL1.kept
    .map(({ newsTitles: _nt, newsSnippets: _ns, ...obs }) => {
      void _nt;
      void _ns;
      return obs;
    })
    .filter(
      (o) =>
        !isIrrelevantEntertainmentOrSports(
          o.term,
          o.newsItems.map((n) => n.title)
        )
    );

  const combinedFilteredOut = dedupeFilteredOut([
    ...liveL1.filteredOut,
    ...(store?.filteredOut ?? []),
  ]);

  if (activeObs.length === 0) {
    freshness = "empty";
  }

  const topics = clusterTrendEntries(activeObs, nowMs);
  const lastFetchedAtMs = store?.lastFetchedAtMs || nowMs;
  const nextAutoFetchAtMs = lastFetchedAtMs + AUTO_FETCH_INTERVAL_MS;

  const l1Count = combinedFilteredOut.filter(
    (f) => f.layer === "L1_RULE" || f.layer === "L1_CONTEXT"
  ).length;
  const l2Count = combinedFilteredOut.filter((f) => f.layer === "L2_AMAZON").length;
  const l3Count = combinedFilteredOut.filter((f) => f.layer === "L3_AI").length;
  const customCount = combinedFilteredOut.filter(
    (f) => f.layer === "CUSTOM_BLOCKLIST"
  ).length;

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
      filteredNonProductCount: combinedFilteredOut.length,
      policyCount: topics.filter((t) => t.isPolicyNews).length,
      resonanceCount: topics.filter((t) => t.isUkDeResonance).length,
      ukCount: topics.filter((t) => t.sites.includes("UK")).length,
      deCount: topics.filter((t) => t.sites.includes("DE")).length,
      l1Count: topics.filter((t) => t.tier === "L1").length,
      l2Count: topics.filter((t) => t.tier === "L2").length,
      l3Count: topics.filter((t) => t.tier === "L3").length,
      l4Count: topics.filter((t) => t.tier === "L4").length,
    },
    filterSummary: {
      totalFiltered: combinedFilteredOut.length,
      l1Count,
      l2Count,
      l3Count,
      customCount,
      aiQualified: Boolean(store?.aiQualified),
    },
    filteredOut: combinedFilteredOut,
    customBlocklist,
    topics,
  };
}
