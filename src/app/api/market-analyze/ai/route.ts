import { NextRequest, NextResponse } from "next/server";
import {
  buildOriginBadge,
  invokeConfiguredAiJson,
  resolveAiCredentials,
  upsertForecastIdeasToPool,
} from "@/lib/ai-forecast";
import { compressSamplesForAiPrompt } from "@/lib/ai-guard";
import { buildCardCycleMeta, resolveForwardWindow } from "@/lib/cycle-meta";
import type { TrendingIdeaCard } from "@/lib/trending-engine";
import {
  extractCoreKeywordFromTitle,
  type MarketAiDirection,
} from "@/lib/market-analyzer";

export const dynamic = "force-dynamic";

interface IncomingMarketSample {
  asin: string;
  title: string;
  brand?: string;
  subCategory: string;
  price: number;
  monthlySales: number;
  rating: number;
  reviewsCount: number;
  daysListed: number | null;
  cycleType: string;
  fbaFee?: number;
  sizeTier?: string;
}

interface AiMarketRawResponse {
  directions?: Array<{
    directionTitle?: string;
    ukKeyword?: string;
    deKeyword?: string;
    subCategory?: string;
    cycleType?: string;
    peakMonths?: string;
    opportunityLogic?: string;
    differentiationTips?: string;
    sourcing1688Tips?: string;
    sourcing1688Keyword?: string;
    referenceAsins?: string[];
    ukPriceRange?: string;
    dePriceRange?: string;
  }>;
}

