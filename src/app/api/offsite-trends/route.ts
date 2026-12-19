import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  analyzeTrendSeries,
  type TrendDataset,
  type TrendPoint,
} from "@/lib/trends";
import { inferSeasonality } from "@/lib/seasonality";
import { fetchTextWithOptionalProxy } from "@/lib/proxy-fetch";
import { fetchLocalGoogleTrends } from "@/lib/local-scrapers";
import { fetchDirectGoogleTrends } from "@/lib/trends-direct-server";

export const dynamic = "force-dynamic";

interface TrendsTimelineItem {
  date?: string;
  timestamp?: string | number;
  value?: string | number;
  extracted_value?: number;
  values?: Array<{
    query?: string;
    value?: string | number;
    extracted_value?: number;
  }>;
}

interface TrendsApiResponse {
  error?: string;
  interest_over_time?: {
    timeline_data?: TrendsTimelineItem[];
  };
}

function formatTimelineDate(item: TrendsTimelineItem): string {
  if (item.timestamp !== undefined && item.timestamp !== null) {
    const rawNum = Number(item.timestamp);
    if (Number.isFinite(rawNum) && rawNum > 0) {
      const ms = rawNum > 1e12 ? rawNum : rawNum * 1000;
      return new Date(ms).toISOString().slice(0, 10);
    }
  }
  const rawDate = String(item.date || "").trim();
  if (!rawDate) return "";

  const rangeStart = rawDate.match(
    /^([A-Za-z]{3,9}\s+\d{1,2})\s*[–—-]\s*(?:[A-Za-z]{3,9}\s+)?\d{1,2},?\s*(\d{4})/
  );
  if (rangeStart) {
    const parsed = Date.parse(`${rangeStart[1]}, ${rangeStart[2]}`);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString().slice(0, 10);
    }
  }
  const singleParsed = Date.parse(rawDate);
  if (!Number.isNaN(singleParsed) && /\d{4}/.test(rawDate)) {
    return new Date(singleParsed).toISOString().slice(0, 10);
  }
  return rawDate;
}

