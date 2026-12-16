import type { CompetitorInput, ResearchFormInput } from "./evaluation";
import { TREND_LABELS } from "./evaluation";
import { prisma } from "./prisma";
import {
  fetchTextWithOptionalProxy as fetchHtmlWithOptionalProxy,
  resolveEffectiveProxyUrl,
} from "./proxy-fetch";
import { fetchLocalGoogleShopping } from "./local-scrapers";
import {
  computePriceDistribution,
  getCompetitorPriceDistributionBySite,
  parseOffsiteNotesToStructured,
  serializeStructuredOffsiteNotes,
  type OffsiteSignalResult,
  type OffsiteSourceName,
  type PriceDistributionStats,
  type ProbeMethodLabel,
  type SourceProbeDetail,
  type StructuredOffsiteInsights,
} from "./offsite-insights-shared";

export { getConfiguredProxyUrl } from "./proxy-fetch";
export {
  computePriceDistribution,
  extractMaxPriceFromRange,
  getCompetitorPriceDistributionBySite,
  getHighestCompetitorPriceBySite,
  parseOffsiteNotesToStructured,
  serializeStructuredOffsiteNotes,
  type OffsiteSignalResult,
  type OffsiteSourceName,
  type PriceDistributionStats,
  type ProbeMethod,
  type ProbeMethodLabel,
  type SourceProbeDetail,
  type StructuredOffsiteInsights,
} from "./offsite-insights-shared";

function isBotOrChallengePage(status: number, html: string): boolean {
  if (status === 403 || status === 429 || status === 503) return true;
  const head = html.slice(0, 8000);
  return /data-page="cloudflare"|cf-browser-verification|Attention Required!|Just a moment\.\.\.|validateCaptcha|g-recaptcha|hcaptcha|ak-challenge|Access Denied|安全验证码|bot\s+check/i.test(
    head
  );
}

/**
 * Trim overly stuffed Amazon SEO keyword strings to a crisp 2-4 word product query.
 */
function buildCoreSearchQuery(keyword: string, maxWords = 4): string {
  const tokens = keyword
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  if (tokens.length === 0) return keyword.trim();
  return tokens.slice(0, maxWords).join(" ");
}

/**
 * Extract GBP prices strictly filtering out obvious low-price accessories (< £3).
 */
function extractGbpPrices(text: string): number[] {
  const prices: number[] = [];
  const regex = /(?:£|&pound;)\s*(\d{1,4}(?:,\d{3})*(?:\.\d{1,2})?)/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const val = Number.parseFloat(m[1].replace(/,/g, ""));
    if (Number.isFinite(val) && val >= 3 && val <= 1500) {
      prices.push(Math.round(val * 100) / 100);
    }
    if (prices.length >= 40) break;
  }
  return prices;
}

/**
 * Extract EUR prices strictly filtering out obvious low-price accessories (< €3).
 */
function extractEurPrices(text: string): number[] {
  const prices: number[] = [];
  const regex =
    /(?:(?:€|&euro;)\s*(\d{1,4}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)|(\d{1,4}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)\s*(?:€|&euro;|EUR\b))/gi;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    let raw = (m[1] || m[2] || "").trim();
    if (!raw) continue;
    if (raw.includes(".") && raw.includes(",")) {
      raw = raw.replace(/\./g, "").replace(",", ".");
    } else if (raw.includes(",")) {
      raw = raw.replace(",", ".");
    }
    const val = Number.parseFloat(raw);
    if (Number.isFinite(val) && val >= 3 && val <= 1500) {
      prices.push(Math.round(val * 100) / 100);
    }
    if (prices.length >= 40) break;
  }
  return prices;
}

/**
 * Extract genuine product listing prices ("ab 12,99 €") from idealo.de search result HTML,
 * excluding < €3 accessories and unrelated banner promotions.
 */
function extractIdealoProductPrices(html: string): number[] {
  const prices: number[] = [];
  const abRegex =
    /\bab\s*(?:<[^>]+>\s*)*(\d{1,4}(?:\.\d{3})*,\d{2})\s*(?:&nbsp;|\s)*(?:€|&euro;)/gi;
  let m: RegExpExecArray | null;
  while ((m = abRegex.exec(html)) !== null) {
    const raw = m[1].replace(/\./g, "").replace(",", ".");
    const val = Number.parseFloat(raw);
    if (Number.isFinite(val) && val >= 3 && val <= 1500) {
      prices.push(Math.round(val * 100) / 100);
    }
    if (prices.length >= 40) break;
  }
  return prices;
}

async function getConfiguredSerpApiKey(): Promise<string> {
  try {
    const row = await prisma.appSetting.findUnique({
      where: { key: "SERPAPI_KEY" },
    });
    if (row?.value?.trim()) return row.value.trim();
  } catch {
    // Fallback to env var
  }
  return process.env.SERPAPI_KEY?.trim() || "";
}

interface SearchIndexProbeResult {
  hit: boolean;
  matchCount: number;
  priceStats: PriceDistributionStats | null;
  rawPrices: number[];
  engineLabel: string;
  attemptedEngines: string[];
  networkBlocked: boolean;
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&pound;/g, "£")
    .replace(/&euro;/g, "€")
    .replace(/&nbsp;/g, " ");
}

function urlMatchesTargetDomain(rawUrl: string, domain: string): boolean {
  const lower = rawUrl.toLowerCase();
  const target = domain.toLowerCase();
  try {
    const parsed = new URL(
      lower.startsWith("http") ? lower : `https://${lower}`
    );
    return (
      parsed.hostname === target || parsed.hostname.endsWith(`.${target}`)
    );
  } catch {
    return (
      lower.includes(`://${target}`) ||
      lower.includes(`.${target}/`) ||
      lower.startsWith(`${target}/`) ||
      lower.startsWith(`www.${target}`)
    );
  }
}

/**
 * Channel 2: Query public search indexes for `site:<domain> <keyword>` with strict
 * domain verification so decoy/unrelated pages never trigger false positives.
 */
