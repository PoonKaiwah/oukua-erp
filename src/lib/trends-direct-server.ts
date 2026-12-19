import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolveEffectiveProxyUrl } from "./proxy-fetch";

const execFileAsync = promisify(execFile);

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const COOKIE_JAR = path.join(os.tmpdir(), "oukua_next_direct_gtrends.cookies");
let lastCookiePrimedMs = 0;

const directTrendsCache = new Map<
  string,
  { ts: number; points: Array<{ date: string; value: number }> }
>();
const CACHE_TTL_MS = 30 * 60 * 1000;

function stripGooglePrefix(raw: string): string {
  return String(raw || "").replace(/^\)\]\}'\s*,?\s*/, "").trim();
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

/**
 * Next.js 内置免 Key 直连 Google Trends 兜底引擎（当 localhost:8002 未启动或超时时自动接管）
 * 流程：先访问 trends.google.com 获取会话 Cookie -> 调用公开 /trends/api/explore -> 调用 /trends/api/widgetdata/multiline
 * 完整支持英国 (GB)、德国 (DE) 与北美 (US) 过去 5 年（today 5-y）时间序列。
 */
export async function fetchDirectGoogleTrends(params: {
  keyword: string;
  geo: "GB" | "DE" | "US";
  date?: string;
}): Promise<{
  ok: boolean;
  points: Array<{ date: string; value: number }>;
  error?: string;
}> {
  const keyword = params.keyword.trim();
  const geo = params.geo;
  const timeframe = params.date || "today 5-y";
  if (!keyword) return { ok: false, points: [], error: "empty_keyword" };

  const cacheKey = `${geo}:${timeframe}:${keyword.toLowerCase()}`;
  const cached = directTrendsCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
    return { ok: cached.points.length >= 3, points: cached.points };
  }

  try {
    const proxy = await resolveEffectiveProxyUrl();
    const proxyUrl = proxy.url || "";
    const hl = geo === "DE" ? "de-DE" : geo === "US" ? "en-US" : "en-GB";
    const lang =
      geo === "DE"
        ? "de-DE,de;q=0.9"
        : geo === "US"
        ? "en-US,en;q=0.9"
        : "en-GB,en;q=0.9";

    const reqPayload = JSON.stringify({
      comparisonItem: [{ keyword, geo, time: timeframe }],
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
        ok: false,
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
      return { ok: false, points: [], error: "no_timeseries_widget" };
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
        ok: false,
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

    if (points.length >= 3) {
      if (directTrendsCache.size > 120) {
        const oldest = directTrendsCache.keys().next().value;
        if (oldest) directTrendsCache.delete(oldest);
      }
      directTrendsCache.set(cacheKey, { ts: Date.now(), points });
    }

    return { ok: points.length >= 3, points };
  } catch (err) {
    return {
      ok: false,
      points: [],
      error: err instanceof Error ? err.message : "direct_trends_failed",
    };
  }
}
