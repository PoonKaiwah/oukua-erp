import net from "node:net";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolveEffectiveProxyUrl } from "./proxy-fetch";
import { buildTrendsQueryCandidates } from "./trends-query-utils";

const execFileAsync = promisify(execFile);

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const COOKIE_JAR = path.join(os.tmpdir(), "oukua_next_direct_gtrends.cookies");
let lastCookiePrimedMs = 0;

const directTrendsCache = new Map<
  string,
  {
    ts: number;
    points: Array<{ date: string; value: number }>;
    matchedQuery: string;
  }
>();
const CACHE_TTL_MS = 30 * 60 * 1000;

function stripGooglePrefix(raw: string): string {
  return String(raw || "").replace(/^\)\]\}'\s*,?\s*/, "").trim();
}

function checkLocalPortOpen(host: string, port: number, timeoutMs = 350): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

async function resolveTrendsProxyUrl(): Promise<string> {
  const configured = await resolveEffectiveProxyUrl();
  if (configured.url) return configured.url;
  if (await checkLocalPortOpen("127.0.0.1", 7890)) return "http://127.0.0.1:7890";
  if (await checkLocalPortOpen("127.0.0.1", 7897)) return "http://127.0.0.1:7897";
  return "";
}

async function curlWithOptionalProxy(
  url: string,
  opts: {
    proxyUrl?: string;
    lang: string;
    accept?: string;
    timeoutSec?: number;
  }
): Promise<{ status: number; text: string }> {
  const args = [
    "-sS",
    "-L",
    "--compressed",
    "--max-time",
    String(opts.timeoutSec ?? 12),
    ...(opts.proxyUrl ? ["-x", opts.proxyUrl] : []),
    "-H",
    `User-Agent: ${UA}`,
    "-H",
    `Accept-Language: ${opts.lang}`,
    "-H",
    `Accept: ${opts.accept || "application/json, text/plain, */*"}`,
    "-b",
    COOKIE_JAR,
    "-c",
    COOKIE_JAR,
    "-w",
    "\n__HTTP_CODE__:%{http_code}",
    url,
  ];

  const { stdout } = await execFileAsync("curl", args, {
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });

  const marker = "\n__HTTP_CODE__:";
  const idx = stdout.lastIndexOf(marker);
  const status =
    idx >= 0 ? Number.parseInt(stdout.slice(idx + marker.length).trim(), 10) : 0;
  const text = idx >= 0 ? stdout.slice(0, idx) : stdout;
  return { status, text };
}

async function primeTrendsCookie(
  geo: "GB" | "DE" | "US",
  proxyUrl: string,
  force = false
): Promise<void> {
  if (!force && Date.now() - lastCookiePrimedMs < 20 * 60 * 1000) return;
  const lang =
    geo === "DE"
      ? "de-DE,de;q=0.9"
      : geo === "US"
      ? "en-US,en;q=0.9"
      : "en-GB,en;q=0.9";
  try {
    await curlWithOptionalProxy(`https://trends.google.com/trends/?geo=${geo}`, {
      proxyUrl,
      lang,
      accept: "text/html,application/xhtml+xml,*/*;q=0.8",
      timeoutSec: 10,
    });
    lastCookiePrimedMs = Date.now();
  } catch {
    // Non-fatal best-effort cookie priming
  }
}