async function probePublicSearchIndex(params: {
  domain: string;
  keyword: string;
  region: "UK" | "DE";
  currency: "GBP" | "EUR" | null;
  serpApiKey: string;
}): Promise<SearchIndexProbeResult> {
  const { domain, keyword, region, currency, serpApiKey } = params;
  const query = `site:${domain} ${buildCoreSearchQuery(keyword, 4)}`;
  const acceptLang =
    region === "DE" ? "de-DE,de;q=0.9,en;q=0.7" : "en-GB,en;q=0.9";
  const attemptedEngines: string[] = [];
  let anyEngineSucceeded = false;

  const extractPricesFromText = (text: string) => {
    if (currency === "GBP") return extractGbpPrices(text);
    if (currency === "EUR") return extractEurPrices(text);
    return [];
  };

  // 2A. SerpApi Google Search (when configured)
  if (serpApiKey) {
    attemptedEngines.push("SerpApi Google");
    const serpUrl = `https://serpapi.com/search.json?engine=google&q=${encodeURIComponent(
      query
    )}&gl=${region === "DE" ? "de" : "uk"}&hl=${
      region === "DE" ? "de" : "en"
    }&num=10&api_key=${encodeURIComponent(serpApiKey)}`;
    const res = await fetchHtmlWithOptionalProxy(
      serpUrl,
      {
        Accept: "application/json",
        "Accept-Language": acceptLang,
      },
      7500
    );
    if (res.ok) {
      anyEngineSucceeded = true;
      try {
        const json = JSON.parse(res.text) as {
          organic_results?: Array<{
            link?: string;
            title?: string;
            snippet?: string;
          }>;
        };
        const results = Array.isArray(json.organic_results)
          ? json.organic_results
          : [];
        const matched = results.filter(
          (r) => r.link && urlMatchesTargetDomain(r.link, domain)
        );
        if (matched.length > 0) {
          const allPrices = matched.flatMap((r) =>
            extractPricesFromText(`${r.title || ""} ${r.snippet || ""}`)
          );
          return {
            hit: true,
            matchCount: matched.length,
            priceStats: computePriceDistribution(allPrices),
            rawPrices: allPrices,
            engineLabel: "Google 索引",
            attemptedEngines,
            networkBlocked: false,
          };
        }
        return {
          hit: false,
          matchCount: 0,
          priceStats: null,
          rawPrices: [],
          engineLabel: "Google 索引",
          attemptedEngines,
          networkBlocked: false,
        };
      } catch {
        // Continue to next engine
      }
    }
  }

  // 2B. DuckDuckGo HTML public index
  attemptedEngines.push("DuckDuckGo");
  const ddgRes = await fetchHtmlWithOptionalProxy(
    `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
    { "Accept-Language": acceptLang },
    5500
  );
  if (ddgRes.ok && !isBotOrChallengePage(ddgRes.status, ddgRes.text)) {
    anyEngineSucceeded = true;
    const resultBlocks =
      ddgRes.text.match(
        /<div[^>]+class="[^"]*result\b[^"]*"[\s\S]*?(?=<div[^>]+class="[^"]*result\b|$)/gi
      ) || [];
    const matchedBlocks: string[] = [];
    for (const block of resultBlocks) {
      const uddgMatch = block.match(/uddg=([^&"']+)/i);
      const urlText = uddgMatch
        ? decodeURIComponent(uddgMatch[1])
        : (block.match(/class="result__url"[^>]*>([\s\S]*?)<\/a>/i)?.[1] || "")
            .replace(/<[^>]+>/g, "")
            .trim();
      if (urlText && urlMatchesTargetDomain(urlText, domain)) {
        matchedBlocks.push(decodeHtmlEntities(block.replace(/<[^>]+>/g, " ")));
      }
    }
    if (matchedBlocks.length > 0) {
      const allPrices = matchedBlocks.flatMap(extractPricesFromText);
      return {
        hit: true,
        matchCount: matchedBlocks.length,
        priceStats: computePriceDistribution(allPrices),
        rawPrices: allPrices,
        engineLabel: "DuckDuckGo 索引",
        attemptedEngines,
        networkBlocked: false,
      };
    }
  }

  // 2C. International Bing HTML public index with strict domain check
  attemptedEngines.push("Bing");
  const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(
    query
  )}&setlang=${region === "DE" ? "de-DE" : "en-GB"}&cc=${
    region === "DE" ? "DE" : "GB"
  }&ensearch=1`;
  const bingRes = await fetchHtmlWithOptionalProxy(
    bingUrl,
    { "Accept-Language": acceptLang },
    6000
  );
  if (bingRes.ok && !isBotOrChallengePage(bingRes.status, bingRes.text)) {
    const algoBlocks =
      bingRes.text.match(/<li[^>]+class="[^"]*b_algo[^"]*"[\s\S]*?<\/li>/gi) ||
      [];
    const matchedBlocks: string[] = [];
    for (const block of algoBlocks) {
      const citeRaw = (
        block.match(/<cite[^>]*>([\s\S]*?)<\/cite>/i)?.[1] || ""
      )
        .replace(/<[^>]+>/g, "")
        .trim();
      const hrefRaw =
        block.match(/<h2[^>]*>[\s\S]*?href="([^"]+)"/i)?.[1] || "";
      const hasDomainInCite = Boolean(
        citeRaw && urlMatchesTargetDomain(citeRaw.split(/\s|›/)[0], domain)
      );
      const hasDomainInHref = Boolean(
        hrefRaw && urlMatchesTargetDomain(hrefRaw, domain)
      );
      if (hasDomainInCite || hasDomainInHref) {
        matchedBlocks.push(decodeHtmlEntities(block.replace(/<[^>]+>/g, " ")));
      }
    }

    if (matchedBlocks.length > 0) {
      const allPrices = matchedBlocks.flatMap(extractPricesFromText);
      return {
        hit: true,
        matchCount: matchedBlocks.length,
        priceStats: computePriceDistribution(allPrices),
        rawPrices: allPrices,
        engineLabel: "Bing 索引",
        attemptedEngines,
        networkBlocked: false,
      };
    }
  }

  return {
    hit: false,
    matchCount: 0,
    priceStats: null,
    rawPrices: [],
    engineLabel: "",
    attemptedEngines,
    networkBlocked: !anyEngineSucceeded,
  };
}

