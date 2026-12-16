import { NextRequest, NextResponse } from "next/server";
import { fetchTextWithOptionalProxy } from "@/lib/proxy-fetch";
import { translateBatchServer } from "@/lib/translate-server";

export const dynamic = "force-dynamic";

const AMAZON_MID = {
  UK: {
    host: "completion.amazon.co.uk",
    mid: "A1F83G8C2ARO7P",
    lang: "en" as const,
  },
  DE: {
    host: "completion.amazon.de",
    mid: "A1PA6795UKMFR9",
    lang: "de" as const,
  },
};

async function fetchAmazonSuggestionsOnce(
  site: "UK" | "DE",
  prefix: string
): Promise<string[]> {
  const cfg = AMAZON_MID[site];
  const url = `https://${cfg.host}/api/2017/suggestions?mid=${cfg.mid}&alias=aps&prefix=${encodeURIComponent(
    prefix
  )}`;
  const reqHeaders = {
    "User-Agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    Accept: "application/json, text/plain, */*",
    "Accept-Language": site === "DE" ? "de-DE,de;q=0.9" : "en-GB,en;q=0.9",
  };

  let rawText = "";
  try {
    const directRes = await fetch(url, {
      method: "GET",
      headers: reqHeaders,
      signal: AbortSignal.timeout(4000),
    });
    if (directRes.ok) {
      rawText = await directRes.text();
    }
  } catch {
    // Fall through to proxy-aware fetch
  }

  if (!rawText) {
    const res = await fetchTextWithOptionalProxy(url, reqHeaders, 5000);
    if (res.ok && res.text) rawText = res.text;
  }

  if (!rawText) return [];
  try {
    const parsed = JSON.parse(rawText) as {
      suggestions?: Array<{ value?: string }>;
    };
    return (parsed.suggestions || [])
      .map((s) => String(s?.value || "").trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function runSiteSuggest(
  site: "UK" | "DE",
  prefix: string,
  mode: "quick" | "az"
): Promise<Array<{ keyword: string; site: "UK" | "DE"; bucket: string }>> {
  const seen = new Set<string>();
  const out: Array<{ keyword: string; site: "UK" | "DE"; bucket: string }> = [];

  const pushAll = (terms: string[], bucket: string) => {
    for (const t of terms) {
      const key = t.toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push({ keyword: t, site, bucket });
    }
  };

  const baseTerms = await fetchAmazonSuggestionsOnce(site, prefix);
  pushAll(baseTerms, "核心热词");

  if (mode === "quick") {
    return out.slice(0, 10);
  }

  // Deep a-z expansion: query `prefix + a` .. `prefix + z` in concurrent batches of 6
  const letters = "abcdefghijklmnopqrstuvwxyz".split("");
  const chunkSize = 6;
  for (let i = 0; i < letters.length; i += chunkSize) {
    const slice = letters.slice(i, i + chunkSize);
    const results = await Promise.all(
      slice.map(async (ch) => ({
        ch,
        terms: await fetchAmazonSuggestionsOnce(site, `${prefix} ${ch}`),
      }))
    );
    for (const r of results) {
      pushAll(r.terms, r.ch.toUpperCase());
    }
  }

  return out;
}

async function handleSuggest(params: {
  prefix: string;
  market: "UK" | "DE" | "UK_DE";
  mode: "quick" | "az";
  translate?: boolean;
}) {
  const prefix = params.prefix.trim();
  if (!prefix) {
    return NextResponse.json(
      { error: "请输入英文或德文词根（如 draught excluder / gartenschlauch）" },
      { status: 400 }
    );
  }

  const sites: Array<"UK" | "DE"> =
    params.market === "UK"
      ? ["UK"]
      : params.market === "DE"
      ? ["DE"]
      : ["UK", "DE"];

  const perSite = await Promise.all(
    sites.map((s) => runSiteSuggest(s, prefix, params.mode))
  );
  const combined = perSite.flat();

  // Translate top terms via shared SQLite TranslationCache + gemini-4-hydrogen (fallback free translate)
  let translations: Record<string, string> = {};
  let translateProvider = "none";
  if (params.translate !== false && combined.length > 0) {
    const batchItems = combined.slice(0, 120).map((item) => ({
      text: item.keyword,
      lang: item.site === "DE" ? ("de" as const) : ("en" as const),
    }));
    try {
      const tr = await translateBatchServer(batchItems, { maxItems: 120 });
      translations = tr.translations;
      translateProvider = tr.stats.provider;
    } catch {
      // Non-fatal: still return raw official Amazon suggestions
    }
  }

  const items = combined.map((item, idx) => ({
    id: `${item.site}-${idx}-${item.keyword}`,
    site: item.site,
    bucket: item.bucket,
    keyword: item.keyword,
    zhMeaning: translations[item.keyword] || "",
  }));

  return NextResponse.json({
    ok: true,
    prefix,
    market: params.market,
    mode: params.mode,
    totalCount: items.length,
    translateProvider,
    items,
  });
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const prefix = sp.get("prefix") || sp.get("q") || "";
    const rawMarket = (sp.get("market") || "UK").toUpperCase();
    const market: "UK" | "DE" | "UK_DE" =
      rawMarket === "DE" ? "DE" : rawMarket === "UK_DE" ? "UK_DE" : "UK";
    const mode = sp.get("mode") === "az" ? "az" : "quick";
    return await handleSuggest({ prefix, market, mode });
  } catch (error) {
    console.error("GET /api/keywords/amazon-suggest error:", error);
    return NextResponse.json(
      { error: "拉取亚马逊官方联想词失败，请稍后重试。" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      prefix?: string;
      seed?: string;
      q?: string;
      market?: string;
      site?: string;
      mode?: string;
      translate?: boolean;
    };
    const rawMarket = String(body?.market || body?.site || "UK").toUpperCase();
    const market: "UK" | "DE" | "UK_DE" =
      rawMarket === "DE" ? "DE" : rawMarket === "UK_DE" ? "UK_DE" : "UK";
    const mode = body?.mode === "az" ? "az" : "quick";
    return await handleSuggest({
      prefix: String(body?.prefix || body?.seed || body?.q || ""),
      market,
      mode,
      translate: body?.translate,
    });
  } catch (error) {
    console.error("POST /api/keywords/amazon-suggest error:", error);
    return NextResponse.json(
      { error: "拉取亚马逊官方联想词失败，请稍后重试。" },
      { status: 500 }
    );
  }
}
