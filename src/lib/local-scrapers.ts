import { prisma } from "./prisma";

export const LOCAL_SCRAPER_SETTING_KEYS = {
  ENABLED: "LOCAL_SCRAPERS_ENABLED",
  AMAZON_URL: "LOCAL_AMAZON_SCRAPER_URL",
  GOOGLE_URL: "LOCAL_GOOGLE_SCRAPER_URL",
} as const;

export const DEFAULT_LOCAL_AMAZON_URL = "http://localhost:8001";
export const DEFAULT_LOCAL_GOOGLE_URL = "http://localhost:8002";
export const LOCAL_SCRAPER_TIMEOUT_MS = 5000;

export interface LocalScrapersConfig {
  enabled: boolean;
  amazonUrl: string;
  googleUrl: string;
}

export function normalizeLocalServiceUrl(
  raw: string | null | undefined,
  fallback: string
): string {
  const s = String(raw || "").trim();
  if (!s) return fallback;
  const withScheme = /^https?:\/\//i.test(s) ? s : `http://${s}`;
  try {
    const u = new URL(withScheme);
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return fallback;
  }
}

export async function getLocalScrapersConfig(): Promise<LocalScrapersConfig> {
  try {
    const rows = await prisma.appSetting.findMany({
      where: { key: { in: Object.values(LOCAL_SCRAPER_SETTING_KEYS) } },
    });
    const map = new Map(rows.map((r) => [r.key, r.value.trim()]));
    const enabledRaw = map.get(LOCAL_SCRAPER_SETTING_KEYS.ENABLED);
    const enabled =
      enabledRaw === undefined || enabledRaw === ""
        ? true
        : enabledRaw.toLowerCase() !== "false" && enabledRaw !== "0";

    const amazonUrl = normalizeLocalServiceUrl(
      map.get(LOCAL_SCRAPER_SETTING_KEYS.AMAZON_URL) ||
        process.env.LOCAL_AMAZON_SCRAPER_URL,
      DEFAULT_LOCAL_AMAZON_URL
    );
    const googleUrl = normalizeLocalServiceUrl(
      map.get(LOCAL_SCRAPER_SETTING_KEYS.GOOGLE_URL) ||
        process.env.LOCAL_GOOGLE_SCRAPER_URL,
      DEFAULT_LOCAL_GOOGLE_URL
    );

    return { enabled, amazonUrl, googleUrl };
  } catch {
    return {
      enabled: true,
      amazonUrl: DEFAULT_LOCAL_AMAZON_URL,
      googleUrl: DEFAULT_LOCAL_GOOGLE_URL,
    };
  }
}

async function fetchLocalJson<T = unknown>(
  url: string,
  opts?: { method?: "GET" | "POST"; body?: Record<string, unknown>; timeoutMs?: number }
): Promise<{ ok: boolean; status: number; data: T | null; error?: string; latencyMs: number }> {
  const timeoutMs = opts?.timeoutMs ?? LOCAL_SCRAPER_TIMEOUT_MS;
  const t0 = Date.now();
  try {
    const res = await fetch(url, {
      method: opts?.method ?? "GET",
      headers: {
        Accept: "application/json",
        ...(opts?.body ? { "Content-Type": "application/json" } : {}),
      },
      body: opts?.body ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    const latencyMs = Date.now() - t0;
    const text = await res.text();
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data: null,
        error: `HTTP ${res.status}`,
        latencyMs,
      };
    }
    try {
      const parsed = JSON.parse(text) as T;
      return { ok: true, status: res.status, data: parsed, latencyMs };
    } catch {
      return {
        ok: true,
        status: res.status,
        data: null,
        error: "non_json_response",
        latencyMs,
      };
    }
  } catch (err) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: err instanceof Error ? err.message : "local_unreachable",
      latencyMs: Date.now() - t0,
    };
  }
}