/**
 * Dual-channel probe for HotUKDeals computing median & average GBP price.
 */
async function probeHotUKDeals(
  ukKeyword: string,
  serpApiKey: string
): Promise<{ detail: SourceProbeDetail; rawPrices: number[] }> {
  if (!ukKeyword) {
    return {
      detail: {
        source: "HotUKDeals",
        hit: false,
        status: "skipped",
        probeMethod: "none",
        methodLabel: "暂未收录",
        matchCount: 0,
        medianPrice: null,
        averagePrice: null,
        maxPrice: null,
        priceStats: null,
        currency: "GBP",
        note: "未填写英国站核心词",
      },
      rawPrices: [],
    };
  }

  const coreKw = buildCoreSearchQuery(ukKeyword, 4);
  const url = `https://www.hotukdeals.com/search?q=${encodeURIComponent(
    coreKw
  )}`;
  const res = await fetchHtmlWithOptionalProxy(
    url,
    { "Accept-Language": "en-GB,en;q=0.9" },
    6500
  );

  const directBlocked =
    res.status === 0 || isBotOrChallengePage(res.status, res.text);

  if (!directBlocked && res.ok) {
    const noResults =
      /we couldn['’]t find any deals|no deals found|0 results/i.test(res.text);
    const threadMatches = (
      res.text.match(/hotukdeals\.com\/deals\/|cept-tt|thread-title/gi) || []
    ).length;
    const prices = extractGbpPrices(res.text);
    const stats = computePriceDistribution(prices);
    const hit = !noResults && (threadMatches >= 2 || prices.length >= 2);

    return {
      detail: {
        source: "HotUKDeals",
        hit,
        status: hit ? "hit" : "miss",
        probeMethod: hit ? "direct" : "none",
        methodLabel: hit ? "实测抓取" : "暂未收录",
        matchCount: hit
          ? Math.max(Math.floor(threadMatches / 2), prices.length > 0 ? 1 : 0)
          : 0,
        medianPrice: hit ? stats?.median ?? null : null,
        averagePrice: hit ? stats?.average ?? null : null,
        maxPrice: hit ? stats?.max ?? null : null,
        priceStats: hit ? stats : null,
        currency: "GBP",
        note: hit
          ? `实测抓取：英国社区存在相关折扣讨论${
              stats
                ? `，零售中位数 £${stats.median.toFixed(2)}（均价 £${stats.average.toFixed(2)}）`
                : ""
            }`
          : "实测直连未检索到英国社区相关折扣帖（暂未收录）",
      },
      rawPrices: hit ? prices : [],
    };
  }

  // Channel 2 fallback
  const idxRes = await probePublicSearchIndex({
    domain: "hotukdeals.com",
    keyword: coreKw,
    region: "UK",
    currency: "GBP",
    serpApiKey,
  });

  if (idxRes.hit) {
    const stats = idxRes.priceStats;
    return {
      detail: {
        source: "HotUKDeals",
        hit: true,
        status: "hit",
        probeMethod: "search_index",
        methodLabel: "搜索索引命中",
        matchCount: idxRes.matchCount,
        medianPrice: stats?.median ?? null,
        averagePrice: stats?.average ?? null,
        maxPrice: stats?.max ?? null,
        priceStats: stats,
        currency: "GBP",
        note: `搜索索引命中（${idxRes.engineLabel}）：收录 HotUKDeals 相关帖子 ${
          idxRes.matchCount
        } 条${
          stats
            ? `，摘录中位数 £${stats.median.toFixed(2)}（均价 £${stats.average.toFixed(2)}）`
            : ""
        }`,
      },
      rawPrices: idxRes.rawPrices,
    };
  }

  return {
    detail: {
      source: "HotUKDeals",
      hit: false,
      status: res.status === 0 ? "unreachable" : "blocked",
      probeMethod: "none",
      methodLabel: "暂未收录",
      matchCount: 0,
      medianPrice: null,
      averagePrice: null,
      maxPrice: null,
      priceStats: null,
      currency: "GBP",
      note:
        res.status > 0
          ? `直连受防护拦截 (HTTP ${res.status})，公开索引暂未查到收录（配置本地代理或 SerpApi 可提升命中率）`
          : "直连与公开索引请求超时，暂未收录（配置 HTTPS_PROXY 后重试）",
    },
    rawPrices: [],
  };
}

/**
 * Dual-channel probe for mydealz.de computing median & average EUR price.
 */
async function probeMydealz(
  deKeyword: string,
  serpApiKey: string
): Promise<{ detail: SourceProbeDetail; rawPrices: number[] }> {
  if (!deKeyword) {
    return {
      detail: {
        source: "mydealz.de",
        hit: false,
        status: "skipped",
        probeMethod: "none",
        methodLabel: "暂未收录",
        matchCount: 0,
        medianPrice: null,
        averagePrice: null,
        maxPrice: null,
        priceStats: null,
        currency: "EUR",
        note: "未填写德国站核心词",
      },
      rawPrices: [],
    };
  }

  const coreKw = buildCoreSearchQuery(deKeyword, 4);
  const url = `https://www.mydealz.de/search?q=${encodeURIComponent(coreKw)}`;
  const res = await fetchHtmlWithOptionalProxy(
    url,
    { "Accept-Language": "de-DE,de;q=0.9,en;q=0.7" },
    6500
  );

  const directBlocked =
    res.status === 0 || isBotOrChallengePage(res.status, res.text);

  if (!directBlocked && res.ok) {
    const noResults =
      /keine deals gefunden|leider nichts gefunden|0 ergebnisse/i.test(
        res.text
      );
    const threadMatches = (
      res.text.match(/mydealz\.de\/deals\/|cept-tt|thread-title/gi) || []
    ).length;
    const prices = extractEurPrices(res.text);
    const stats = computePriceDistribution(prices);
    const hit = !noResults && (threadMatches >= 2 || prices.length >= 2);

    return {
      detail: {
        source: "mydealz.de",
        hit,
        status: hit ? "hit" : "miss",
        probeMethod: hit ? "direct" : "none",
        methodLabel: hit ? "实测抓取" : "暂未收录",
        matchCount: hit
          ? Math.max(Math.floor(threadMatches / 2), prices.length > 0 ? 1 : 0)
          : 0,
        medianPrice: hit ? stats?.median ?? null : null,
        averagePrice: hit ? stats?.average ?? null : null,
        maxPrice: hit ? stats?.max ?? null : null,
        priceStats: hit ? stats : null,
        currency: "EUR",
        note: hit
          ? `实测抓取：德国社区存在相关折扣帖${
              stats
                ? `，零售中位数 €${stats.median.toFixed(2)}（均价 €${stats.average.toFixed(2)}）`
                : ""
            }`
          : "实测直连未检索到德国社区相关讨论（暂未收录）",
      },
      rawPrices: hit ? prices : [],
    };
  }

  // Channel 2 fallback
  const idxRes = await probePublicSearchIndex({
    domain: "mydealz.de",
    keyword: coreKw,
    region: "DE",
    currency: "EUR",
    serpApiKey,
  });

  if (idxRes.hit) {
    const stats = idxRes.priceStats;
    return {
      detail: {
        source: "mydealz.de",
        hit: true,
        status: "hit",
        probeMethod: "search_index",
        methodLabel: "搜索索引命中",
        matchCount: idxRes.matchCount,
        medianPrice: stats?.median ?? null,
        averagePrice: stats?.average ?? null,
        maxPrice: stats?.max ?? null,
        priceStats: stats,
        currency: "EUR",
        note: `搜索索引命中（${idxRes.engineLabel}）：收录 mydealz.de 相关帖子 ${
          idxRes.matchCount
        } 条${
          stats
            ? `，摘录中位数 €${stats.median.toFixed(2)}（均价 €${stats.average.toFixed(2)}）`
            : ""
        }`,
      },
      rawPrices: idxRes.rawPrices,
    };
  }

  return {
    detail: {
      source: "mydealz.de",
      hit: false,
      status: res.status === 0 ? "unreachable" : "blocked",
      probeMethod: "none",
      methodLabel: "暂未收录",
      matchCount: 0,
      medianPrice: null,
      averagePrice: null,
      maxPrice: null,
      priceStats: null,
      currency: "EUR",
      note:
        res.status > 0
          ? `直连受防护拦截 (HTTP ${res.status})，公开索引暂未查到收录（配置本地代理或 SerpApi 可提升命中率）`
          : "直连与公开索引请求超时，暂未收录（配置 HTTPS_PROXY 后重试）",
    },
    rawPrices: [],
  };
}

/**
 * Dual-channel probe for idealo.de computing robust median, average, and range from real product quotes.
 */
async function probeIdealo(
  deKeyword: string,
  serpApiKey: string
): Promise<{ detail: SourceProbeDetail; rawPrices: number[] }> {
  if (!deKeyword) {
    return {
      detail: {
        source: "idealo.de",
        hit: false,
        status: "skipped",
        probeMethod: "none",
        methodLabel: "暂未收录",
        matchCount: 0,
        medianPrice: null,
        averagePrice: null,
        maxPrice: null,
        priceStats: null,
        currency: "EUR",
        note: "未填写德国站核心词",
      },
      rawPrices: [],
    };
  }

  const words = deKeyword
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);
  const candidateQueries = Array.from(
    new Set([
      buildCoreSearchQuery(deKeyword, 2),
      buildCoreSearchQuery(deKeyword, 3),
      words[1] || "",
      words[0] || "",
    ])
  ).filter(Boolean);

  let lastStatus = 0;
  let wasBlocked = false;
  let fallbackOfferHit: { query: string; count: number } | null = null;

  for (const q of candidateQueries) {
    const url = `https://www.idealo.de/preisvergleich/MainSearchProductCategory.html?q=${encodeURIComponent(
      q
    )}`;
    const res = await fetchHtmlWithOptionalProxy(
      url,
      { "Accept-Language": "de-DE,de;q=0.9,en;q=0.7" },
      7000
    );
    lastStatus = res.status;

    if (res.status === 0) break;
    if (isBotOrChallengePage(res.status, res.text)) {
      wasBlocked = true;
      break;
    }

    const noResults =
      /keine treffer|leider keine produkte|0 produkte gefunden/i.test(res.text);
    const offerMatches = (
      res.text.match(/OffersOfProduct|sr-resultList|offerList|resultItem/gi) ||
      []
    ).length;
    const productPrices = extractIdealoProductPrices(res.text);

    if (!noResults && productPrices.length >= 1) {
      const stats = computePriceDistribution(productPrices);
      return {
        detail: {
          source: "idealo.de",
          hit: true,
          status: "hit",
          probeMethod: "direct",
          methodLabel: "实测抓取",
          matchCount: stats?.sampleCount ?? productPrices.length,
          medianPrice: stats?.median ?? null,
          averagePrice: stats?.average ?? null,
          maxPrice: stats?.max ?? null,
          priceStats: stats,
          currency: "EUR",
          note: `实测抓取（关键词「${q}」）：德国比价网收录 ${
            stats?.sampleCount ?? productPrices.length
          } 条有效报价${
            stats
              ? `，中位数 €${stats.median.toFixed(2)}（均价 €${stats.average.toFixed(
                  2
                )} · 区间 €${stats.min.toFixed(2)}–€${stats.max.toFixed(2)}）`
              : ""
          }`,
        },
        rawPrices: productPrices,
      };
    }

    if (!noResults && offerMatches >= 4 && !fallbackOfferHit) {
      fallbackOfferHit = {
        query: q,
        count: Math.floor(offerMatches / 2),
      };
    }
  }

  if (fallbackOfferHit) {
    return {
      detail: {
        source: "idealo.de",
        hit: true,
        status: "hit",
        probeMethod: "direct",
        methodLabel: "实测抓取",
        matchCount: fallbackOfferHit.count,
        medianPrice: null,
        averagePrice: null,
        maxPrice: null,
        priceStats: null,
        currency: "EUR",
        note: `实测抓取（关键词「${fallbackOfferHit.query}」）：德国比价网收录相关目录`,
      },
      rawPrices: [],
    };
  }

  if (wasBlocked || lastStatus === 0) {
    const idxRes = await probePublicSearchIndex({
      domain: "idealo.de",
      keyword: candidateQueries[0] || deKeyword,
      region: "DE",
      currency: "EUR",
      serpApiKey,
    });
    if (idxRes.hit) {
      const stats = idxRes.priceStats;
      return {
        detail: {
          source: "idealo.de",
          hit: true,
          status: "hit",
          probeMethod: "search_index",
          methodLabel: "搜索索引命中",
          matchCount: idxRes.matchCount,
          medianPrice: stats?.median ?? null,
          averagePrice: stats?.average ?? null,
          maxPrice: stats?.max ?? null,
          priceStats: stats,
          currency: "EUR",
          note: `搜索索引命中（${idxRes.engineLabel}）：idealo.de 收录相关比价页面 ${
            idxRes.matchCount
          } 条${
            stats ? `，摘录中位数 €${stats.median.toFixed(2)}` : ""
          }`,
        },
        rawPrices: idxRes.rawPrices,
      };
    }
  }

  return {
    detail: {
      source: "idealo.de",
      hit: false,
      status: wasBlocked ? "blocked" : lastStatus === 0 ? "unreachable" : "miss",
      probeMethod: "none",
      methodLabel: "暂未收录",
      matchCount: 0,
      medianPrice: null,
      averagePrice: null,
      maxPrice: null,
      priceStats: null,
      currency: "EUR",
      note: wasBlocked
        ? `德国比价网返回防护拦截 (HTTP ${lastStatus})，暂未收录`
        : lastStatus === 0
        ? "德国比价网连接超时，暂未收录（可配置 HTTPS_PROXY 后重试）"
        : "德国比价网未命中对应产品目录（暂未收录）",
    },
    rawPrices: [],
  };
}

