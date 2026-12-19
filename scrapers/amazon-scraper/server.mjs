#!/usr/bin/env node
/**
 * 欧跨 ERP 内置零依赖本地 Amazon 英德开源采集服务（监听 8001 端口）
 * 接口规范完全兼容 omkarcloud/amazon-scraper：
 * - GET /health
 * - GET /products/search?query=...&country=uk|de
 * - GET /products/details?asin=...&country=uk|de
 *
 * 自动探测本机代理（HTTPS_PROXY / HTTP_PROXY / 127.0.0.1:7890），
 * 仅执行标准公开 HTTP 请求；如目标站点返回反爬校验页，诚实返回 blocked 状态并提示使用 Chrome 插件。
 */

import http from "node:http";
import net from "node:net";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.PORT || 8001);
const HOST = process.env.HOST || "127.0.0.1";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const cache = new Map();
const CACHE_TTL_MS = 10 * 60 * 1000;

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
  if (cache.size > 120) {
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

function decodeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&ndash;/g, "–")
    .replace(/&mdash;/g, "—")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseLocalizedPrice(raw) {
  if (!raw) return 0;
  let cleaned = String(raw).replace(/[£€$¥\s\u00a0]/g, "").trim();
  if (!cleaned) return 0;
  // Extract numeric price token with optional thousands/decimal punctuation
  const tokenMatch = cleaned.match(/\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?/);
  if (!tokenMatch) return 0;
  let token = tokenMatch[0];

  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(token)) {
    // European thousands dot + optional decimal comma: 1.234,56
    token = token.replace(/\./g, "").replace(",", ".");
  } else if (/^\d+,\d{1,2}$/.test(token)) {
    // European decimal comma: 22,55
    token = token.replace(",", ".");
  } else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(token)) {
    // UK/US thousands comma + optional decimal dot: 1,234.56
    token = token.replace(/,/g, "");
  } else {
    // Plain dot decimal like 22.55 or integer like 22
    token = token.replace(/,/g, "");
  }

  const n = Number.parseFloat(token);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

async function fetchPageHtml(url, lang, site) {
  const proxyUrl = await resolveProxyUrl();
  const attempts = proxyUrl ? [proxyUrl, ""] : [""];
  const localeCookie =
    site === "DE"
      ? "i18n-prefs=EUR; lc-acbde=de_DE"
      : "i18n-prefs=GBP; lc-acbuk=en_GB";
  let lastResult = { ok: false, status: 0, html: "", blocked: false, error: "fetch_failed" };

  for (const proxy of attempts) {
    const args = [
      "-sS",
      "-L",
      "--compressed",
      "--max-time",
      "12",
      ...(proxy ? ["-x", proxy] : []),
      "-H",
      `User-Agent: ${UA}`,
      "-H",
      `Accept-Language: ${lang}`,
      "-H",
      `Cookie: ${localeCookie}`,
      "-H",
      "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
      "-H",
      "Upgrade-Insecure-Requests: 1",
      "-w",
      "\n__HTTP_CODE__:%{http_code}",
      url,
    ];
    try {
      const { stdout } = await execFileAsync("curl", args, {
        encoding: "utf8",
        maxBuffer: 15 * 1024 * 1024,
      });
      const marker = "\n__HTTP_CODE__:";
      const idx = stdout.lastIndexOf(marker);
      const status = idx >= 0 ? Number.parseInt(stdout.slice(idx + marker.length).trim(), 10) : 0;
      const html = idx >= 0 ? stdout.slice(0, idx) : stdout;
      const isBotCheck =
        status === 202 ||
        status === 503 ||
        /validateCaptcha|Robot Check|api-services-support@amazon/i.test(html) ||
        html.length < 5000;

      if (status === 200 && !isBotCheck) {
        return { ok: true, status, html, blocked: false, proxyUsed: Boolean(proxy) };
      }
      lastResult = {
        ok: false,
        status,
        html,
        blocked: isBotCheck,
        error: isBotCheck ? `amazon_bot_check_http_${status}` : `http_${status}`,
      };
    } catch (err) {
      lastResult = {
        ok: false,
        status: 0,
        html: "",
        blocked: false,
        error: err instanceof Error ? err.message : "curl_error",
      };
    }
  }
  return lastResult;
}