export async function probeLocalScraperHealth(
  kind: "amazon" | "google",
  overrideUrl?: string
): Promise<{
  ok: boolean;
  url: string;
  latencyMs: number;
  status: number;
  message: string;
}> {
  const cfg = await getLocalScrapersConfig();
  const baseUrl = normalizeLocalServiceUrl(
    overrideUrl,
    kind === "amazon" ? cfg.amazonUrl : cfg.googleUrl
  );

  const probePaths = ["/health", "/docs", "/"];
  let lastErr = "连接被拒绝（本地服务未启动）";
  let lastStatus = 0;
  let totalLatency = 0;

  for (const p of probePaths) {
    const t0 = Date.now();
    try {
      const res = await fetch(`${baseUrl}${p}`, {
        method: "GET",
        signal: AbortSignal.timeout(3500),
        cache: "no-store",
      });
      totalLatency = Date.now() - t0;
      lastStatus = res.status;
      if (res.status < 500 && res.status !== 404) {
        return {
          ok: true,
          url: baseUrl,
          latencyMs: totalLatency,
          status: res.status,
          message: `已连接本地 ${
            kind === "amazon" ? "Amazon (omkarcloud)" : "Google 趋势/购物"
          } 采集服务（${baseUrl}，延迟 ${totalLatency}ms）`,
        };
      }
      if (p === "/" && res.status === 404) {
        // FastAPI / Flask server running without root route still confirms port is live
        return {
          ok: true,
          url: baseUrl,
          latencyMs: totalLatency,
          status: res.status,
          message: `本地端口已就绪（${baseUrl}，延迟 ${totalLatency}ms，服务在线）`,
        };
      }
    } catch (err) {
      totalLatency = Date.now() - t0;
      lastErr =
        err instanceof Error && err.name === "TimeoutError"
          ? "请求超时（>3.5秒）"
          : "端口未监听（服务未启动）";
    }
  }

  return {
    ok: false,
    url: baseUrl,
    latencyMs: totalLatency,
    status: lastStatus,
    message: `未检测到本地 ${
      kind === "amazon" ? "Amazon" : "Google"
    } 服务（${baseUrl}）：${lastErr}。可在终端使用 Docker 一键启动该开源服务，或直接使用免费 Chrome 插件采集。`,
  };
}

/**
 * Local Amazon Scraper (`omkarcloud/amazon-scraper`) — `/products/search`
 * Supports UK (`co.uk`) and DE (`de`), strict 5-second timeout.
 */
export async function fetchLocalAmazonSearch(params: {
  site: "UK" | "DE";
  keyword: string;
}): Promise<{ ok: boolean; items: Record<string, unknown>[]; error?: string }> {
  const cfg = await getLocalScrapersConfig();
  if (!cfg.enabled) return { ok: false, items: [], error: "local_disabled" };

  const country = params.site === "DE" ? "de" : "uk";
  const domain = params.site === "DE" ? "amazon.de" : "amazon.co.uk";
  const qs = new URLSearchParams({
    query: params.keyword,
    q: params.keyword,
    country,
    domain,
    amazon_domain: domain,
  });

  const res = await fetchLocalJson<unknown>(
    `${cfg.amazonUrl}/products/search?${qs.toString()}`,
    { timeoutMs: LOCAL_SCRAPER_TIMEOUT_MS }
  );
  if (!res.ok || !res.data) {
    return { ok: false, items: [], error: res.error };
  }

  const raw = res.data as Record<string, unknown> | unknown[];
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as Record<string, unknown>).results)
    ? ((raw as Record<string, unknown>).results as unknown[])
    : Array.isArray((raw as Record<string, unknown>).products)
    ? ((raw as Record<string, unknown>).products as unknown[])
    : Array.isArray((raw as Record<string, unknown>).organic_results)
    ? ((raw as Record<string, unknown>).organic_results as unknown[])
    : [];

  const valid = list.filter(
    (x): x is Record<string, unknown> => Boolean(x && typeof x === "object")
  );
  return { ok: valid.length > 0, items: valid };
}

/**
 * Local Amazon Scraper (`omkarcloud/amazon-scraper`) — `/products/details`
 * Supports UK (`co.uk`) and DE (`de`), strict 5-second timeout.
 */
export async function fetchLocalAmazonDetails(params: {
  site: "UK" | "DE";
  asin: string;
}): Promise<{ ok: boolean; product: Record<string, unknown> | null; error?: string }> {
  const cfg = await getLocalScrapersConfig();
  if (!cfg.enabled) return { ok: false, product: null, error: "local_disabled" };

  const country = params.site === "DE" ? "de" : "uk";
  const domain = params.site === "DE" ? "amazon.de" : "amazon.co.uk";
  const qs = new URLSearchParams({
    asin: params.asin,
    country,
    domain,
    amazon_domain: domain,
  });

  const res = await fetchLocalJson<Record<string, unknown>>(
    `${cfg.amazonUrl}/products/details?${qs.toString()}`,
    { timeoutMs: LOCAL_SCRAPER_TIMEOUT_MS }
  );
  if (!res.ok || !res.data) {
    return { ok: false, product: null, error: res.error };
  }

  const prod =
    res.data.product && typeof res.data.product === "object"
      ? (res.data.product as Record<string, unknown>)
      : res.data;
  return { ok: Boolean(prod && (prod.title || prod.asin)), product: prod };
}

/**
 * Local Google Trends Scraper (`omkarcloud/google-scraper`) — `/trends/interest-over-time`
 * Defaults to 5-year history (`date: "today 5-y"`), strict 5-second timeout.
 */
