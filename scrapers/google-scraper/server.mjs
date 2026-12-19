#!/usr/bin/env node
/**
 * 欧跨 ERP 内置零依赖本地 Google 趋势与购物开源服务（监听 8002 端口）
 * 接口规范完全兼容 omkarcloud/google-scraper：
 * - GET /health
 * - GET /trends/interest-over-time?q=...&geo=GB|DE|US&date=today+5-y
 * - GET /shopping?q=...&geo=GB|DE
 * - GET /autocomplete?q=...&gl=uk|de
 */

import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.PORT || 8002);
const HOST = process.env.HOST || "127.0.0.1";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const COOKIE_JAR = path.join(os.tmpdir(), "oukua_gtrends_8002.cookies");
let cookieInitTs = 0;

const cache = new Map();
const CACHE_TTL_MS = 30 * 60 * 1000;

function getCache(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.data;
}

function setCache(key, data) {
  if (cache.size > 200) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { ts: Date.now(), data });
}

function checkPortOpen(host, port, timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let done = false;
    const finish = (ok) => {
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

async function resolveProxyUrl() {
  const envProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    "";
  if (envProxy.trim()) return envProxy.trim();
  if (await checkPortOpen("127.0.0.1", 7890)) return "http://127.0.0.1:7890";
  if (await checkPortOpen("127.0.0.1", 7897)) return "http://127.0.0.1:7897";
  return "";
}

async function curlText(url, opts = {}) {
  const proxy = await resolveProxyUrl();
  const args = [
    "-sS",
    "-L",
    "--compressed",
    "--max-time",
    String(opts.timeoutSec || 12),
    ...(proxy ? ["-x", proxy] : []),
    "-H",
    `User-Agent: ${UA}`,
    "-H",
    `Accept-Language: ${opts.lang || "en-GB,en;q=0.9"}`,
    "-H",
    `Accept: ${opts.accept || "application/json, text/plain, */*"}`,
    ...(opts.cookieJar ? ["-b", opts.cookieJar, "-c", opts.cookieJar] : []),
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

async function ensureGoogleTrendsCookie(geo, force = false) {
  if (!force && Date.now() - cookieInitTs < 20 * 60 * 1000) return;
  const lang = geo === "DE" ? "de-DE,de;q=0.9" : "en-GB,en;q=0.9";
  try {
    await curlText(`https://trends.google.com/trends/?geo=${geo}`, {
      cookieJar: COOKIE_JAR,
      lang,
      accept: "text/html,application/xhtml+xml,*/*;q=0.8",
      timeoutSec: 10,
    });
    cookieInitTs = Date.now();
  } catch {
    // Best-effort cookie priming
  }
}

function stripGoogleJsonPrefix(raw) {
  return String(raw || "").replace(/^\)\]\}'\s*,?\s*/, "").trim();
}

async function fetchGoogleTrendsSeries(keyword, geo, timeframe) {
  const hl = geo === "DE" ? "de-DE" : "en-GB";
  const lang = geo === "DE" ? "de-DE,de;q=0.9" : "en-GB,en;q=0.9";
  const reqPayload = JSON.stringify({
    comparisonItem: [{ keyword, geo, time: timeframe || "today 5-y" }],
    category: 0,
    property: "",
  });
  const exploreUrl = `https://trends.google.com/trends/api/explore?hl=${hl}&tz=0&req=${encodeURIComponent(
    reqPayload
  )}`;

  await ensureGoogleTrendsCookie(geo, false);
  let exploreRes = await curlText(exploreUrl, {
    cookieJar: COOKIE_JAR,
    lang,
    timeoutSec: 12,
  });

  if (exploreRes.status === 429 || exploreRes.status === 401) {
    await ensureGoogleTrendsCookie(geo, true);
    exploreRes = await curlText(exploreUrl, {
      cookieJar: COOKIE_JAR,
      lang,
      timeoutSec: 12,
    });
  }

  if (exploreRes.status !== 200) {
    return {
      ok: false,
      error: `google_trends_explore_http_${exploreRes.status}`,
      timeline_data: [],
    };
  }

  const exploreJson = JSON.parse(stripGoogleJsonPrefix(exploreRes.text));
  const widgets = Array.isArray(exploreJson?.widgets) ? exploreJson.widgets : [];
  const timeWidget =
    widgets.find((w) => w?.id === "TIMESERIES") ||
    widgets.find((w) => String(w?.type || "").toUpperCase().includes("FE_LINE_CHART"));

  if (!timeWidget?.token || !timeWidget?.request) {
    return { ok: false, error: "no_timeseries_widget", timeline_data: [] };
  }

  const multilineUrl = `https://trends.google.com/trends/api/widgetdata/multiline?hl=${hl}&tz=0&req=${encodeURIComponent(
    JSON.stringify(timeWidget.request)
  )}&token=${encodeURIComponent(timeWidget.token)}`;

  const lineRes = await curlText(multilineUrl, {
    cookieJar: COOKIE_JAR,
    lang,
    timeoutSec: 12,
  });

  if (lineRes.status !== 200) {
    return {
      ok: false,
      error: `google_trends_multiline_http_${lineRes.status}`,
      timeline_data: [],
    };
  }

  const lineJson = JSON.parse(stripGoogleJsonPrefix(lineRes.text));
  const rawPoints = lineJson?.default?.timelineData || [];
  const timeline_data = [];

  for (const pt of rawPoints) {
    const tsSec = Number(pt?.time || 0);
    const date =
      Number.isFinite(tsSec) && tsSec > 0
        ? new Date(tsSec * 1000).toISOString().slice(0, 10)
        : String(pt?.formattedAxisTime || pt?.formattedTime || "");
    const val = Array.isArray(pt?.value) ? Number(pt.value[0]) : Number(pt?.value);
    if (date && Number.isFinite(val)) {
      timeline_data.push({
        date,
        timestamp: tsSec,
        value: val,
        extracted_value: val,
      });
    }
  }

  return {
    ok: timeline_data.length > 0,
    keyword,
    geo,
    timeframe: timeframe || "today 5-y",
    timeline_data,
  };
}

async function fetchPublicShoppingPrices(keyword, geo) {
  const isDe = geo === "DE";
  const lang = isDe ? "de-DE,de;q=0.9" : "en-GB,en;q=0.9";
  const results = [];

  // Use public Google Shopping / DuckDuckGo shopping price signals without bypassing any CAPTCHA
  const targetUrl = isDe
    ? `https://www.google.de/search?tbm=shop&hl=de&gl=de&q=${encodeURIComponent(keyword)}`
    : `https://www.google.co.uk/search?tbm=shop&hl=en&gl=uk&q=${encodeURIComponent(keyword)}`;

  try {
    const res = await curlText(targetUrl, {
      lang,
      accept: "text/html,application/xhtml+xml,*/*;q=0.8",
      timeoutSec: 9,
    });
    if (res.status === 200 && res.text && !/sorry\/index|recaptcha/i.test(res.text)) {
      const priceRe = isDe
        ? /(?:€\s*(\d{1,3}(?:\.\d{3})*(?:,\d{2})?)|(\d{1,3}(?:\.\d{3})*(?:,\d{2})?)\s*€)/g
        : /£\s*(\d{1,3}(?:,\d{3})*(?:\.\d{2})?)/g;
      const seen = new Set();
      let m;
      while ((m = priceRe.exec(res.text)) !== null) {
        const raw = (m[1] || m[2] || "").trim();
        const num = isDe
          ? Number.parseFloat(raw.replace(/\./g, "").replace(",", "."))
          : Number.parseFloat(raw.replace(/,/g, ""));
        if (Number.isFinite(num) && num >= 4 && num <= 800) {
          const rounded = Math.round(num * 100) / 100;
          const key = `${rounded}`;
          if (!seen.has(key)) {
            seen.add(key);
            results.push({
              title: keyword,
              price: isDe ? `€${rounded.toFixed(2)}` : `£${rounded.toFixed(2)}`,
              extracted_price: rounded,
              source: isDe ? "google.de/shopping" : "google.co.uk/shopping",
            });
          }
        }
        if (results.length >= 20) break;
      }
    }
  } catch {
    // Non-fatal
  }

  return { keyword, geo, shopping_results: results };
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url || "/", `http://${HOST}:${PORT}`);
    const pathname = u.pathname;

    if (pathname === "/health" || pathname === "/") {
      const proxy = await resolveProxyUrl();
      return sendJson(res, 200, {
        ok: true,
        service: "oukua-local-google-scraper",
        port: PORT,
        proxy: proxy || "direct",
      });
    }

    if (pathname === "/trends/interest-over-time") {
      const keyword = (u.searchParams.get("q") || u.searchParams.get("keyword") || "").trim();
      const geoRaw = (u.searchParams.get("geo") || "GB").toUpperCase();
      const geo = geoRaw === "DE" ? "DE" : geoRaw === "US" ? "US" : "GB";
      const timeframe = (
        u.searchParams.get("date") ||
        u.searchParams.get("timeframe") ||
        "today 5-y"
      ).trim();

      if (!keyword) {
        return sendJson(res, 400, { error: "Missing q/keyword", timeline_data: [] });
      }

      const cacheKey = `trends:${geo}:${timeframe}:${keyword.toLowerCase()}`;
      const cached = getCache(cacheKey);
      if (cached) return sendJson(res, 200, cached);

      const data = await fetchGoogleTrendsSeries(keyword, geo, timeframe);
      if (data.ok && data.timeline_data.length > 0) {
        setCache(cacheKey, data);
      }
      return sendJson(res, 200, data);
    }

    if (pathname === "/shopping") {
      const keyword = (u.searchParams.get("q") || u.searchParams.get("keyword") || "").trim();
      const geoRaw = (u.searchParams.get("geo") || u.searchParams.get("gl") || "GB").toUpperCase();
      const geo = geoRaw === "DE" ? "DE" : "GB";
      if (!keyword) {
        return sendJson(res, 400, { error: "Missing q/keyword", shopping_results: [] });
      }
      const cacheKey = `shop:${geo}:${keyword.toLowerCase()}`;
      const cached = getCache(cacheKey);
      if (cached) return sendJson(res, 200, cached);

      const data = await fetchPublicShoppingPrices(keyword, geo);
      if (data.shopping_results.length > 0) setCache(cacheKey, data);
      return sendJson(res, 200, data);
    }

    if (pathname === "/autocomplete") {
      const q = (u.searchParams.get("q") || "").trim();
      const gl = (u.searchParams.get("gl") || "uk").toLowerCase();
      if (!q) return sendJson(res, 200, { suggestions: [] });
      const r = await curlText(
        `https://suggestqueries.google.com/complete/search?client=firefox&gl=${encodeURIComponent(
          gl
        )}&q=${encodeURIComponent(q)}`,
        { timeoutSec: 6 }
      );
      let suggestions = [];
      if (r.status === 200) {
        try {
          const parsed = JSON.parse(r.text);
          if (Array.isArray(parsed?.[1])) suggestions = parsed[1];
        } catch {
          // Ignore parse error
        }
      }
      return sendJson(res, 200, { q, gl, suggestions });
    }

    return sendJson(res, 404, { error: "Not found" });
  } catch (err) {
    return sendJson(res, 500, {
      error: err instanceof Error ? err.message : "internal_error",
    });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[google-scraper] Listening on http://${HOST}:${PORT}`);
});