function buildDeterministicDirections(
  site: "UK" | "DE",
  samples: IncomingMarketSample[]
): MarketAiDirection[] {
  const curr = site === "DE" ? "€" : "£";
  const bySub = new Map<string, IncomingMarketSample[]>();
  for (const s of samples) {
    const sub = (s.subCategory || "潜力细分小类").trim();
    const arr = bySub.get(sub) ?? [];
    arr.push(s);
    bySub.set(sub, arr);
  }

  return Array.from(bySub.entries())
    .sort(
      (a, b) =>
        b[1].reduce((acc, x) => acc + x.monthlySales, 0) -
        a[1].reduce((acc, x) => acc + x.monthlySales, 0)
    )
    .slice(0, 4)
    .map(([subCategory, list]) => {
      const lead = list[0];
      const totalSales = list.reduce((acc, x) => acc + x.monthlySales, 0);
      const avgRating =
        list.filter((x) => x.rating > 0).length > 0
          ? list.reduce((acc, x) => acc + x.rating, 0) /
            list.filter((x) => x.rating > 0).length
          : 4.1;
      const prices = list.map((x) => x.price).filter((p) => p > 0);
      const minP = prices.length > 0 ? Math.min(...prices) : 12;
      const maxP = prices.length > 0 ? Math.max(...prices) : 25;
      const coreKw = extractCoreKeywordFromTitle(lead.title, lead.brand);
      const isSeasonal = list.some((x) => x.cycleType === "FORWARD_SEASONAL");

      return {
        directionTitle: `${subCategory} · 微创新爆品切入`,
        ukKeyword: coreKw,
        deKeyword: coreKw,
        subCategory,
        cycleType: isSeasonal ? "SEASONAL" : "EVERGREEN",
        peakMonths: isSeasonal ? "4-8月" : "全年平稳",
        opportunityLogic: `该细分小类共筛出 ${list.length} 款高潜样本（合计月销 ${totalSales.toLocaleString()} 件，均价 ${curr}${minP.toFixed(
          2
        )}–${curr}${maxP.toFixed(2)}，均分 ${avgRating.toFixed(
          1
        )}★），标杆 ${lead.asin} 单月销量达 ${lead.monthlySales} 件，具备高需求与突围窗口。`,
        differentiationTips:
          avgRating < 4.2
            ? "竞品平均星级偏低，建议优先升级加厚抗压材质与配件防漏装，附带英德双语大字图文说明卡，并以小包裹尺寸控制 FBA 尾程运费。"
            : "建议通过多件组合装（2-Pack/套装）拉高客单价，同时优化飞机盒尺寸卡在低一档 FBA 尺寸分段内获取成本优势。",
        sourcing1688Tips: `在 1688 优先筛选义乌/广东源头工厂，核验单品净重与包装尺寸是否符合「${
          lead.sizeTier || "标准小包裹"
        }」，拿样重点测试耐用度与配件完整度。`,
        sourcing1688Keyword: subCategory,
        referenceAsins: list.slice(0, 4).map((x) => x.asin),
        ukPriceRange:
          site === "UK"
            ? `£${minP.toFixed(2)} - £${maxP.toFixed(2)}`
            : `£${(minP * 0.88).toFixed(2)} - £${(maxP * 0.88).toFixed(2)}`,
        dePriceRange:
          site === "DE"
            ? `€${minP.toFixed(2)} - €${maxP.toFixed(2)}`
            : `€${(minP * 1.14).toFixed(2)} - €${(maxP * 1.14).toFixed(2)}`,
      };
    });
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      site?: string;
      funnelLabel?: string;
      fileName?: string;
      topItems?: IncomingMarketSample[];
    };

    const site: "UK" | "DE" =
      String(body.site || "UK").toUpperCase() === "DE" ? "DE" : "UK";
    const curr = site === "DE" ? "€" : "£";
    const funnelLabel = String(body.funnelLabel || "大盘潜力单品").trim();
    const rawItems = Array.isArray(body.topItems) ? body.topItems : [];
    const topItems = rawItems
      .filter((x) => x && x.asin && x.title)
      .slice(0, 25);

    if (topItems.length === 0) {
      return NextResponse.json(
        { error: "当前筛选视图下无有效样本，请先导入大盘数据或放宽筛选条件" },
        { status: 400 }
      );
    }

    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    const forwardWindow = resolveForwardWindow(null, now);

    const compressed = compressSamplesForAiPrompt(
      topItems.map((it) => ({
        zhTitle: it.title,
        price: it.price,
        currency: site === "DE" ? "EUR" : "GBP",
        monthlySales: it.monthlySales,
        rating: it.rating,
        reviewsCount: it.reviewsCount,
        listingDays: it.daysListed,
        painSummary: `${it.subCategory}${it.rating > 0 && it.rating < 4.2 ? " 低分痛点" : ""}`,
        site,
        asin: it.asin,
      })),
      { maxSamples: 15, maxChars: 1900 }
    );

    const prompt = `你是亚马逊英德站选品与供应链总监。日期:${todayIso}，窗口:${forwardWindow.windowLabel}，站点:${site}(${curr})，视图:${funnelLabel}。
精简代表样本(${compressed.selectedCount}/${topItems.length}条):
${compressed.linesText}

请基于上述样本提炼 3-5 个可落地爆品切入方向，返回纯 JSON：
{
  "directions": [
    {
      "directionTitle": "中文切入方向(15字内)",
      "ukKeyword": "en-GB core keyword",
      "deKeyword": "de-DE suchbegriff",
      "subCategory": "小类目名",
      "cycleType": "EVERGREEN 或 SEASONAL",
      "peakMonths": "全年平稳 或 如 4-8月",
      "opportunityLogic": "2句数据归因",
      "differentiationTips": "具体微创新与自包装差异化建议",
      "sourcing1688Tips": "1688选款控重避坑建议",
      "sourcing1688Keyword": "1688中文搜货源词",
      "referenceAsins": ["B0XXXXXX"],
      "ukPriceRange": "£15.99 - £24.99",
      "dePriceRange": "€18.99 - €27.99"
    }
  ]
}`;

    const [aiRes, creds] = await Promise.all([
      invokeConfiguredAiJson<AiMarketRawResponse>(prompt, {
        timeoutMs: 48000,
        taskProfile: "deep",
        featureName: "大盘爆品密码提炼",
        manualTrigger: true,
      }),
      resolveAiCredentials(),
    ]);

    let directions: MarketAiDirection[] = [];
    if (aiRes.ok && Array.isArray(aiRes.data?.directions)) {
      directions = aiRes.data.directions
        .filter((d) => d?.directionTitle && (d?.ukKeyword || d?.subCategory))
        .slice(0, 5)
        .map((d) => {
          const matchedSub =
            String(d.subCategory || "").trim() || topItems[0].subCategory;
          const refAsins = Array.isArray(d.referenceAsins)
            ? d.referenceAsins
                .map((a) => String(a || "").trim().toUpperCase())
                .filter(Boolean)
                .slice(0, 5)
            : topItems
                .filter((x) => x.subCategory === matchedSub)
                .slice(0, 3)
                .map((x) => x.asin);
          const isSeasonal =
            String(d.cycleType || "").toUpperCase() === "SEASONAL";

          return {
            directionTitle: String(d.directionTitle).trim(),
            ukKeyword:
              String(d.ukKeyword || "").trim() ||
              extractCoreKeywordFromTitle(topItems[0].title, topItems[0].brand),
            deKeyword:
              String(d.deKeyword || "").trim() ||
              String(d.ukKeyword || "").trim(),
            subCategory: matchedSub,
            cycleType: isSeasonal ? "SEASONAL" : "EVERGREEN",
            peakMonths: isSeasonal
              ? String(d.peakMonths || forwardWindow.shortRangeLabel).trim()
              : "全年平稳",
            opportunityLogic: String(d.opportunityLogic || "").trim(),
            differentiationTips: String(d.differentiationTips || "").trim(),
            sourcing1688Tips: String(d.sourcing1688Tips || "").trim(),
            sourcing1688Keyword:
              String(d.sourcing1688Keyword || d.directionTitle).trim(),
            referenceAsins: refAsins,
            ukPriceRange: String(d.ukPriceRange || "").trim() || undefined,
            dePriceRange: String(d.dePriceRange || "").trim() || undefined,
          };
        });
    }

    const aiUsed = directions.length > 0;
    if (!aiUsed) {
      directions = buildDeterministicDirections(site, topItems);
    }

    // Automatically deduplicate & persist into local SQLite `inspiration_ideas` pool!
    const originType = aiUsed ? creds.provider : "builtin";
    const originBadge = aiUsed
      ? `${buildOriginBadge(creds.provider, creds.model, creds.baseUrl)} · 大盘挖掘`
      : "大盘量化挖掘引擎";
    const originModel = aiUsed ? creds.model : "deterministic-funnel";

    const cardsToPersist: TrendingIdeaCard[] = directions.map((dir, idx) => {
      const cycleMeta = buildCardCycleMeta(
        {
          cycleType: dir.cycleType,
          peakMonths: dir.peakMonths,
          targetSalesMonths: dir.peakMonths,
          trendStatus: dir.cycleType === "SEASONAL" ? "SEASONAL" : "RISING",
        },
        now
      );

      return {
        id: `market-ai-${Date.now()}-${idx}`,
        term: site === "DE" ? dir.deKeyword : dir.ukKeyword,
        ukTerm: dir.ukKeyword,
        deTerm: dir.deKeyword,
        zhTitle: dir.directionTitle,
        termIntent: "DIRECT_PRODUCT",
        market: site,
        category: "HOME_LIVING",
        heatIndex: Math.max(76, 94 - idx * 3),
        ukHeatIndex: site === "UK" ? Math.max(78, 95 - idx * 3) : 80,
        deHeatIndex: site === "DE" ? Math.max(78, 95 - idx * 3) : 80,
        surgePct: 180 + (5 - idx) * 35,
        volumeLabel: `${funnelLabel} · Top25`,
        surgeLabel: `+${180 + (5 - idx) * 35}%`,
        growthBadge: `${funnelLabel} · AI 归因`,
        sourceLabel: originBadge,
        trendStatus: dir.cycleType === "SEASONAL" ? "SEASONAL" : "RISING",
        peakMonths: dir.peakMonths,
        ...cycleMeta,
        originType,
        originBadge,
        originModel,
        historicalRiseLogic: dir.opportunityLogic,
        contextNote: `${dir.opportunityLogic} 1688 选款建议：${dir.sourcing1688Tips}`,
        recommendedProducts: [
          {
            id: `market-prod-${Date.now()}-${idx}`,
            name: dir.directionTitle,
            buyingReason: dir.opportunityLogic,
            sellingPoint: dir.differentiationTips,
            ukPriceRange: dir.ukPriceRange || "£15.99 - £25.99",
            dePriceRange: dir.dePriceRange || "€18.99 - €28.99",
            ukSuggestedPrice: 19.99,
            deSuggestedPrice: 22.99,
            ukKeyword: dir.ukKeyword,
            deKeyword: dir.deKeyword,
          },
        ],
      };
    });

    const poolSaved = await upsertForecastIdeasToPool({
      items: cardsToPersist,
      originType,
      originBadge,
      originModel,
      defaultTargetMonths: forwardWindow.shortRangeLabel,
    });

    const modelUsed = aiUsed
      ? `${aiRes.providerLabel || creds.providerLabel} · ${aiRes.model || creds.model}`
      : "规则聚合兜底（未配置 AI Key 或接口超时）";

    return NextResponse.json({
      ok: true,
      aiUsed,
      modelUsed,
      poolSaved,
      analyzedCount: topItems.length,
      directions,
    });
  } catch (error) {
    console.error("POST /api/market-analyze/ai error:", error);
    return NextResponse.json(
      { error: "AI 提炼大盘选品报告失败，请稍后重试" },
      { status: 500 }
    );
  }
}