export async function fetchLocalGoogleTrends(params: {
  keyword: string;
  geo: "GB" | "DE" | "US";
  date?: string;
}): Promise<{
  ok: boolean;
  points: Array<{ date: string; value: number }>;
  error?: string;
}> {
  const cfg = await getLocalScrapersConfig();
  if (!cfg.enabled) return { ok: false, points: [], error: "local_disabled" };

  const qs = new URLSearchParams({
    q: params.keyword,
    keyword: params.keyword,
    geo: params.geo,
    date: params.date || "today 5-y",
    timeframe: params.date || "today 5-y",
  });

  const res = await fetchLocalJson<unknown>(
    `${cfg.googleUrl}/trends/interest-over-time?${qs.toString()}`,
    { timeoutMs: LOCAL_SCRAPER_TIMEOUT_MS }
  );
  if (!res.ok || !res.data) {
    return { ok: false, points: [], error: res.error };
  }

  const raw = res.data as Record<string, unknown> | unknown[];
  const arr = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as Record<string, unknown>).timeline_data)
    ? ((raw as Record<string, unknown>).timeline_data as unknown[])
    : Array.isArray(
        ((raw as Record<string, unknown>).interest_over_time as Record<string, unknown>)
          ?.timeline_data
      )
    ? (((raw as Record<string, unknown>).interest_over_time as Record<string, unknown>)
        .timeline_data as unknown[])
    : Array.isArray((raw as Record<string, unknown>).points)
    ? ((raw as Record<string, unknown>).points as unknown[])
    : [];

  const points: Array<{ date: string; value: number }> = [];
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    let dateStr = String(rec.date || rec.time || "").trim();
    if (!dateStr && rec.timestamp) {
      const ts = Number(rec.timestamp);
      if (Number.isFinite(ts) && ts > 0) {
        dateStr = new Date(ts > 1e12 ? ts : ts * 1000).toISOString().slice(0, 10);
      }
    }
    const valCandidate =
      Array.isArray(rec.values) && rec.values[0] && typeof rec.values[0] === "object"
        ? (rec.values[0] as Record<string, unknown>).extracted_value ??
          (rec.values[0] as Record<string, unknown>).value
        : rec.extracted_value ?? rec.value ?? rec.interest;
    const val = Number(valCandidate);
    if (dateStr && Number.isFinite(val)) {
      points.push({ date: dateStr, value: val });
    }
  }

  return { ok: points.length >= 3, points };
}

/**
 * Local Google Shopping Scraper (`omkarcloud/google-scraper`) — `/shopping`
 * Strict 5-second timeout.
 */
export async function fetchLocalGoogleShopping(params: {
  keyword: string;
  geo: "GB" | "DE";
}): Promise<{
  ok: boolean;
  prices: number[];
  resultCount: number;
  error?: string;
}> {
  const cfg = await getLocalScrapersConfig();
  if (!cfg.enabled) {
    return { ok: false, prices: [], resultCount: 0, error: "local_disabled" };
  }

  const qs = new URLSearchParams({
    q: params.keyword,
    keyword: params.keyword,
    geo: params.geo,
    gl: params.geo === "DE" ? "de" : "uk",
    hl: params.geo === "DE" ? "de" : "en",
  });

  const res = await fetchLocalJson<unknown>(
    `${cfg.googleUrl}/shopping?${qs.toString()}`,
    { timeoutMs: LOCAL_SCRAPER_TIMEOUT_MS }
  );
  if (!res.ok || !res.data) {
    return { ok: false, prices: [], resultCount: 0, error: res.error };
  }

  const raw = res.data as Record<string, unknown> | unknown[];
  const arr = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as Record<string, unknown>).shopping_results)
    ? ((raw as Record<string, unknown>).shopping_results as unknown[])
    : Array.isArray((raw as Record<string, unknown>).results)
    ? ((raw as Record<string, unknown>).results as unknown[])
    : [];

  const prices: number[] = [];
  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const rawNum = rec.extracted_price ?? rec.price_value ?? rec.price;
    if (typeof rawNum === "number" && Number.isFinite(rawNum) && rawNum >= 3 && rawNum <= 1500) {
      prices.push(Math.round(rawNum * 100) / 100);
    } else if (typeof rawNum === "string") {
      const m = rawNum.replace(/,/g, ".").match(/(\d+(?:\.\d{1,2})?)/);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n >= 3 && n <= 1500) {
          prices.push(Math.round(n * 100) / 100);
        }
      }
    }
  }

  return {
    ok: arr.length > 0 || prices.length > 0,
    prices,
    resultCount: arr.length,
  };
}
