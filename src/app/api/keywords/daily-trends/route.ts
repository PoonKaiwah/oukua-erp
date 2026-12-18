import { NextRequest, NextResponse } from "next/server";
import { fetchTextWithOptionalProxy } from "@/lib/proxy-fetch";
import { translateBatchServer } from "@/lib/translate-server";
import { invokeConfiguredAiJson } from "@/lib/ai-forecast";
import {
  filterGoogleTrendCandidates,
  type FilteredOutEntry,
} from "@/lib/trends-noise-filter";
import { readTrendsCustomBlocklist } from "@/lib/trends-blocklist-server";

export const dynamic = "force-dynamic";

interface DailyTrendRssItem {
  id: string;
  site: "UK" | "DE";
  term: string;
  zhTerm: string;
  approxTraffic: string;
  pubDate: string;
  newsTitle: string;
  newsSnippet?: string;
  isPhysicalProduct?: boolean;
  productAngle?: string;
}

function decodeXml(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

function extractTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return m ? decodeXml(m[1]) : "";
}

async function fetchRssForGeo(geo: "GB" | "DE"): Promise<DailyTrendRssItem[]> {
  const site: "UK" | "DE" = geo === "DE" ? "DE" : "UK";
  const url = `https://trends.google.com/trending/rss?geo=${geo}`;
  const res = await fetchTextWithOptionalProxy(
    url,
    {
      Accept: "application/rss+xml, application/xml, text/xml, */*",
      "Accept-Language": geo === "DE" ? "de-DE,de;q=0.9" : "en-GB,en;q=0.9",
    },
    10000
  );
  if (!res.ok || !res.text) return [];

  const items: DailyTrendRssItem[] = [];
  const itemMatches = res.text.match(/<item>[\s\S]*?<\/item>/gi) || [];

  itemMatches.slice(0, 20).forEach((block, idx) => {
    const term = extractTag(block, "title");
    if (!term) return;
    const approxTraffic = extractTag(block, "ht:approx_traffic") || "飙升中";
    const pubDate = extractTag(block, "pubDate");
    const newsTitle = extractTag(block, "ht:news_item_title");
    const newsSnippet = extractTag(block, "ht:news_item_snippet");
    items.push({
      id: `rss-${site}-${idx}-${term}`,
      site,
      term,
      zhTerm: "",
      approxTraffic,
      pubDate,
      newsTitle,
      newsSnippet,
    });
  });

  return items;
}