/**
 * Honest TikTok UK public search-index probe.
 */
async function probeTikTokUk(
  ukKeyword: string,
  serpApiKey: string
): Promise<SourceProbeDetail> {
  if (!ukKeyword) {
    return {
      source: "TikTok UK",
      hit: false,
      status: "skipped",
      probeMethod: "none",
      methodLabel: "暂未收录",
      matchCount: 0,
      medianPrice: null,
      averagePrice: null,
      maxPrice: null,
      priceStats: null,
      currency: null,
      note: "未填写英国站核心词",
    };
  }

  const shortKw = buildCoreSearchQuery(ukKeyword, 4);
  const [idxRes, googleSuggestRes] = await Promise.all([
    probePublicSearchIndex({
      domain: "tiktok.com",
      keyword: shortKw,
      region: "UK",
      currency: null,
      serpApiKey,
    }),
    fetchHtmlWithOptionalProxy(
      `https://suggestqueries.google.com/complete/search?client=firefox&gl=uk&q=${encodeURIComponent(
        `${shortKw} tiktok`
      )}`,
      { "Accept-Language": "en-GB,en;q=0.9" },
      4500
    ),
  ]);

  let googleTiktokSuggestions = 0;
  if (googleSuggestRes.ok) {
    try {
      const parsed = JSON.parse(googleSuggestRes.text) as unknown;
      if (Array.isArray(parsed) && Array.isArray(parsed[1])) {
        googleTiktokSuggestions = parsed[1].length;
      }
    } catch {
      // Ignore
    }
  }

  const hit = idxRes.hit || googleTiktokSuggestions >= 2;
  if (hit) {
    const parts: string[] = [];
    if (idxRes.hit) {
      parts.push(
        `${idxRes.engineLabel}收录 TikTok 内容 ${idxRes.matchCount} 条`
      );
    }
    if (googleTiktokSuggestions >= 2) {
      parts.push(`Google UK 社媒联想 ${googleTiktokSuggestions} 词`);
    }
    return {
      source: "TikTok UK",
      hit: true,
      status: "hit",
      probeMethod: "search_index",
      methodLabel: "搜索索引命中",
      matchCount: Math.max(idxRes.matchCount, googleTiktokSuggestions),
      medianPrice: null,
      averagePrice: null,
      maxPrice: null,
      priceStats: null,
      currency: null,
      note: `搜索索引命中：${parts.join(" · ")}`,
    };
  }

  return {
    source: "TikTok UK",
    hit: false,
    status:
      idxRes.networkBlocked && googleSuggestRes.status === 0
        ? "unreachable"
        : "miss",
    probeMethod: "none",
    methodLabel: "暂未收录",
    matchCount: 0,
    medianPrice: null,
    averagePrice: null,
    maxPrice: null,
    priceStats: null,
    currency: null,
    note:
      idxRes.networkBlocked && googleSuggestRes.status === 0
        ? "公开搜索索引暂未查到 TikTok 收录（配置本地代理或 SerpApi 后可增强社媒检索）"
        : "公开搜索索引暂未发现显著 TikTok UK 曝光（暂未收录）",
  };
}

