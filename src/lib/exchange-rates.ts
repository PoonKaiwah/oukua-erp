import { prisma } from "./prisma";
import {
  fetchTextWithOptionalProxy,
  resolveEffectiveProxyUrl,
} from "./proxy-fetch";

export interface ExchangeRatesResult {
  gbpToCny: number;
  eurToCny: number;
  source: "live" | "cache" | "fallback";
  provider: string;
  updatedAt: string;
  cached: boolean;
  proxyUsed: boolean;
}

const EXCHANGE_CACHE_KEY = "EXCHANGE_RATES_CACHE_V2";
const FALLBACK_GBP_CNY = 9.2;
const FALLBACK_EUR_CNY = 7.8;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours SQLite persistent cache

interface PersistedRatesPayload {
  gbpToCny: number;
  eurToCny: number;
  provider: string;
  updatedAt: string;
  fetchedAtMs: number;
  source: "live" | "fallback";
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function formatDateTime(d = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

async function fetchRateJsonFast(
  url: string,
  timeoutMs = 5000
): Promise<string | null> {
  try {
    const directRes = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (directRes.ok) {
      return await directRes.text();
    }
  } catch {
    // Fall back to proxy-aware fetch
  }
  const proxied = await fetchTextWithOptionalProxy(
    url,
    { Accept: "application/json" },
    timeoutMs + 2000
  );
  return proxied.ok && proxied.text ? proxied.text : null;
}

/**
 * Primary zero-key open-source API: Frankfurter v2 (`https://api.frankfurter.dev/v2/rates?base=GBP&quotes=CNY`).
 * Handles both array format `[{ quote: "CNY", rate: 9.15 }]` and object format `{ rates: { CNY: 9.15 } }`.
 */
async function fetchFrankfurterV2Rate(
  base: "GBP" | "EUR"
): Promise<number | null> {
  const text = await fetchRateJsonFast(
    `https://api.frankfurter.dev/v2/rates?base=${base}&quotes=CNY`,
    5000
  );
  if (!text) return null;
  try {
    const parsed = JSON.parse(text) as
      | Array<{ quote?: string; rate?: number }>
      | { rates?: Record<string, number>; rate?: number };

    let rate: number | undefined;
    if (Array.isArray(parsed)) {
      const hit = parsed.find(
        (r) => String(r?.quote || "").toUpperCase() === "CNY"
      );
      rate = hit?.rate;
    } else if (parsed && typeof parsed === "object") {
      rate = parsed.rates?.CNY ?? parsed.rate;
    }
    if (typeof rate === "number" && Number.isFinite(rate) && rate > 1 && rate < 30) {
      return round2(rate);
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

/**
 * Secondary zero-key open-source fallback: `https://api.exchangerate.fun/latest?base=GBP`.
 */
async function fetchExchangeRateFun(
  base: "GBP" | "EUR"
): Promise<number | null> {
  const text = await fetchRateJsonFast(
    `https://api.exchangerate.fun/latest?base=${base}`,
    5000
  );
  if (!text) return null;
  try {
    const json = JSON.parse(text) as {
      rates?: Record<string, number>;
    };
    const rate = json?.rates?.CNY;
    if (typeof rate === "number" && Number.isFinite(rate) && rate > 1 && rate < 30) {
      return round2(rate);
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

async function readSqliteExchangeCache(): Promise<PersistedRatesPayload | null> {
  try {
    const row = await prisma.appSetting.findUnique({
      where: { key: EXCHANGE_CACHE_KEY },
    });
    if (!row?.value) return null;
    const parsed = JSON.parse(row.value) as PersistedRatesPayload;
    if (
      typeof parsed.gbpToCny === "number" &&
      typeof parsed.eurToCny === "number" &&
      typeof parsed.fetchedAtMs === "number"
    ) {
      return parsed;
    }
  } catch {
    // Ignore cache parse error
  }
  return null;
}

async function writeSqliteExchangeCache(
  payload: PersistedRatesPayload
): Promise<void> {
  try {
    await prisma.appSetting.upsert({
      where: { key: EXCHANGE_CACHE_KEY },
      update: { value: JSON.stringify(payload) },
      create: { key: EXCHANGE_CACHE_KEY, value: JSON.stringify(payload) },
    });
  } catch {
    // Ignore DB write error
  }
}

/**
 * First-empty-DB auto-fetch once -> persisted 12h in SQLite -> subsequent reads served directly from SQLite.
 * Only calls remote free API again when SQLite cache is empty/expired OR `forceRefresh: true` (manual button click).
 */
export async function getUkDeExchangeRates(options?: {
  forceRefresh?: boolean;
}): Promise<ExchangeRatesResult> {
  const now = Date.now();
  const { url: resolvedProxy } = await resolveEffectiveProxyUrl();
  const proxyUsed = Boolean(resolvedProxy);

  if (!options?.forceRefresh) {
    const cached = await readSqliteExchangeCache();
    if (cached && cached.source === "live" && now - cached.fetchedAtMs < CACHE_TTL_MS) {
      return {
        gbpToCny: cached.gbpToCny,
        eurToCny: cached.eurToCny,
        source: "cache",
        provider: cached.provider,
        updatedAt: cached.updatedAt,
        cached: true,
        proxyUsed,
      };
    }
  }

  let provider = "api.frankfurter.dev/v2";
  let [gbpRate, eurRate] = await Promise.all([
    fetchFrankfurterV2Rate("GBP"),
    fetchFrankfurterV2Rate("EUR"),
  ]);

  if (gbpRate === null || eurRate === null) {
    const [funGbp, funEur] = await Promise.all([
      gbpRate === null ? fetchExchangeRateFun("GBP") : Promise.resolve(gbpRate),
      eurRate === null ? fetchExchangeRateFun("EUR") : Promise.resolve(eurRate),
    ]);
    if (gbpRate === null && funGbp !== null) {
      gbpRate = funGbp;
      provider = "api.exchangerate.fun";
    }
    if (eurRate === null && funEur !== null) {
      eurRate = funEur;
      provider = "api.exchangerate.fun";
    }
  }

  const isLive = gbpRate !== null && eurRate !== null;
  const updatedAt = formatDateTime(new Date(now));

  if (isLive) {
    const persisted: PersistedRatesPayload = {
      gbpToCny: gbpRate!,
      eurToCny: eurRate!,
      provider,
      updatedAt,
      fetchedAtMs: now,
      source: "live",
    };
    await writeSqliteExchangeCache(persisted);
    return {
      gbpToCny: persisted.gbpToCny,
      eurToCny: persisted.eurToCny,
      source: "live",
      provider: persisted.provider,
      updatedAt: persisted.updatedAt,
      cached: false,
      proxyUsed,
    };
  }

  // If live refresh failed, still prefer stale SQLite live cache over hardcoded defaults
  const staleCache = await readSqliteExchangeCache();
  if (staleCache && staleCache.source === "live") {
    return {
      gbpToCny: staleCache.gbpToCny,
      eurToCny: staleCache.eurToCny,
      source: "cache",
      provider: staleCache.provider,
      updatedAt: staleCache.updatedAt,
      cached: true,
      proxyUsed,
    };
  }

  return {
    gbpToCny: gbpRate ?? FALLBACK_GBP_CNY,
    eurToCny: eurRate ?? FALLBACK_EUR_CNY,
    source: "fallback",
    provider: "fallback_default",
    updatedAt,
    cached: false,
    proxyUsed,
  };
}