function parseSearchResults(html, site) {
  const isDe = site === "DE";
  const results = [];
  const seen = new Set();

  // Split by search result cards using data-asin + s-search-result marker
  const cardStarts = [];
  const startRegex = /<div[^>]+data-asin="([A-Z0-9]{10})"[^>]*data-component-type="s-search-result"[^>]*>|<div[^>]+data-component-type="s-search-result"[^>]*data-asin="([A-Z0-9]{10})"[^>]*>/gi;
  let m;
  while ((m = startRegex.exec(html)) !== null) {
    const asin = (m[1] || m[2] || "").toUpperCase();
    if (asin) cardStarts.push({ asin, index: m.index });
  }

  for (let i = 0; i < cardStarts.length; i++) {
    const { asin, index } = cardStarts[i];
    if (seen.has(asin)) continue;
    const nextIdx = i + 1 < cardStarts.length ? cardStarts[i + 1].index : Math.min(html.length, index + 18000);
    const block = html.slice(index, Math.min(nextIdx, index + 18000));

    const isSponsored =
      /AdHolder|puis-sponsored-label-text|Sponsored<\/span>|Gesponsert<\/span>/i.test(block);
    if (isSponsored) continue;

    // Title
    let title = "";
    const h2Span = block.match(/<h2[^>]*>[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i);
    if (h2Span) title = decodeHtml(h2Span[1]);
    if (!title) {
      const h2Aria = block.match(/<h2[^>]+aria-label="([^"]+)"/i);
      if (h2Aria) title = decodeHtml(h2Aria[1]);
    }
    if (!title) continue;

    // Image
    const imgMatch = block.match(/<img[^>]+class="[^"]*s-image[^"]*"[^>]+src="([^"]+)"/i) ||
      block.match(/<img[^>]+src="(https:\/\/m\.media-amazon\.com\/images\/I\/[^"]+)"/i);
    const thumbnail = imgMatch ? decodeHtml(imgMatch[1]) : "";

    // Price
    let priceVal = 0;
    const offscreenPrice = block.match(/<span class="a-price"[^>]*>[\s\S]*?<span class="a-offscreen">([^<]+)<\/span>/i);
    if (offscreenPrice) {
      priceVal = parseLocalizedPrice(decodeHtml(offscreenPrice[1]));
    }
    if (!priceVal) {
      const wholeM = block.match(/<span class="a-price-whole">([\d.,]+)/i);
      const fracM = block.match(/<span class="a-price-fraction">(\d{1,2})/i);
      if (wholeM) {
        const w = wholeM[1].replace(/[.,]+$/, "");
        const f = fracM ? fracM[1] : "00";
        priceVal = parseLocalizedPrice(`${w}.${f}`);
      }
    }

    // Rating
    let rating = 0;
    const ratingM =
      block.match(/(\d[.,]\d)\s*(?:out of 5|von 5 Sternen)/i) ||
      block.match(/a-icon-alt[^>]*>(\d[.,]\d)/i);
    if (ratingM) {
      rating = Number.parseFloat(ratingM[1].replace(",", ".")) || 0;
    }

    // Reviews count
    let reviews = 0;
    const revAria =
      block.match(/aria-label="([\d.,]+)\s*(?:ratings|Bewertungen|global ratings)"/i) ||
      block.match(/class="a-size-base s-underline-text"[^>]*>\(?([\d.,]+)\)?/i) ||
      block.match(/class="a-size-mini[^"]*"[^>]*>\(([\d.,]+)\)/i);
    if (revAria) {
      reviews = Number.parseInt(revAria[1].replace(/[.,\s]/g, ""), 10) || 0;
    }

    // Bought in past month
    let boughtLastMonth = "";
    const boughtM =
      block.match(/(\d+(?:[.,]\d+)?\s*(?:K|Tsd\.?)?\+?\s*(?:bought in past month|Mal im letzten Monat gekauft))/i);
    if (boughtM) {
      boughtLastMonth = decodeHtml(boughtM[1]);
    }

    // Brand (explicit badge or first word)
    let brand = "";
    const brandM = block.match(/<span class="a-size-base-plus a-color-base">([^<]{2,32})<\/span>/i);
    if (brandM) {
      const candidate = decodeHtml(brandM[1]);
      if (candidate && candidate !== title && !title.startsWith(candidate + " ")) {
        brand = candidate;
      }
    }

    seen.add(asin);
    results.push({
      position: results.length + 1,
      asin,
      title,
      brand: brand || undefined,
      thumbnail,
      extracted_price: priceVal,
      price: priceVal > 0 ? (isDe ? `€${priceVal.toFixed(2)}` : `£${priceVal.toFixed(2)}`) : "",
      rating,
      reviews,
      bought_last_month: boughtLastMonth,
      is_sponsored: false,
    });

    if (results.length >= 25) break;
  }

  return results;
}