function extractValue(item: TrendsTimelineItem): number | null {
  const first = item.values?.[0];
  if (first) {
    if (
      typeof first.extracted_value === "number" &&
      Number.isFinite(first.extracted_value)
    ) {
      return first.extracted_value;
    }
    const raw = String(first.value ?? "").trim();
    if (raw === "<1" || raw === "< 1") return 0.5;
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  if (
    typeof item.extracted_value === "number" &&
    Number.isFinite(item.extracted_value)
  ) {
    return item.extracted_value;
  }
  if (item.value !== undefined) {
    const raw = String(item.value).trim();
    if (raw === "<1" || raw === "< 1") return 0.5;
    const n = Number(raw);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function parseTimelinePoints(
  data?: TrendsApiResponse
): Array<{ date: string; value: number }> {
  const timeline = data?.interest_over_time?.timeline_data ?? [];
  const points: Array<{ date: string; value: number }> = [];
  for (const item of timeline) {
    const date = formatTimelineDate(item);
    const val = extractValue(item);
    if (date && val !== null) {
      points.push({ date, value: val });
    }
  }
  return points;
}

async function fetchSerpTrendsForGeo(
  keyword: string,
  geo: "GB" | "DE" | "US",
  apiKey: string,
  dateRange = "today 5-y"
): Promise<Array<{ date: string; value: number }>> {
  const params = new URLSearchParams({
    engine: "google_trends",
    q: keyword,
    geo,
    date: dateRange,
    data_type: "TIMESERIES",
    api_key: apiKey,
  });

  const url = `https://serpapi.com/search.json?${params.toString()}`;
  const res = await fetchTextWithOptionalProxy(
    url,
    { Accept: "application/json" },
    20000
  );

  if (!res.ok) {
    throw new Error(res.error || `SerpApi 请求失败 (HTTP ${res.status})`);
  }

  const data = JSON.parse(res.text) as TrendsApiResponse;
  if (data.error) {
    throw new Error(data.error);
  }
  return parseTimelinePoints(data);
}

function mergeUkDeSeries(
  ukSeries: Array<{ date: string; value: number }>,
  deSeries: Array<{ date: string; value: number }>
): TrendPoint[] {
  const map = new Map<string, { uk?: number; de?: number }>();
  for (const p of ukSeries) {
    const prev = map.get(p.date) ?? {};
    map.set(p.date, { ...prev, uk: p.value });
  }
  for (const p of deSeries) {
    const prev = map.get(p.date) ?? {};
    map.set(p.date, { ...prev, de: p.value });
  }

  const sortedDates = Array.from(map.keys()).sort();
  return sortedDates.map((date) => {
    const entry = map.get(date)!;
    const ukVal = entry.uk ?? null;
    const deVal = entry.de ?? null;
    const combined =
      ukVal !== null && deVal !== null
        ? Math.round(((ukVal + deVal) / 2) * 10) / 10
        : ukVal ?? deVal ?? 0;

    return {
      date,
      uk: ukVal,
      de: deVal,
      value: combined,
    };
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      ukKeyword?: string;
      deKeyword?: string;
      usKeyword?: string;
      mode?: "UK_DE" | "US_CHECK";
      timeframe?: "today 5-y" | "today 12-m";
      forceRefresh?: boolean;
    };

    const mode = body?.mode === "US_CHECK" ? "US_CHECK" : "UK_DE";
    const timeframe: "today 5-y" | "today 12-m" =
      body?.timeframe === "today 12-m" ? "today 12-m" : "today 5-y";
    const ukKeyword = String(body?.ukKeyword ?? "").trim();
    const deKeyword = String(body?.deKeyword ?? "").trim();
    const usKeyword = String(body?.usKeyword ?? ukKeyword ?? "").trim();
    const forceRefresh = Boolean(body?.forceRefresh);

    // -----------------------------------------------------------------------
    // Mode B: North America (geo=US) Pre-validation Check for Block A
    // -----------------------------------------------------------------------
    if (mode === "US_CHECK") {
      if (!usKeyword) {
        return NextResponse.json(
          { error: "请先填写英国核心词（英文）再校验北美 US 市场趋势。" },
          { status: 400 }
        );
      }

      // Channel 1: Zero-cost Local Google Scraper (localhost:8002)
      let usPoints = [] as Array<{ date: string; value: number }>;
      let usMatchedQuery = usKeyword;
      let usReachable = false;
      let usEngine: "local_scraper" | "direct_google_trends" = "local_scraper";

      const localUs = await fetchLocalGoogleTrends({
        keyword: usKeyword,
        geo: "US",
        date: timeframe,
      });
      if (localUs.reachable) usReachable = true;
      if (localUs.ok && localUs.points.length >= 3) {
        usPoints = localUs.points;
        usMatchedQuery = localUs.matchedQuery || usKeyword;
      } else {
        // Channel 2: Built-in Zero-Key Direct Google Trends Fallback
        const directUs = await fetchDirectGoogleTrends({
          keyword: usKeyword,
          geo: "US",
          date: timeframe,
        });
        if (directUs.reachable) usReachable = true;
        if (directUs.ok && directUs.points.length >= 3) {
          usPoints = directUs.points;
          usMatchedQuery = directUs.matchedQuery || usKeyword;
          usEngine = "direct_google_trends";
        }
      }

      if (usPoints.length >= 3) {
        const pts: TrendPoint[] = usPoints.map((p) => ({
          date: p.date,
          value: p.value,
        }));
        const analysis = analyzeTrendSeries(pts);
        const validated =
          analysis.overallAvg >= 28 ||
          analysis.recentAvg >= 35 ||
          analysis.detectedStatus === "RISING" ||
          analysis.fiveYearClass === "EVERGREEN_RESILIENT" ||
          analysis.fiveYearClass === "CONFIRMED_SEASONAL";
        const distilledNote =
          usMatchedQuery.toLowerCase() !== usKeyword.toLowerCase()
            ? ` · 核心词根「${usMatchedQuery}」`
            : "";
        return NextResponse.json({
          ok: true,
          engine: usEngine,
          matchedQuery: usMatchedQuery,
          validated,
          summary: `北美 US 5年校验（${
            usEngine === "local_scraper" ? "本地 8002 免费引擎" : "内置直连免费兜底"
          }${distilledNote}）：均值 ${analysis.overallAvg} / 近期 ${analysis.recentAvg}，判定「${
            analysis.fiveYearBadge || analysis.detectedStatus
          }」${validated ? "，具备北美先行验证需求基础" : "，北美需求偏弱"}。`,
          analysis,
        });
      }

      return NextResponse.json(
        {
          ok: false,
          error: usReachable
            ? `Google Trends 中暂未收录「${usKeyword}」的北美搜索趋势，请尝试简化英国核心词为 2–3 个主品类词（如 car sunshade），或直接手动勾选「北美已验证热销」。`
            : "未能连接 Google Trends（请检查本地网络代理是否正常开启），或直接手动勾选「北美已验证热销」。",
        },
        { status: 422 }
      );
    }

    // -----------------------------------------------------------------------
    // Mode A: UK + DE Dual-Site 5-Year Historical Trend Validation
    // -----------------------------------------------------------------------
    if (!ukKeyword && !deKeyword) {
      return NextResponse.json(
        {
          configured: true,
          error: "请至少填写英国站核心词或德国站核心词后再获取 5 年趋势。",
        },
        { status: 400 }
      );
    }

    // Channel 1 (Priority): Zero-cost Local Open-Source Google Scraper (localhost:8002)
    const [localUk, localDe] = await Promise.all([
      ukKeyword
        ? fetchLocalGoogleTrends({ keyword: ukKeyword, geo: "GB", date: timeframe })
        : Promise.resolve({
            ok: false,
            reachable: false,
            matchedQuery: "",
            points: [] as Array<{ date: string; value: number }>,
          }),
      deKeyword
        ? fetchLocalGoogleTrends({ keyword: deKeyword, geo: "DE", date: timeframe })
        : Promise.resolve({
            ok: false,
            reachable: false,
            matchedQuery: "",
            points: [] as Array<{ date: string; value: number }>,
          }),
    ]);

    let ukFinalPoints = localUk.points;
    let deFinalPoints = localDe.points;
    let ukMatched = localUk.matchedQuery || ukKeyword;
    let deMatched = localDe.matchedQuery || deKeyword;
    let anyReachable = Boolean(localUk.reachable || localDe.reachable);
    let usedDirectFallback = false;

    // Channel 2 (Seamless Zero-Key Built-in Direct Fallback): fill any missing site when 8002 is offline/timeout/empty
    const needDirectUk = Boolean(ukKeyword && ukFinalPoints.length < 3);
    const needDirectDe = Boolean(deKeyword && deFinalPoints.length < 3);
    if (needDirectUk || needDirectDe) {
      const [directUk, directDe] = await Promise.all([
        needDirectUk
          ? fetchDirectGoogleTrends({ keyword: ukKeyword, geo: "GB", date: timeframe })
          : Promise.resolve(null),
        needDirectDe
          ? fetchDirectGoogleTrends({ keyword: deKeyword, geo: "DE", date: timeframe })
          : Promise.resolve(null),
      ]);
      if (directUk) {
        if (directUk.reachable) anyReachable = true;
        if (directUk.points.length >= 3) {
          ukFinalPoints = directUk.points;
          ukMatched = directUk.matchedQuery || ukKeyword;
          usedDirectFallback = true;
        }
      }
      if (directDe) {
        if (directDe.reachable) anyReachable = true;
        if (directDe.points.length >= 3) {
          deFinalPoints = directDe.points;
          deMatched = directDe.matchedQuery || deKeyword;
          usedDirectFallback = true;
        }
      }
    }

    if (ukFinalPoints.length >= 3 || deFinalPoints.length >= 3) {
      const points = mergeUkDeSeries(ukFinalPoints, deFinalPoints);
      const analysis = analyzeTrendSeries(points);
      const inferredSeason = inferSeasonality({
        trendPoints: points,
        ukKeyword,
        deKeyword,
      });

      const ukLabel = ukKeyword
        ? ukMatched.toLowerCase() !== ukKeyword.toLowerCase()
          ? `UK · ${ukMatched}（长尾提炼）`
          : `UK · ${ukKeyword}`
        : "";
      const deLabel = deKeyword
        ? deMatched.toLowerCase() !== deKeyword.toLowerCase()
          ? `DE · ${deMatched}（长尾提炼）`
          : `DE · ${deKeyword}`
        : "";

      const dataset: TrendDataset = {
        source: "local_scraper",
        timeframe,
        seriesLabels: {
          primary: ukLabel || deLabel,
          ...(ukLabel && deLabel ? { secondary: deLabel } : {}),
        },
        fetchedAt: new Date().toISOString(),
        points,
        analysis,
      };

      return NextResponse.json({
        configured: true,
        engine: usedDirectFallback ? "direct_google_trends" : "local_scraper",
        fromCache: false,
        matchedQueries: {
          uk: ukKeyword ? ukMatched : undefined,
          de: deKeyword ? deMatched : undefined,
        },
        notice: `已通过${
          usedDirectFallback
            ? "内置免 Key 直连 Google Trends 通道"
            : "本地零成本开源服务（localhost:8002）"
        }拉取过去 5 年趋势（0 额度消耗）${
          analysis.fiveYearBadge ? ` · 判定：${analysis.fiveYearBadge}` : ""
        }`,
        dataset,
        inferredSeasonality: inferredSeason,
      });
    }

    // Both 8002 and built-in direct fallback returned 0 points -> optional SerpApi or accurate guidance
    const dbSetting = await prisma.appSetting.findUnique({
      where: { key: "SERPAPI_KEY" },
    });
    const serpApiKey =
      dbSetting?.value?.trim() || process.env.SERPAPI_KEY?.trim() || "";

    if (!serpApiKey) {
      if (anyReachable) {
        return NextResponse.json(
          {
            configured: true,
            error:
              "Google Trends 已连通，但当前英德关键词过于生僻暂无 5 年统计样本。请尝试将核心词精简为 2–3 个通用商品词后重试，或导入官方 CSV。",
          },
          { status: 422 }
        );
      }
      return NextResponse.json({
        configured: false,
        message:
          "未能连通 Google Trends（请检查本地网络代理是否已开启），或直接点击「导入谷歌趋势 CSV」上传官方 5 年曲线文件（0 成本）。",
      });
    }

    const [ukSeries, deSeries] = await Promise.all([
      ukKeyword
        ? fetchSerpTrendsForGeo(ukKeyword, "GB", serpApiKey, timeframe)
        : Promise.resolve([]),
      deKeyword
        ? fetchSerpTrendsForGeo(deKeyword, "DE", serpApiKey, timeframe)
        : Promise.resolve([]),
    ]);

    if (ukSeries.length === 0 && deSeries.length === 0) {
      return NextResponse.json(
        {
          configured: true,
          error: "未返回过去 5 年趋势数据，请尝试缩短核心词后重试。",
        },
        { status: 422 }
      );
    }

    const points = mergeUkDeSeries(ukSeries, deSeries);
    const analysis = analyzeTrendSeries(points);
    const inferredSeason = inferSeasonality({
      trendPoints: points,
      ukKeyword,
      deKeyword,
    });
    const dataset: TrendDataset = {
      source: "serpapi",
      timeframe,
      seriesLabels: {
        primary: ukKeyword ? `UK · ${ukKeyword}` : `DE · ${deKeyword}`,
        ...(ukKeyword && deKeyword ? { secondary: `DE · ${deKeyword}` } : {}),
      },
      fetchedAt: new Date().toISOString(),
      points,
      analysis,
    };

    return NextResponse.json({
      configured: true,
      engine: "serpapi",
      fromCache: false,
      dataset,
      inferredSeasonality: inferredSeason,
    });
  } catch (error) {
    console.error("POST /api/offsite-trends error:", error);
    const msg = error instanceof Error ? error.message : "拉取谷歌 5 年趋势失败";
    return NextResponse.json(
      {
        configured: true,
        error: `自动抓取失败：${msg}。您可核对本地采集服务或改用官方 CSV 导入。`,
      },
      { status: 502 }
    );
  }
}