function stripAppendedPriceSummary(text: string): string {
  return text
    .replace(/(?:；|\s)*英国站(?:最高零售价|零售中位数)参考[\s\S]*$/g, "")
    .replace(/(?:；|\s)*德国站(?:最高零售价|零售中位数)参考[\s\S]*$/g, "")
    .trim();
}

interface GoogleShoppingItem {
  title?: string;
  price?: string | number | { value?: number; raw?: string };
  extracted_price?: number;
  seller?: string;
  source?: string;
  merchant?: string;
}

interface GoogleShoppingResponse {
  shopping_results?: GoogleShoppingItem[];
  inline_shopping_results?: GoogleShoppingItem[];
}

function extractShoppingPrice(
  item: GoogleShoppingItem,
  currency: "GBP" | "EUR"
): number | null {
  if (
    typeof item.extracted_price === "number" &&
    Number.isFinite(item.extracted_price) &&
    item.extracted_price >= 3 &&
    item.extracted_price <= 1500
  ) {
    return Math.round(item.extracted_price * 100) / 100;
  }
  if (typeof item.price === "number" && Number.isFinite(item.price)) {
    if (item.price >= 3 && item.price <= 1500) {
      return Math.round(item.price * 100) / 100;
    }
    return null;
  }
  if (item.price && typeof item.price === "object") {
    const v = Number(item.price.value);
    if (Number.isFinite(v) && v >= 3 && v <= 1500) {
      return Math.round(v * 100) / 100;
    }
    if (typeof item.price.raw === "string") {
      const parsed =
        currency === "GBP"
          ? extractGbpPrices(item.price.raw)
          : extractEurPrices(item.price.raw);
      return parsed[0] ?? null;
    }
  }
  if (typeof item.price === "string") {
    const parsed =
      currency === "GBP"
        ? extractGbpPrices(item.price)
        : extractEurPrices(item.price);
    if (parsed[0] !== undefined) return parsed[0];
    // Plain decimal fallback
    const cleaned = item.price.replace(/[^0-9.,]/g, "").replace(",", ".");
    const n = Number.parseFloat(cleaned);
    if (Number.isFinite(n) && n >= 3 && n <= 1500) {
      return Math.round(n * 100) / 100;
    }
  }
  return null;
}