async function handleDailyTrends(params: {
  market: "UK" | "DE" | "UK_DE";
  filterWithAi: boolean;
}) {
  const geos: Array<"GB" | "DE"> =
    params.market === "UK"
      ? ["GB"]
      : params.market === "DE"
      ? ["DE"]
      : ["GB", "DE"];

  const [perGeo, customBlocklist] = await Promise.all([
    Promise.all(geos.map((g) => fetchRssForGeo(g))),
    readTrendsCustomBlocklist(),
  ]);
  const rawItems = perGeo.flat();

  const l1Result = filterGoogleTrendCandidates(
    rawItems.map((it) => ({
      ...it,
      newsTitles: it.newsTitle ? [it.newsTitle] : [],
      newsSnippets: it.newsSnippet ? [it.newsSnippet] : [],
    })),
    params.market === "DE" ? "DE" : "GB",
    { customBlocklist }
  );
  let items: DailyTrendRssItem[] = l1Result.kept.map(
    ({ newsTitles: _nt, newsSnippets: _ns, ...rest }) => {
      void _nt;
      void _ns;
      return rest;
    }
  );
  const filteredOut: FilteredOutEntry[] = l1Result.filteredOut;

  // Translate all RSS terms via shared cache/translator
  if (items.length > 0) {
    try {
      const tr = await translateBatchServer(
        items.map((it) => ({
          text: it.term,
          lang: it.site === "DE" ? ("de" as const) : ("en" as const),
        })),
        { maxItems: 50 }
      );
      items = items.map((it) => ({
        ...it,
        zhTerm: tr.translations[it.term] || it.term,
      }));
    } catch {
      items = items.map((it) => ({ ...it, zhTerm: it.term }));
    }
  }

  let aiFiltered = false;
  let aiNotice = "";

  if (params.filterWithAi && items.length > 0) {
    const listed = items
      .map(
        (it, idx) =>
          `[${idx}] (${it.site}) ${it.term} | 热度 ${it.approxTraffic}${
            it.newsTitle ? ` | 新闻: ${it.newsTitle.slice(0, 80)}` : ""
          }`
      )
      .join("\n");

    const prompt = `你是亚马逊英国站与德国站选品顾问。以下是今日 Google Trends 官方每日热搜词列表：
${listed}

请筛选出**能转化为实体电商商品或周边消费品**的词条（剔除纯政治、球赛比分、明星八卦、纯软件新闻），为每个可卖货的词条给出简短的实体选品切入建议（15-35字）。

严格返回纯 JSON：
{
  "matches": [
    { "index": 0, "productAngle": "具体可售实体商品切入角度（中文）" }
  ]
}`;

    const aiRes = await invokeConfiguredAiJson<{
      matches?: Array<{ index?: number; productAngle?: string }>;
    }>(prompt, { timeoutMs: 30000, taskProfile: "fast" });

    if (aiRes.ok && Array.isArray(aiRes.data?.matches)) {
      const byIdx = new Map<number, string>();
      for (const m of aiRes.data.matches) {
        const idx = Number(m?.index);
        if (Number.isInteger(idx) && idx >= 0 && idx < items.length) {
          byIdx.set(idx, String(m?.productAngle || "存在实体商品衍生需求").trim());
        }
      }
      items = items.map((it, idx) => ({
        ...it,
        isPhysicalProduct: byIdx.has(idx),
        productAngle: byIdx.get(idx) || "",
      }));
      aiFiltered = true;
      aiNotice = `已由 ${aiRes.model || "gemini-4-hydrogen"} 从 ${
        items.length
      } 条热搜中筛出 ${byIdx.size} 条可售实体商品/周边机会。`;
    } else {
      aiNotice = aiRes.error
        ? `AI 过滤暂未执行（${aiRes.error}），已保留完整官方每日热搜榜。`
        : "AI 过滤暂未执行，已展示完整官方每日热搜榜。";
    }
  }

  return NextResponse.json({
    ok: true,
    market: params.market,
    count: items.length,
    filteredCount: filteredOut.length,
    filteredOut,
    aiFiltered,
    aiNotice,
    updatedAt: new Date().toISOString(),
    items,
  });
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const rawMarket = (sp.get("market") || "UK_DE").toUpperCase();
    const market: "UK" | "DE" | "UK_DE" =
      rawMarket === "UK" ? "UK" : rawMarket === "DE" ? "DE" : "UK_DE";
    const filterWithAi = sp.get("aiFilter") === "1";
    return await handleDailyTrends({ market, filterWithAi });
  } catch (error) {
    console.error("GET /api/keywords/daily-trends error:", error);
    return NextResponse.json(
      { error: "拉取 Google Trends 官方每日热搜 RSS 失败。" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      market?: string;
      filterWithAi?: boolean;
    };
    const rawMarket = String(body?.market || "UK_DE").toUpperCase();
    const market: "UK" | "DE" | "UK_DE" =
      rawMarket === "UK" ? "UK" : rawMarket === "DE" ? "DE" : "UK_DE";
    return await handleDailyTrends({
      market,
      filterWithAi: Boolean(body?.filterWithAi),
    });
  } catch (error) {
    console.error("POST /api/keywords/daily-trends error:", error);
    return NextResponse.json(
      { error: "拉取 Google Trends 官方每日热搜 RSS 失败。" },
      { status: 500 }
    );
  }
}