function parseProductDetails(html, asin, site) {
  const isDe = site === "DE";

  const titleM = html.match(/id="productTitle"[^>]*>([\s\S]*?)<\/span>/i);
  const title = titleM ? decodeHtml(titleM[1]) : "";
  if (!title) return null;

  // Brand
  let brand = "";
  const bylineM = html.match(/id="bylineInfo"[^>]*>([\s\S]*?)<\/a>/i);
  if (bylineM) {
    brand = decodeHtml(bylineM[1])
      .replace(/^(Visit the|Brand:|Besuche den|Marke:)\s*/i, "")
      .replace(/\s*(Store|Shop)$/i, "")
      .trim();
  }

  // Price
  let priceVal = 0;
  const pricePatterns = [
    /id="corePriceDisplay_desktop_feature_div"[\s\S]{0,1800}?<span class="a-offscreen">([^<]+)<\/span>/i,
    /id="corePrice_feature_div"[\s\S]{0,1500}?<span class="a-offscreen">([^<]+)<\/span>/i,
    /class="a-price[^"]*"[^>]*>[\s\S]{0,400}?<span class="a-offscreen">([^<]+)<\/span>/i,
  ];
  for (const re of pricePatterns) {
    const pm = html.match(re);
    if (pm) {
      const parsed = parseLocalizedPrice(decodeHtml(pm[1]));
      if (parsed > 0) {
        priceVal = parsed;
        break;
      }
    }
  }

  // Rating & reviews
  const ratingM = html.match(/(\d[.,]\d)\s*(?:out of 5|von 5 Sternen)/i);
  const rating = ratingM ? Number.parseFloat(ratingM[1].replace(",", ".")) || 0 : 0;
  const revM = html.match(/id="acrCustomerReviewText"[^>]*>([\d.,]+)/i);
  const reviews = revM ? Number.parseInt(revM[1].replace(/[.,\s]/g, ""), 10) || 0 : 0;

  // Main image
  const imgM =
    html.match(/id="landingImage"[^>]+data-old-hires="([^"]+)"/i) ||
    html.match(/id="landingImage"[^>]+src="([^"]+)"/i) ||
    html.match(/"hiRes":"(https:\/\/m\.media-amazon\.com\/images\/I\/[^"]+)"/i);
  const mainImage = imgM ? decodeHtml(imgM[1]) : "";

  // Bought past month
  const boughtM = html.match(
    /(\d+(?:[.,]\d+)?\s*(?:K|Tsd\.?)?\+?\s*(?:bought in past month|Mal im letzten Monat gekauft))/i
  );
  const boughtPastMonth = boughtM ? decodeHtml(boughtM[1]) : "";

  // Extract specification rows (dimensions, weight, date first available)
  const specifications = [];
  const rowRegex = /<tr[^>]*>[\s\S]*?<th[^>]*>([\s\S]*?)<\/th>[\s\S]*?<td[^>]*>([\s\S]*?)<\/td>[\s\S]*?<\/tr>/gi;
  let rm;
  while ((rm = rowRegex.exec(html)) !== null) {
    const name = decodeHtml(rm[1]);
    const value = decodeHtml(rm[2]);
    if (name && value && name.length < 60 && value.length < 200) {
      specifications.push({ name, value });
    }
  }
  const bulletDetailRegex = /<span class="a-text-bold">([^<:]+)[:\s]*<\/span>\s*<span>([^<]+)<\/span>/gi;
  while ((rm = bulletDetailRegex.exec(html)) !== null) {
    const name = decodeHtml(rm[1]);
    const value = decodeHtml(rm[2]);
    if (name && value && name.length < 60 && value.length < 200) {
      specifications.push({ name, value });
    }
  }

  let dateFirstAvailable = "";
  let packageWeight = "";
  let packageDimensions = "";
  for (const sp of specifications) {
    if (!dateFirstAvailable && /date first available|im angebot von amazon\.de seit/i.test(sp.name)) {
      dateFirstAvailable = sp.value;
    }
    if (
      !packageWeight &&
      /item weight|package weight|artikelgewicht|gewicht|verpackungsgewicht/i.test(sp.name)
    ) {
      packageWeight = sp.value;
    }
    if (
      !packageDimensions &&
      /package dimensions|product dimensions|verpackungsabmessungen|produktabmessungen|abmessungen/i.test(
        sp.name
      )
    ) {
      packageDimensions = sp.value;
    }
  }
  if (!packageWeight && packageDimensions && /;\s*\d/.test(packageDimensions)) {
    packageWeight = packageDimensions.split(";").slice(1).join(" ").trim();
  }

  // Breadcrumb categories
  const categories = [];
  const bcSection = html.match(/id="wayfinding-breadcrumbs_feature_div"[\s\S]{0,4000}?<\/ul>/i);
  if (bcSection) {
    const linkRe = /<a[^>]*>([\s\S]*?)<\/a>/gi;
    let lm;
    while ((lm = linkRe.exec(bcSection[0])) !== null) {
      const cat = decodeHtml(lm[1]);
      if (cat) categories.push({ name: cat });
    }
  }
  const subCategory =
    categories.length > 0 ? categories[categories.length - 1].name : "";

  // Feature bullets
  const featureBullets = [];
  const fbSection = html.match(/id="feature-bullets"[\s\S]{0,6000}?<\/ul>/i);
  if (fbSection) {
    const liRe = /<span class="a-list-item">([\s\S]*?)<\/span>/gi;
    let bm;
    while ((bm = liRe.exec(fbSection[0])) !== null) {
      const txt = decodeHtml(bm[1]);
      if (txt && txt.length >= 10) featureBullets.push(txt);
    }
  }

  return {
    asin,
    title,
    brand,
    price: priceVal,
    rating,
    reviews,
    reviews_count: reviews,
    bought_past_month: boughtPastMonth,
    main_image: mainImage,
    image_url: mainImage,
    buybox: priceVal > 0 ? { price: { value: priceVal, raw: isDe ? `€${priceVal}` : `£${priceVal}` } } : undefined,
    package_weight: packageWeight,
    package_dimensions: packageDimensions,
    sub_category: subCategory,
    specifications: specifications.slice(0, 30),
    categories,
    feature_bullets: featureBullets.slice(0, 8),
    date_first_available: dateFirstAvailable,
  };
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
        service: "oukua-local-amazon-scraper",
        port: PORT,
        proxy: proxy || "direct",
      });
    }

    if (pathname === "/products/search") {
      const query = (u.searchParams.get("query") || u.searchParams.get("q") || "").trim();
      const countryRaw = (
        u.searchParams.get("country") ||
        u.searchParams.get("domain") ||
        "gb"
      ).toLowerCase();
      const site = countryRaw.includes("de") ? "DE" : "UK";
      const pageRaw = Number.parseInt(u.searchParams.get("page") || "1", 10);
      const page = Number.isFinite(pageRaw) && pageRaw >= 1 && pageRaw <= 10 ? pageRaw : 1;
      if (!query) {
        return sendJson(res, 400, { error: "Missing query parameter", results: [] });
      }

      const cacheKey = `search:${site}:p${page}:${query.toLowerCase()}`;
      const cached = getCache(cacheKey);
      if (cached) return sendJson(res, 200, cached);

      const host = site === "DE" ? "www.amazon.de" : "www.amazon.co.uk";
      const lang = site === "DE" ? "de-DE,de;q=0.9,en;q=0.7" : "en-GB,en;q=0.9";
      const url = `https://${host}/s?k=${encodeURIComponent(query)}${page > 1 ? `&page=${page}` : ""}`;
      const fetched = await fetchPageHtml(url, lang, site);

      if (!fetched.ok) {
        return sendJson(res, 200, {
          site,
          query,
          page,
          blocked: fetched.blocked,
          httpStatus: fetched.status,
          error: fetched.error,
          results: [],
          message: fetched.blocked
            ? `Amazon ${site} 站第 ${page} 页返回反爬校验（HTTP ${fetched.status}），请在 Chrome 浏览器中打开搜索页并通过免费插件一键推送。`
            : `抓取 Amazon ${site} 第 ${page} 页搜索结果失败（${fetched.error}）。`,
        });
      }

      const results = parseSearchResults(fetched.html, site);
      const payload = {
        site,
        query,
        page,
        blocked: false,
        httpStatus: fetched.status,
        count: results.length,
        results,
      };
      if (results.length > 0) setCache(cacheKey, payload);
      return sendJson(res, 200, payload);
    }

    if (pathname === "/products/details") {
      const asin = (u.searchParams.get("asin") || "").trim().toUpperCase();
      const countryRaw = (
        u.searchParams.get("country") ||
        u.searchParams.get("domain") ||
        "uk"
      ).toLowerCase();
      const site = countryRaw.includes("de") ? "DE" : "UK";
      if (!asin || asin.length < 8) {
        return sendJson(res, 400, { error: "Missing valid asin parameter", product: null });
      }

      const cacheKey = `dp:${site}:${asin}`;
      const cached = getCache(cacheKey);
      if (cached) return sendJson(res, 200, cached);

      const host = site === "DE" ? "www.amazon.de" : "www.amazon.co.uk";
      const lang = site === "DE" ? "de-DE,de;q=0.9,en;q=0.7" : "en-GB,en;q=0.9";
      const url = `https://${host}/dp/${encodeURIComponent(asin)}`;
      const fetched = await fetchPageHtml(url, lang, site);

      if (!fetched.ok) {
        return sendJson(res, 200, {
          site,
          asin,
          blocked: fetched.blocked,
          error: fetched.error,
          product: null,
        });
      }

      const product = parseProductDetails(fetched.html, asin, site);
      const payload = { site, asin, blocked: !product, product };
      if (product) setCache(cacheKey, payload);
      return sendJson(res, 200, payload);
    }

    return sendJson(res, 404, { error: "Not found" });
  } catch (err) {
    return sendJson(res, 500, {
      error: err instanceof Error ? err.message : "internal_error",
    });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[amazon-scraper] Listening on http://${HOST}:${PORT}`);
});