async function probeLocalGoogleShopping(params: {
  ukKeyword: string;
  deKeyword: string;
}): Promise<{
  detail: SourceProbeDetail;
  ukStats: PriceDistributionStats | null;
  deStats: PriceDistributionStats | null;
  ukCount: number;
  ukMerchants: number;
  deCount: number;
  deMerchants: number;
  used: boolean;
  notice?: string;
}> {
  const ukQ = params.ukKeyword ? buildCoreSearchQuery(params.ukKeyword, 5) : "";
  const deQ = params.deKeyword ? buildCoreSearchQuery(params.deKeyword, 5) : "";

  if (!ukQ && !deQ) {
    return {
      detail: {
        source: "Google Shopping",
        hit: false,
        status: "skipped",
        probeMethod: "none",
        methodLabel: "暂未收录",
        matchCount: 0,
        medianPrice: null,
        averagePrice: null,
        maxPrice: null,
        priceStats: null,
        currency: null,
        note: "未填写英德核心词",
      },
      ukStats: null,
      deStats: null,
      ukCount: 0,
      ukMerchants: 0,
      deCount: 0,
      deMerchants: 0,
      used: false,
    };
  }

  // Zero-cost Local Google Shopping Scraper (`omkarcloud/google-scraper` on localhost:8002)
  const [localUkShop, localDeShop] = await Promise.all([
    ukQ
      ? fetchLocalGoogleShopping({ keyword: ukQ, geo: "GB" })
      : Promise.resolve({ ok: false, prices: [] as number[], resultCount: 0 }),
    deQ
      ? fetchLocalGoogleShopping({ keyword: deQ, geo: "DE" })
      : Promise.resolve({ ok: false, prices: [] as number[], resultCount: 0 }),
  ]);

  if (localUkShop.ok || localDeShop.ok) {
    const ukStats =
      localUkShop.prices.length > 0
        ? computePriceDistribution(localUkShop.prices)
        : null;
    const deStats =
      localDeShop.prices.length > 0
        ? computePriceDistribution(localDeShop.prices)
        : null;
    const totalCount = localUkShop.resultCount + localDeShop.resultCount;
    const primaryStats = ukStats || deStats;
    return {
      detail: {
        source: "Google Shopping",
        hit: totalCount > 0,
        status: totalCount > 0 ? "hit" : "miss",
        probeMethod: "local_shopping",
        methodLabel: "本地开源 · Google Shopping 实测",
        matchCount: totalCount,
        medianPrice: primaryStats?.median ?? null,
        averagePrice: primaryStats?.average ?? null,
        maxPrice: primaryStats?.max ?? null,
        priceStats: primaryStats,
        currency: ukStats ? "GBP" : deStats ? "EUR" : null,
        note: `本地零成本 Google Shopping 实测（0 额度消耗）：采集 ${totalCount} 条商品报价${
          ukStats ? ` · UK 中位 £${ukStats.median.toFixed(2)}` : ""
        }${deStats ? ` · DE 中位 €${deStats.median.toFixed(2)}` : ""}`,
      },
      ukStats,
      deStats,
      ukCount: localUkShop.resultCount,
      ukMerchants: localUkShop.resultCount,
      deCount: localDeShop.resultCount,
      deMerchants: localDeShop.resultCount,
      used: true,
      notice: "本地开源 Google 服务（8002）已返回免费 Shopping 价格带（0 成本）",
    };
  }

  return {
    detail: {
      source: "Google Shopping",
      hit: false,
      status: "skipped",
      probeMethod: "none",
      methodLabel: "暂未收录",
      matchCount: 0,
      medianPrice: null,
      averagePrice: null,
      maxPrice: null,
      priceStats: null,
      currency: null,
      note: "本地开源 Google 服务（localhost:8002）未启动，已跳过 Google Shopping 探测，自动优先采用免费社区/竞品价带",
    },
    ukStats: null,
    deStats: null,
    ukCount: 0,
    ukMerchants: 0,
    deCount: 0,
    deMerchants: 0,
    used: false,
  };
}

/**
 * Full automatic dual-channel off-site signal detection computing retail MEDIAN & AVERAGE
 * reference prices (filtering out < £3 / < €3 accessories), enhanced by SearchApi Google Shopping.
 */