async function fetchSingleQueryPoints(params: {
  query: string;
  geo: "GB" | "DE" | "US";
  timeframe: string;
  proxyUrl: string;
}): Promise<{
  httpOk: boolean;
  points: Array<{ date: string; value: number }>;
  error?: string;
}> {
  const { query, geo, timeframe, proxyUrl } = params;
  const hl = geo === "DE" ? "de-DE" : geo === "US" ? "en-US" : "en-GB";
  const lang =
    geo === "DE"
      ? "de-DE,de;q=0.9"
      : geo === "US"
      ? "en-US,en;q=0.9"
      : "en-GB,en;q=0.9";

  const reqPayload = JSON.stringify({
    comparisonItem: [{ keyword: query, geo, time: timeframe }],
    category: 0,
    property: "",
  });
  const exploreUrl = `https://trends.google.com/trends/api/explore?hl=${hl}&tz=0&req=${encodeURIComponent(
    reqPayload
  )}`;

  await primeTrendsCookie(geo, proxyUrl, false);
  let exploreRes = await curlWithOptionalProxy(exploreUrl, {
    proxyUrl,
    lang,
    timeoutSec: 12,
  });

  if (exploreRes.status === 429 || exploreRes.status === 401) {
    await primeTrendsCookie(geo, proxyUrl, true);
    exploreRes = await curlWithOptionalProxy(exploreUrl, {
      proxyUrl,
      lang,
      timeoutSec: 12,
    });
  }

  if (exploreRes.status !== 200) {
    return {
      httpOk: false,
      points: [],
      error: `direct_explore_http_${exploreRes.status}`,
    };
  }

  const exploreJson = JSON.parse(stripGooglePrefix(exploreRes.text)) as {
    widgets?: Array<{
      id?: string;
      type?: string;
      token?: string;
      request?: Record<string, unknown>;
    }>;
  };
  const widgets = Array.isArray(exploreJson?.widgets) ? exploreJson.widgets : [];
  const timeWidget =
    widgets.find((w) => w?.id === "TIMESERIES") ||
    widgets.find((w) =>
      String(w?.type || "").toUpperCase().includes("FE_LINE_CHART")
    );

  if (!timeWidget?.token || !timeWidget?.request) {
    return { httpOk: true, points: [], error: "empty_timeseries_widget" };
  }

  const multilineUrl = `https://trends.google.com/trends/api/widgetdata/multiline?hl=${hl}&tz=0&req=${encodeURIComponent(
    JSON.stringify(timeWidget.request)
  )}&token=${encodeURIComponent(timeWidget.token)}`;

  const lineRes = await curlWithOptionalProxy(multilineUrl, {
    proxyUrl,
    lang,
    timeoutSec: 12,
  });

  if (lineRes.status !== 200) {
    return {
      httpOk: false,
      points: [],
      error: `direct_multiline_http_${lineRes.status}`,
    };
  }

  const lineJson = JSON.parse(stripGooglePrefix(lineRes.text)) as {
    default?: {
      timelineData?: Array<{
        time?: string | number;
        formattedAxisTime?: string;
        formattedTime?: string;
        value?: number[] | number;
      }>;
    };
  };

  const rawPoints = lineJson?.default?.timelineData ?? [];
  const points: Array<{ date: string; value: number }> = [];
  for (const pt of rawPoints) {
    const tsSec = Number(pt?.time || 0);
    const date =
      Number.isFinite(tsSec) && tsSec > 0
        ? new Date(tsSec * 1000).toISOString().slice(0, 10)
        : String(pt?.formattedAxisTime || pt?.formattedTime || "").trim();
    const val = Array.isArray(pt?.value)
      ? Number(pt.value[0])
      : Number(pt?.value);
    if (date && Number.isFinite(val)) {
      points.push({ date, value: val });
    }
  }

  return { httpOk: true, points };
}

/**
 * Next.js 内置免 Key 直连 Google Trends 兜底引擎（当 localhost:8002 未启动或超时时自动无缝接管）
 * 内置长尾词渐进提炼算法（自动从 5-8 词 Amazon 长尾提炼 2-3 词核心词根），支持 GB / DE / US 过去 5 年曲线。
 */
export async function fetchDirectGoogleTrends(params: {
  keyword: string;
  geo: "GB" | "DE" | "US";
  date?: string;
}): Promise<{
  ok: boolean;
  reachable: boolean;
  matchedQuery: string;
  points: Array<{ date: string; value: number }>;
  error?: string;
}> {
  const keyword = params.keyword.trim();
  const geo = params.geo;
  const timeframe = params.date || "today 5-y";
  if (!keyword) {
    return {
      ok: false,
      reachable: true,
      matchedQuery: "",
      points: [],
      error: "empty_keyword",
    };
  }

  const cacheKey = `${geo}:${timeframe}:${keyword.toLowerCase()}`;
  const cached = directTrendsCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return {
      ok: cached.points.length >= 3,
      reachable: true,
      matchedQuery: cached.matchedQuery,
      points: cached.points,
    };
  }

  try {
    const proxyUrl = await resolveTrendsProxyUrl();
    const candidates = buildTrendsQueryCandidates(
      keyword,
      geo === "DE" ? "de" : "en"
    );
    let anyHttpOk = false;
    let lastErr = "no_points";

    for (const candidate of candidates) {
      const subKey = `${geo}:${timeframe}:${candidate.toLowerCase()}`;
      const subCached = directTrendsCache.get(subKey);
      if (subCached && Date.now() - subCached.ts < CACHE_TTL_MS) {
        return {
          ok: true,
          reachable: true,
          matchedQuery: subCached.matchedQuery,
          points: subCached.points,
        };
      }

      const res = await fetchSingleQueryPoints({
        query: candidate,
        geo,
        timeframe,
        proxyUrl,
      });

      if (res.httpOk) {
        anyHttpOk = true;
      } else if (res.error) {
        lastErr = res.error;
        // If network/429 failed even after retry, stop hammering further candidates
        break;
      }

      if (res.points.length >= 3) {
        if (directTrendsCache.size > 150) {
          const oldest = directTrendsCache.keys().next().value;
          if (oldest) directTrendsCache.delete(oldest);
        }
        const entry = {
          ts: Date.now(),
          points: res.points,
          matchedQuery: candidate,
        };
        directTrendsCache.set(cacheKey, entry);
        directTrendsCache.set(subKey, entry);
        return {
          ok: true,
          reachable: true,
          matchedQuery: candidate,
          points: res.points,
        };
      }
    }

    return {
      ok: false,
      reachable: anyHttpOk,
      matchedQuery: candidates[0] || keyword,
      points: [],
      error: anyHttpOk ? "zero_search_volume" : lastErr,
    };
  } catch (err) {
    return {
      ok: false,
      reachable: false,
      matchedQuery: keyword,
      points: [],
      error: err instanceof Error ? err.message : "direct_trends_failed",
    };
  }
}