export async function detectOffsiteSignals(params: {
  ukKeyword: string;
  deKeyword: string;
  productName?: string;
  trendStatus?: ResearchFormInput["trendStatus"];
  peakMonths?: string;
  existingSources?: string[];
  existingMaxPriceGbp?: number | null;
  existingMaxPriceEur?: number | null;
  existingNotes?: string;
  ukTargetPriceGbp?: number;
  deTargetPriceEur?: number;
  competitors?: CompetitorInput[];
  preserveRadarContext?: boolean;
  forceRefresh?: boolean;
}): Promise<OffsiteSignalResult> {
  const ukKeyword = params.ukKeyword.trim();
  const deKeyword = params.deKeyword.trim();
  const proxyUsed = Boolean((await resolveEffectiveProxyUrl()).url);
  const serpApiKey = await getConfiguredSerpApiKey();
  const checkedAt = new Date().toISOString().slice(0, 16).replace("T", " ");

  const [shoppingOut, tiktokProbe, hukdOut, mydealzOut, idealoOut] =
    await Promise.all([
      probeLocalGoogleShopping({
        ukKeyword,
        deKeyword,
      }),
      probeTikTokUk(ukKeyword, serpApiKey),
      probeHotUKDeals(ukKeyword, serpApiKey),
      probeMydealz(deKeyword, serpApiKey),
      probeIdealo(deKeyword, serpApiKey),
    ]);

  const shoppingProbe = shoppingOut.detail;
  const hukdProbe = hukdOut.detail;
  const mydealzProbe = mydealzOut.detail;
  const idealoProbe = idealoOut.detail;

  const probeDetails: SourceProbeDetail[] = [
    shoppingProbe,
    tiktokProbe,
    hukdProbe,
    mydealzProbe,
    idealoProbe,
  ];

  // Strictly honest hits only
  const offsiteSources = probeDetails
    .filter((p) => p.hit)
    .map((p) => p.source);

  const sourceMethods: Partial<Record<OffsiteSourceName, ProbeMethodLabel>> = {};
  for (const p of probeDetails) {
    sourceMethods[p.source] = p.methodLabel;
  }

  // Competitor price distributions (filtered >= 3)
  const comps = params.competitors ?? [];
  const ukCompStats = getCompetitorPriceDistributionBySite(comps, "UK");
  const deCompStats = getCompetitorPriceDistributionBySite(comps, "DE");

  // 1. UK GBP Retail Median & Average Reference (Priority: SearchApi Google Shopping -> HotUKDeals -> Competitors -> Existing)
  let gbpPriceStats: PriceDistributionStats | null = null;
  let offsiteMaxPriceGbp: number | null = null;
  let gbpPriceSource = "暂无英国参考价";

  if (shoppingOut.ukStats) {
    gbpPriceStats = shoppingOut.ukStats;
    offsiteMaxPriceGbp = shoppingOut.ukStats.median;
    gbpPriceSource = `本地开源 · Google Shopping UK 实测（${gbpPriceStats.sampleCount} 样本）`;
  } else if (hukdProbe.priceStats) {
    gbpPriceStats = hukdProbe.priceStats;
    offsiteMaxPriceGbp = hukdProbe.priceStats.median;
    gbpPriceSource =
      hukdProbe.probeMethod === "search_index"
        ? `来自 HotUKDeals 搜索索引（${gbpPriceStats.sampleCount} 样本）`
        : `来自 HotUKDeals 实测（${gbpPriceStats.sampleCount} 样本）`;
  } else if (ukCompStats) {
    gbpPriceStats = ukCompStats;
    offsiteMaxPriceGbp = ukCompStats.median;
    gbpPriceSource = `参考英国站内竞品样本（${ukCompStats.sampleCount} 款）`;
  } else if (params.existingMaxPriceGbp && params.existingMaxPriceGbp >= 3) {
    const val = Math.round(params.existingMaxPriceGbp * 100) / 100;
    offsiteMaxPriceGbp = val;
    gbpPriceStats = {
      median: val,
      average: val,
      min: val,
      max: val,
      sampleCount: 1,
    };
    gbpPriceSource = "来自雷达参考价带";
  } else if (params.ukTargetPriceGbp && params.ukTargetPriceGbp >= 3) {
    const val = Math.round(params.ukTargetPriceGbp * 100) / 100;
    offsiteMaxPriceGbp = val;
    gbpPriceStats = {
      median: val,
      average: val,
      min: val,
      max: val,
      sampleCount: 1,
    };
    gbpPriceSource = "参考英国预期售价";
  }

  // 2. DE EUR Retail Median & Average Reference (Priority: SearchApi Google Shopping -> idealo/mydealz -> Competitors -> Existing)
  let eurPriceStats: PriceDistributionStats | null = null;
  let offsiteMaxPriceEur: number | null = null;
  let eurPriceSource = "暂无德国参考价";

  const deOffsiteRawPrices = [...idealoOut.rawPrices, ...mydealzOut.rawPrices];
  const deOffsiteStats = computePriceDistribution(deOffsiteRawPrices);
  if (shoppingOut.deStats) {
    eurPriceStats = shoppingOut.deStats;
    offsiteMaxPriceEur = shoppingOut.deStats.median;
    eurPriceSource = `本地开源 · Google Shopping DE 实测（${eurPriceStats.sampleCount} 样本）`;
  } else if (deOffsiteStats) {
    eurPriceStats = deOffsiteStats;
    offsiteMaxPriceEur = deOffsiteStats.median;
    const hitSources: string[] = [];
    if (idealoOut.rawPrices.length > 0) hitSources.push("idealo.de");
    if (mydealzOut.rawPrices.length > 0) hitSources.push("mydealz.de");
    const methodWord =
      idealoProbe.probeMethod === "search_index" &&
      mydealzOut.rawPrices.length === 0
        ? "搜索索引"
        : "实测";
    eurPriceSource = `来自 ${hitSources.join(" / ")} ${methodWord}（${
      deOffsiteStats.sampleCount
    } 样本）`;
  } else if (deCompStats) {
    eurPriceStats = deCompStats;
    offsiteMaxPriceEur = deCompStats.median;
    eurPriceSource = `参考德国站内竞品样本（${deCompStats.sampleCount} 款）`;
  } else if (params.existingMaxPriceEur && params.existingMaxPriceEur >= 3) {
    const val = Math.round(params.existingMaxPriceEur * 100) / 100;
    offsiteMaxPriceEur = val;
    eurPriceStats = {
      median: val,
      average: val,
      min: val,
      max: val,
      sampleCount: 1,
    };
    eurPriceSource = "来自雷达参考价带";
  } else if (params.deTargetPriceEur && params.deTargetPriceEur >= 3) {
    const val = Math.round(params.deTargetPriceEur * 100) / 100;
    offsiteMaxPriceEur = val;
    eurPriceStats = {
      median: val,
      average: val,
      min: val,
      max: val,
      sampleCount: 1,
    };
    eurPriceSource = "参考德国预期售价";
  }

  const prevParsed = params.existingNotes
    ? parseOffsiteNotesToStructured(params.existingNotes, {
        name: params.productName,
        ukKeyword,
        deKeyword,
        trendStatus: params.trendStatus,
        peakMonths: params.peakMonths,
        offsiteSources,
        offsiteMaxPriceGbp,
        offsiteMaxPriceEur,
        competitors: comps,
      })
    : null;

  const hasRadarOrigin = Boolean(
    params.existingNotes &&
      /【衍生转化逻辑】|【灵感雷达来源】/.test(params.existingNotes)
  );

  const shoppingHits = probeDetails
    .filter((p) => p.hit && p.probeMethod === "local_shopping")
    .map((p) => `${p.source}(${p.methodLabel})`);
  const directHits = probeDetails
    .filter((p) => p.hit && p.probeMethod === "direct")
    .map((p) => `${p.source}(实测抓取)`);
  const indexHits = probeDetails
    .filter((p) => p.hit && p.probeMethod === "search_index")
    .map((p) => `${p.source}(搜索索引命中)`);
  const allHitTags = [...shoppingHits, ...directHits, ...indexHits];

  const hitSummary =
    allHitTags.length > 0
      ? `站外自动探测命中 ${allHitTags.join("、")}（${
          offsiteSources.length
        }/5 站外来源，站外热度 +15 分）`
      : `站外探测暂未检索到有效收录（0/5 命中，站外热度基础 +5 分${
          probeDetails.some(
            (p) => p.status === "blocked" || p.status === "unreachable"
          )
            ? "；部分海外站点受防护或网络限制，启动本地 8002 开源服务或配置代理后可增强"
            : ""
        }）`;

  const trendLabel = params.trendStatus
    ? TREND_LABELS[params.trendStatus]
    : "平稳刚需";

  const searchStrength = `${hitSummary}；Google Trends 呈「${trendLabel}」态势${
    params.peakMonths ? `（旺季 ${params.peakMonths}）` : ""
  }。`;

  const conversionLogic =
    hasRadarOrigin && prevParsed?.conversionLogic
      ? prevParsed.conversionLogic
      : `英国核心词「${ukKeyword || "待补充"}」与德国核心词「${
          deKeyword || "待补充"
        }」属于明确功能导向检索，站外社区讨论与比价行为直接推动买家进入亚马逊核验评论星级与次日达时效，高转化关键在于首图直击核心痛点与清晰参数标注。`;

  const priceSummaryParts: string[] = [];
  if (gbpPriceStats) {
    priceSummaryParts.push(
      `英国站零售中位数参考 £${gbpPriceStats.median.toFixed(
        2
      )}（均价 £${gbpPriceStats.average.toFixed(
        2
      )} · 区间 £${gbpPriceStats.min.toFixed(0)}–£${gbpPriceStats.max.toFixed(
        0
      )}，${gbpPriceSource}）`
    );
  }
  if (eurPriceStats) {
    priceSummaryParts.push(
      `德国站零售中位数参考 €${eurPriceStats.median.toFixed(
        2
      )}（均价 €${eurPriceStats.average.toFixed(
        2
      )} · 区间 €${eurPriceStats.min.toFixed(0)}–€${eurPriceStats.max.toFixed(
        0
      )}，${eurPriceSource}）`
    );
  }

  const baseRadarContext =
    hasRadarOrigin && prevParsed?.marketContext && params.preserveRadarContext
      ? stripAppendedPriceSummary(prevParsed.marketContext)
      : "";

  const marketContext = baseRadarContext
    ? `${baseRadarContext}${
        priceSummaryParts.length > 0 ? `；${priceSummaryParts.join("，")}。` : ""
      }`
    : `${
        priceSummaryParts.length > 0
          ? `${priceSummaryParts.join("；")}。`
          : "英德站外零售中位数待结合竞品核验。"
      }已剔除 < £3 / < €3 低价配件干扰，建议在区块 C 围绕英德中位数附近定位预期售价，并叠加微创新配件向上溢价 10%–20% 守住健康毛利。`;

  const sellingPoint =
    hasRadarOrigin && prevParsed?.sellingPoint
      ? prevParsed.sellingPoint
      : `建议在「${
          params.productName || ukKeyword || deKeyword || "目标品类"
        }」基础功能之上叠加高频刚需配件或材质加厚升级，配齐英德双语彩盒与合规标识，精准卡位中高端价格带规避白牌低价内卷。`;

  const structuredInsights: StructuredOffsiteInsights = {
    searchStrength,
    conversionLogic,
    marketContext,
    sellingPoint,
    gbpPriceSource,
    eurPriceSource,
    gbpPriceStats,
    eurPriceStats,
    sourceMethods,
    checkedAt,
  };

  const offsiteNotes = serializeStructuredOffsiteNotes(structuredInsights);

  return {
    offsiteSources,
    offsiteMaxPriceGbp,
    offsiteMaxPriceEur,
    gbpPriceStats,
    eurPriceStats,
    gbpPriceSource,
    eurPriceSource,
    offsiteNotes,
    structuredInsights,
    probeDetails,
    proxyUsed,
    checkedAt,
  };
}
