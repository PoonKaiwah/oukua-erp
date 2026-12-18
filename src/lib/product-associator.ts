import { prisma } from "./prisma";
import { fetchTextWithOptionalProxy } from "./proxy-fetch";
import { translateBatchServer } from "./translate-server";
import { invokeConfiguredAiJson } from "./ai-forecast";
import { fetchLocalAmazonSearch } from "./local-scrapers";
import type { CompetitorInput } from "./evaluation";

export const PRODUCT_ASSOC_AI_CACHE_KEY = "PRODUCT_ASSOC_AI_CACHE_V2";

export interface AssociateSignalInput {
  signalId: string;
  signalKind: "TREND_72H" | "POLICY_RECALL" | "BLUE_OCEAN";
  channel?: string;
  site: "UK" | "DE" | "BOTH";
  title: string;
  zhTitle?: string;
  summary?: string;
  tags?: string[];
  ukHint?: string;
  deHint?: string;
  hotKeywords?: {
    ukKeywords?: string[];
    deKeywords?: string[];
    longtailKeywords?: string[];
    sourcingKeywordsCn?: string[];
    opportunityType?: string;
  };
}

export type CrossValidationVerdictLevel =
  | "STRONG_GO"
  | "DIFFERENTIATE"
  | "CAUTION";

export interface AmazonCrossValidation {
  verdictLevel: CrossValidationVerdictLevel;
  verdictLabel: string;
  ukSuggestCount: number;
  deSuggestCount: number;
  ukSuggestSamples: string[];
  deSuggestSamples: string[];
  sampleCount: number;
  weakCompetitorCount: number;
  avgPriceText: string;
  avgRating: number | null;
  avgReviews: number | null;
  comparisonSummary: string;
  dataSourceLabel: string;
  capturedCompetitors: CompetitorInput[];
}

export interface AssociatedProductConcept {
  id: string;
  nameCn: string;
  ukKeyword: string;
  deKeyword: string;
  sourcingKeywordCn?: string;
  ukPriceBand?: string;
  dePriceBand?: string;
  demandLogic: string;
  microInnovation: string;
  complianceHint: string;
  sourceEngine: "rule_live_amazon" | "ai_deep";
  ukAmazonCount: number;
  deAmazonCount: number;
  ukAmazonPreview: string[];
  deAmazonPreview: string[];
  supplyStatusLabel: string;
  supplyTone: "blue_ocean" | "early" | "established";
  crossValidation: AmazonCrossValidation;
}

export interface AssociateProductsResponse {
  signalId: string;
  signalTitle: string;
  mode: "free" | "ai";
  fromCache?: boolean;
  aiModel?: string;
  aiProvider?: string;
  products: AssociatedProductConcept[];
  error?: string;
}

async function probeAmazonSuggest(
  site: "UK" | "DE",
  prefix: string
): Promise<string[]> {
  const clean = prefix.trim();
  if (!clean) return [];
  const host =
    site === "DE" ? "completion.amazon.de" : "completion.amazon.co.uk";
  const mid = site === "DE" ? "A1PA6795UKMFR9" : "A1F83G8C2ARO7P";
  const url = `https://${host}/api/2017/suggestions?mid=${mid}&alias=aps&prefix=${encodeURIComponent(
    clean
  )}`;
  const headers = {
    Accept: "application/json, text/plain, */*",
    "Accept-Language": site === "DE" ? "de-DE,de;q=0.9" : "en-GB,en;q=0.9",
  };
  let raw = "";
  try {
    const direct = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(3800),
    });
    if (direct.ok) raw = await direct.text();
  } catch {
    // Fallback to proxy
  }
  if (!raw) {
    const res = await fetchTextWithOptionalProxy(url, headers, 5000);
    if (res.ok && res.text) raw = res.text;
  }
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as {
      suggestions?: Array<{ value?: string }>;
    };
    return (parsed.suggestions || [])
      .map((s) => String(s?.value || "").trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function parseNumeric(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  const s = String(val || "")
    .replace(/,/g, "")
    .match(/(\d+(?:\.\d+)?)/);
  return s ? Number.parseFloat(s[1]) : 0;
}

function normalizeScraperItemToCompetitor(
  raw: Record<string, unknown>,
  site: "UK" | "DE"
): CompetitorInput | null {
  const asin = String(raw.asin || raw.ASIN || "").trim().toUpperCase();
  const title = String(raw.title || raw.name || "").trim();
  if (!asin || !title) return null;

  const price = parseNumeric(
    raw.price ?? raw.current_price ?? raw.extracted_price ?? 0
  );
  const reviewsCount = Math.round(
    parseNumeric(raw.reviews_count ?? raw.reviews ?? raw.ratings_total ?? 0)
  );
  const rating = parseNumeric(raw.rating ?? raw.stars ?? 0);
  const monthlySales = Math.round(
    parseNumeric(
      raw.monthly_sales ??
        raw.bought_last_month ??
        raw.recent_sales ??
        (reviewsCount >= 20 ? Math.min(600, Math.round(reviewsCount * 1.4)) : 0)
    )
  );
  const brand =
    String(raw.brand || "").trim() ||
    title.split(/\s+/)[0]?.replace(/[^a-zA-Z0-9-]/g, "") ||
    "Generic";

  return {
    site,
    asin,
    brand,
    title: title.slice(0, 180),
    imageUrl: String(raw.image || raw.image_url || raw.thumbnail || "").trim(),
    price: Math.round(price * 100) / 100,
    currency: site === "DE" ? "EUR" : "GBP",
    monthlySales,
    reviewsCount,
    rating: Math.round(rating * 10) / 10,
    sellersCount: Math.max(1, Math.round(parseNumeric(raw.sellers_count ?? 1))),
    fbaFee: site === "DE" ? 3.55 : 2.95,
    weightG: Math.round(parseNumeric(raw.weight_g ?? 320)),
    lengthCm: parseNumeric(raw.length_cm ?? 22),
    widthCm: parseNumeric(raw.width_cm ?? 15),
    heightCm: parseNumeric(raw.height_cm ?? 5),
    listingDate: String(raw.listing_date || "").trim(),
  };
}

function extractSearchTokens(text: string): string[] {
  const stop = new Set([
    "for",
    "with",
    "and",
    "the",
    "ohne",
    "mit",
    "für",
    "und",
    "set",
    "heavy",
    "duty",
  ]);
  return text
    .toLowerCase()
    .replace(/[^a-z0-9äöüß\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w))
    .slice(0, 4);
}

/**
 * Deterministic On-Site Cross-Validation Engine:
 * a) Local SQLite `Competitor` historical samples matching keyword stems
 * b) Live Amazon UK (`completion.amazon.co.uk`) & DE (`completion.amazon.de`) autocomplete probes
 * c) Local open-source Amazon scraper (`localhost:8001`, if online) top 15 organic search results
 */
export async function crossValidateWithAmazon(
  ukKeyword: string,
  deKeyword: string
): Promise<AmazonCrossValidation> {
  const cleanUk = ukKeyword.trim();
  const cleanDe = deKeyword.trim();
  const tokens = Array.from(
    new Set([...extractSearchTokens(cleanUk), ...extractSearchTokens(cleanDe)])
  );

  // Run (a) SQLite match, (b) live Amazon autocomplete UK & DE, and (c) local scraper concurrently
  const [ukSuggestSamples, deSuggestSamples, dbMatched, localUkRes, localDeRes] =
    await Promise.all([
      probeAmazonSuggest("UK", cleanUk),
      probeAmazonSuggest("DE", cleanDe || cleanUk),
      tokens.length > 0
        ? prisma.competitor
            .findMany({
              where: {
                OR: tokens.slice(0, 3).map((tok) => ({
                  title: { contains: tok },
                })),
              },
              orderBy: { monthlySales: "desc" },
              take: 15,
            })
            .catch(() => [])
        : Promise.resolve([]),
      cleanUk
        ? fetchLocalAmazonSearch({ site: "UK", keyword: cleanUk }).catch(() => ({
            ok: false,
            items: [],
          }))
        : Promise.resolve({ ok: false, items: [] }),
      cleanDe
        ? fetchLocalAmazonSearch({ site: "DE", keyword: cleanDe }).catch(() => ({
            ok: false,
            items: [],
          }))
        : Promise.resolve({ ok: false, items: [] }),
    ]);

  const capturedMap = new Map<string, CompetitorInput>();
  let scraperHits = 0;

  if (localUkRes.ok && localUkRes.items.length > 0) {
    for (const raw of localUkRes.items.slice(0, 15)) {
      const norm = normalizeScraperItemToCompetitor(raw, "UK");
      if (norm && !capturedMap.has(`UK:${norm.asin}`)) {
        capturedMap.set(`UK:${norm.asin}`, norm);
        scraperHits++;
      }
    }
  }
  if (localDeRes.ok && localDeRes.items.length > 0) {
    for (const raw of localDeRes.items.slice(0, 15)) {
      const norm = normalizeScraperItemToCompetitor(raw, "DE");
      if (norm && !capturedMap.has(`DE:${norm.asin}`)) {
        capturedMap.set(`DE:${norm.asin}`, norm);
        scraperHits++;
      }
    }
  }

  let dbHits = 0;
  for (const row of dbMatched) {
    const key = `${row.site}:${row.asin}`;
    if (capturedMap.has(key)) continue;
    capturedMap.set(key, {
      site: row.site,
      asin: row.asin,
      brand: row.brand,
      title: row.title,
      imageUrl: row.imageUrl,
      price: row.price,
      currency: row.currency,
      monthlySales: row.monthlySales,
      reviewsCount: row.reviewsCount,
      rating: row.rating,
      sellersCount: row.sellersCount,
      fbaFee: row.fbaFee,
      weightG: row.weightG,
      lengthCm: row.lengthCm,
      widthCm: row.widthCm,
      heightCm: row.heightCm,
      listingDate: row.listingDate,
      subCategory: row.subCategory,
      sizeTier: row.sizeTier,
    });
    dbHits++;
    if (capturedMap.size >= 15) break;
  }

  const capturedCompetitors = Array.from(capturedMap.values()).slice(0, 15);
  const sampleCount = capturedCompetitors.length;

  const weakCompetitorCount = capturedCompetitors.filter(
    (c) =>
      (c.reviewsCount < 50 || (c.rating > 0 && c.rating < 4.2)) &&
      c.monthlySales >= 100
  ).length;

  const ukSamples = capturedCompetitors.filter(
    (c) => c.site === "UK" && c.price > 0
  );
  const deSamples = capturedCompetitors.filter(
    (c) => c.site === "DE" && c.price > 0
  );
  const ukAvgPrice =
    ukSamples.length > 0
      ? ukSamples.reduce((s, c) => s + c.price, 0) / ukSamples.length
      : null;
  const deAvgPrice =
    deSamples.length > 0
      ? deSamples.reduce((s, c) => s + c.price, 0) / deSamples.length
      : null;
  const avgPriceText =
    [
      ukAvgPrice !== null ? `UK £${ukAvgPrice.toFixed(2)}` : "",
      deAvgPrice !== null ? `DE €${deAvgPrice.toFixed(2)}` : "",
    ]
      .filter(Boolean)
      .join(" / ") || "暂缺站内实采均价";

  const ratedSamples = capturedCompetitors.filter((c) => c.rating > 0);
  const avgRating =
    ratedSamples.length > 0
      ? Math.round(
          (ratedSamples.reduce((s, c) => s + c.rating, 0) / ratedSamples.length) *
            10
        ) / 10
      : null;

  const avgReviews =
    sampleCount > 0
      ? Math.round(
          capturedCompetitors.reduce((s, c) => s + c.reviewsCount, 0) /
            sampleCount
        )
      : null;

  const ukSuggestCount = ukSuggestSamples.length;
  const deSuggestCount = deSuggestSamples.length;
  const maxSuggest = Math.max(ukSuggestCount, deSuggestCount);
  const inSweetSpot =
    (ukSuggestCount >= 2 && ukSuggestCount <= 7) ||
    (deSuggestCount >= 2 && deSuggestCount <= 7);

  let verdictLevel: CrossValidationVerdictLevel = "DIFFERENTIATE";
  let verdictLabel = "🟡 需差异化微创新";
  let comparisonSummary = "";

  if (ukSuggestCount === 0 && deSuggestCount === 0 && sampleCount === 0) {
    verdictLevel = "CAUTION";
    verdictLabel = "🔴 伪蓝海 / 站内需求待验证";
    comparisonSummary = `站外虽出现痛点线索，但 Amazon UK/DE 下拉联想均为 0 条且库内无样本，可能尚未形成亚马逊主动搜索心智（伪蓝海风险），建议先换更通俗的英德词根复测。`;
  } else if (
    sampleCount >= 5 &&
    weakCompetitorCount === 0 &&
    (avgReviews ?? 0) >= 600 &&
    (avgRating ?? 5) >= 4.4
  ) {
    verdictLevel = "CAUTION";
    verdictLabel = "🔴 红海预警（头部壁垒高）";
    comparisonSummary = `UK/DE 联想词达 ${ukSuggestCount}/${deSuggestCount} 条，实测 ${sampleCount} 个竞品均评 ${avgReviews} 条、均星 ${avgRating}★ 且弱竞品漏洞为 0，老品护城河深，慎入常规公模。`;
  } else if (
    (maxSuggest >= 2 && weakCompetitorCount >= 2) ||
    (inSweetSpot && (sampleCount === 0 || weakCompetitorCount >= 1))
  ) {
    verdictLevel = "STRONG_GO";
    verdictLabel = "🟢 强推荐立项（站外起势 + 站内有漏洞）";
    comparisonSummary =
      sampleCount > 0
        ? `站外刚需明确 + Amazon UK(${ukSuggestCount}词)/DE(${deSuggestCount}词) 搜索已成形；在 ${sampleCount} 条站内样本中发现 ${weakCompetitorCount} 个弱竞品漏洞（低评/低星仍出单），均价 ${avgPriceText}，具备极佳切入窗口。`
        : `站外痛点明确，且 Amazon UK(${ukSuggestCount}词)/DE(${deSuggestCount}词) 落入 2-7 条联想词黄金区间（需求已成形但未泛滥），建议转入选品课题并用插件补采前 15 竞品精算毛利。`;
  } else {
    verdictLevel = "DIFFERENTIATE";
    verdictLabel = "🟡 需差异化微创新";
    comparisonSummary =
      sampleCount > 0
        ? `Amazon UK(${ukSuggestCount}词)/DE(${deSuggestCount}词) 属成熟搜索词，实测 ${sampleCount} 个样本均评 ${avgReviews} 条、均星 ${avgRating ?? "-"}★（弱竞品 ${weakCompetitorCount} 个），建议通过套装组合或自包装微创新切入细分场景。`
        : `Amazon UK(${ukSuggestCount}词)/DE(${deSuggestCount}词) 已有成熟买家长尾词，需避开通用公模，通过材质升级、尺寸适配或免打孔结构做差异化切入。`;
  }

  const dataSourceLabel =
    scraperHits > 0
      ? `Amazon 实时联想 + 本地采集服务 (${scraperHits}条实时样本)`
      : dbHits > 0
      ? `Amazon 实时联想 + 本地历史竞品库 (${dbHits}条样本)`
      : "Amazon UK/DE 官方实时下拉联想校验";

  return {
    verdictLevel,
    verdictLabel,
    ukSuggestCount,
    deSuggestCount,
    ukSuggestSamples: ukSuggestSamples.slice(0, 5),
    deSuggestSamples: deSuggestSamples.slice(0, 5),
    sampleCount,
    weakCompetitorCount,
    avgPriceText,
    avgRating,
    avgReviews,
    comparisonSummary,
    dataSourceLabel,
    capturedCompetitors,
  };
}

function classifySupplyStatus(ukCount: number, deCount: number): {
  label: string;
  tone: "blue_ocean" | "early" | "established";
} {
  const maxC = Math.max(ukCount, deCount);
  if (maxC === 0) {
    return {
      label: `Amazon UK ${ukCount} / DE ${deCount} · 站内待验证`,
      tone: "early",
    };
  }
  if (maxC >= 2 && maxC <= 7) {
    return {
      label: `Amazon UK ${ukCount} / DE ${deCount} · 低竞争黄金窗`,
      tone: "blue_ocean",
    };
  }
  return {
    label: `Amazon UK ${ukCount} / DE ${deCount} · 成熟词需细分`,
    tone: "established",
  };
}

interface OpportunityGraphNode {
  pattern: RegExp;
  concepts: Array<{
    nameCn: string;
    ukKeyword: string;
    deKeyword: string;
    sourcingKeywordCn: string;
    ukPriceBand: string;
    dePriceBand: string;
    demandLogic: string;
    microInnovation: string;
    complianceHint: string;
  }>;
}

const SIGNAL_OPPORTUNITY_GRAPH: OpportunityGraphNode[] = [
  {
    pattern:
      /\b(drehkipp|kippfenster|plissee|fliegengitter|tilt and turn|sash window|window restrictor)\b/i,
    concepts: [
      {
        nameCn: "德式内开内倒窗免打孔通风限位防盗卡扣（2件装）",
        ukKeyword: "tilt and turn window restrictor no drill",
        deKeyword: "kippfenster sicherung ohne bohren",
        sourcingKeywordCn: "内开内倒窗免打孔限位器",
        ukPriceBand: "£12.99 - £17.99",
        dePriceBand: "€13.99 - €19.99",
        demandLogic: "德国 80% 住宅采用 Dreh-Kipp 内倒窗，租客不能钻孔且担心开窗通风防盗/防猫坠落。",
        microInnovation: "配 304 不锈钢卡槽 + 硅胶防刮垫片，附德英双语图文卡免工具 30 秒卡装。",
        complianceHint: "纯金属五金件，德国需 VerpackG 包装法注册",
      },
      {
        nameCn: "免打孔磁吸可裁剪防蚊纱窗帘（德英窄框通用）",
        ukKeyword: "magnetic window fly screen mesh no drill",
        deKeyword: "fliegengitter fenster magnet ohne bohren",
        sourcingKeywordCn: "磁吸免打孔防蚊纱窗",
        ukPriceBand: "£14.99 - £21.99",
        dePriceBand: "€16.99 - €24.99",
        demandLogic: "春夏前瞻刚需，欧洲无原装纱窗且租房禁止打孔，磁吸贴条可随时拆洗。",
        microInnovation: "加密玻璃纤维网 + 强力 3M 耐晒背胶磁条 + 防翘边卡角。",
        complianceHint: "轻小卷装或扁平盒装，注意控制包装厚度在标准小包裹档位内",
      },
    ],
  },
  {
    pattern:
      /\b(draught|draft|air-sealing|insulation|heating|heizung|heizkosten|zugluft|wärmedämmung|energy|boiler|radiator|frost|freeze|cold snap|kälte|wasserhahn)\b/i,
    concepts: [
      {
        nameCn: "门底双层硅胶隔音防风密封条（自粘免打孔）",
        ukKeyword: "silicone door draught excluder strip",
        deKeyword: "türdichtung zugluftstopper selbstklebend",
        sourcingKeywordCn: "门底硅胶防风密封条",
        ukPriceBand: "£10.99 - £15.99",
        dePriceBand: "€11.99 - €16.99",
        demandLogic: "英德老旧房屋门窗缝隙大，电费/取暖政策及寒潮直接推动低成本物理保温件刚需。",
        microInnovation: "配双色可选 + 3M 耐低温背胶 + 剪裁刻度线，解决冬季脱胶痛点。",
        complianceHint: "常规日用五金，德国需 VerpackG 包装法注册",
      },
      {
        nameCn: "户外水龙头加厚牛津布防冻保护罩（2件装带夜光条）",
        ukKeyword: "outdoor tap frost cover jacket",
        deKeyword: "wasserhahn frostschutz haube aussen",
        sourcingKeywordCn: "户外水龙头防冻保护套",
        ukPriceBand: "£11.99 - £15.99",
        dePriceBand: "€12.99 - €17.99",
        demandLogic: "寒潮霜冻前 5-10 天即进入突发性刚需期，2 件装拉高客单价并摊薄 FBA 尾程。",
        microInnovation: "加长魔术贴适配英德粗细水龙头，内衬加厚珍珠棉。",
        complianceHint: "轻小件（≤ 200g），无特殊认证门槛",
      },
    ],
  },
  {
    pattern:
      /\b(condensation|damp|mould|mold|moisture|humidity|feuchtigkeit|schimmel|entfeuchter|lüftung|ventilation)\b/i,
    concepts: [
      {
        nameCn: "窗台吸水防结露硅藻/雪尼尔条形吸水垫（2条装）",
        ukKeyword: "window condensation absorber strip",
        deKeyword: "fenster kondenswasser schutzmatte",
        sourcingKeywordCn: "窗台防结露吸水条",
        ukPriceBand: "£13.99 - £18.99",
        dePriceBand: "€14.99 - €19.99",
        demandLogic: "英国老房冬季玻璃结露与租房防霉法规（Awaab 法案）让窗台防潮吸水成高频痛点。",
        microInnovation: "可机洗快干材质 + 可裁剪分段设计，替代一次性纸巾擦窗。",
        complianceHint: "纯纺织/物理吸湿材料，合规风险极低",
      },
      {
        nameCn: "衣柜挂式物理吸湿除味盒（防漏加厚 6袋组合装）",
        ukKeyword: "hanging wardrobe dehumidifier refill",
        deKeyword: "kleiderschrank luftentfeuchter beutel",
        sourcingKeywordCn: "衣柜挂式防潮除湿袋",
        ukPriceBand: "£12.99 - £17.99",
        dePriceBand: "€13.99 - €18.99",
        demandLogic: "潮湿季节高复购耗材，6 袋装优化客单与 FBA 毛利率。",
        microInnovation: "底部可视化集水袋加厚防漏焊缝，杜绝运输/挂放破漏差评。",
        complianceHint: "含干燥剂颗粒需标注英德双语防儿童误食警示",
      },
    ],
  },
  {
    pattern:
      /\b(wind|storm|sturm|flood|hochwasser|rain|regen|gutter|drainage|leaking|wasser|outdoor|garden|garten|balkon|balcony|fencing|gazebo)\b/i,
    concepts: [
      {
        nameCn: "庭院防风螺旋地锚与重型织带套装（配电钻转接头）",
        ukKeyword: "heavy duty ground anchor storm strap",
        deKeyword: "bodenanker sturmsicherung set",
        sourcingKeywordCn: "庭院防风螺旋地锚套装",
        ukPriceBand: "£18.99 - £26.99",
        dePriceBand: "€21.99 - €29.99",
        demandLogic: "英德强风天气前庭院蹦床、遮阳帆、凉亭防吹翻刚需集中爆发。",
        microInnovation: "附带电钻六角转接头（Drill Adapter），解决徒手拧不动地面痛点。",
        complianceHint: "注意单套毛重控制与防刺破加厚牛皮纸盒包装",
      },
      {
        nameCn: "室外防水接插保护盒（IP54 庭院延长线罩）",
        ukKeyword: "outdoor waterproof electrical box",
        deKeyword: "wasserdichte kabelbox aussenbereich",
        sourcingKeywordCn: "户外防水接线保护盒",
        ukPriceBand: "£13.99 - £19.99",
        dePriceBand: "€14.99 - €21.99",
        demandLogic: "多雨庭院/节日灯串场景下保护插排防漏电跳闸的刚需外壳。",
        microInnovation: "双卡扣密封圈 + 兼容英标大插头与德标 Schuko 插头。",
        complianceHint: "纯塑料防护壳（非带电整机），合规门槛远低于插线板",
      },
    ],
  },
  {
    pattern:
      /\b(recall|safety|unsafe|fire|electric shock|rückruf|produktsicherheit|solar|balkonkraftwerk|battery|akku)\b/i,
    concepts: [
      {
        nameCn: "穿墙式超薄光伏扁平延长线（免钻窗框配件）",
        ukKeyword: "flat window solar cable pass through",
        deKeyword: "flachkabel fensterdurchführung solar",
        sourcingKeywordCn: "阳台光伏穿窗扁平延长线",
        ukPriceBand: "£16.99 - £23.99",
        dePriceBand: "€17.99 - €25.99",
        demandLogic: "德国阳台光伏（Balkonkraftwerk）热潮及租户不准墙体打洞痛点催生高复购过窗线。",
        microInnovation: "双层绝缘耐磨外皮 + 90度防折弯护套，关窗不压断线芯。",
        complianceHint: "涉及光伏 MC4 线缆需具备 CE 与耐压测试报告",
      },
      {
        nameCn: "阻燃锂电池防火收纳防爆袋（电动工具/E-Bike 安全）",
        ukKeyword: "fireproof lipo battery storage bag",
        deKeyword: "feuerfeste akku schutztasche lipo",
        sourcingKeywordCn: "锂电池防火防爆收纳袋",
        ukPriceBand: "£15.99 - £22.99",
        dePriceBand: "€16.99 - €24.99",
        demandLogic: "英德频繁通报低质锂电起火召回事件，提升家庭对工具/骑行电池安全收纳的关注。",
        microInnovation: "玻璃纤维双层阻燃涂硅 + 预留安全充电口 + 反光提手。",
        complianceHint: "非带电安全防护耗材，轻小平铺包装，适合 FBA 小包裹档位",
      },
    ],
  },
  {
    pattern:
      /\b(pet|dog|cat|puppy|kitten|hund|katze|pet hair|katzenhaare|chewing|litter|haustiere)\b/i,
    concepts: [
      {
        nameCn: "静电双面可自洁宠物除毛滚刷（沙发/地毯/车内两件套）",
        ukKeyword: "reusable pet hair remover roller",
        deKeyword: "tierhaarentferner bürste sofa teppich",
        sourcingKeywordCn: "自洁宠物除毛滚刷",
        ukPriceBand: "£12.99 - £16.99",
        dePriceBand: "€13.99 - €18.99",
        demandLogic: "英德养宠家庭高频痛点，可水洗免撕纸替代传统粘毛筒，复购率与好评潜力极佳。",
        microInnovation: "加宽集毛仓一键弹开清理 + 配迷你便携随身款两件套。",
        complianceHint: "纯机械结构，无带电无化学品，英德几乎零准入障碍",
      },
      {
        nameCn: "重型透明防猫抓/防啃咬家具保护贴（无痕加厚卷装）",
        ukKeyword: "furniture protector cat scratch anti chew",
        deKeyword: "kratzschutz möbel katze transparent",
        sourcingKeywordCn: "防猫抓透明家具保护贴",
        ukPriceBand: "£13.99 - £18.99",
        dePriceBand: "€14.99 - €19.99",
        demandLogic: "欧洲租房押金扣款严格，租客养宠急需保护门框、皮沙发免被抓咬。",
        microInnovation: "高透明加厚 PET 无痕背胶 + 可剪裁网格线 + 配固定旋钮钉。",
        complianceHint: "卷装轻薄平铺，适合轻小件低运费利润模型",
      },
    ],
  },
  {
    pattern:
      /\b(bike|bicycle|cycling|ebike|e-bike|tire|tyre|fahrrad|camping|tent|hiking|auto|motorrad)\b/i,
    concepts: [
      {
        nameCn: "防水加厚 E-Bike 电池与车把仪表雨雪防尘套（2件套）",
        ukKeyword: "ebike waterproof battery display cover",
        deKeyword: "e-bike akku schutzhülle regenschutz",
        sourcingKeywordCn: "电助力车电池氯丁橡胶防雨套",
        ukPriceBand: "£15.99 - £21.99",
        dePriceBand: "€16.99 - €23.99",
        demandLogic: "德国电助力自行车普及率极高，雨雪天气保护裸露锂电池触点与冬季续航刚需强烈。",
        microInnovation: "4.5mm 氯丁橡胶保暖减震 + 高反光夜间警示条。",
        complianceHint: "纺织品配件非带电整机，适合 2 件装组合提升毛利",
      },
      {
        nameCn: "防盗单车 AirTag 隐藏水壶架安装底座（配防拆螺丝）",
        ukKeyword: "hidden bike tracker bottle cage mount",
        deKeyword: "fahrrad airtag halterung versteckt",
        sourcingKeywordCn: "自行车隐藏定位器水壶架底座",
        ukPriceBand: "£11.99 - £15.99",
        dePriceBand: "€12.99 - €16.99",
        demandLogic: "伦敦与柏林城市单车盗窃率居高不下，骑行圈刚需隐蔽防盗配件。",
        microInnovation: "配防拆梅花专用螺丝 + 扳手，外观与普通垫片无异。",
        complianceHint: "纯五金塑料底座（不含电子追踪器），规避带电合规壁垒",
      },
    ],
  },
  {
    pattern:
      /\b(kitchen|cooking|limescale|cleaning|pantry|organize|küche|putzen|desk|cable|babyproof|storage|recycling|mülltrennung|3d print|functionalprint|holder|mount|pegboard|tool)\b/i,
    concepts: [
      {
        nameCn: "免打孔桌下铝合金/钢网理线槽与防尘理线扣套装",
        ukKeyword: "under desk cable management tray no drill",
        deKeyword: "kabelkanal schreibtisch ohne bohren",
        sourcingKeywordCn: "免打孔桌下理线槽套装",
        ukPriceBand: "£18.99 - £26.99",
        dePriceBand: "€19.99 - €28.99",
        demandLogic: "欧洲居家办公（WFH）常态化及租房不能打孔痛点，C 型夹式理线槽长期高需求。",
        microInnovation: "加厚防滑硅胶夹垫护桌面 + 附带 20 条可复用魔术扎带。",
        complianceHint: "注意单盒长度控制在标准包裹阈值内，避免产生超长附加费",
      },
      {
        nameCn: "水槽下抽拉式双层窄缝收纳架（小户型厨房免安装）",
        ukKeyword: "under sink pull out organizer shelf",
        deKeyword: "unterschrank organizer küche ausziehbar",
        sourcingKeywordCn: "水槽下抽拉式双层收纳架",
        ukPriceBand: "£19.99 - £27.99",
        dePriceBand: "€21.99 - €29.99",
        demandLogic: "英德小户型厨房与老房橱柜管道杂乱，L 型避管抽拉收纳架复购与送礼率高。",
        microInnovation: "静音阻尼滑轨 + 可移动挂钩杯 + 折叠平板包装压薄体积省头程。",
        complianceHint: "需注意装箱抛重与边角防撞珍珠棉保护",
      },
    ],
  },
];

function buildFallbackConcept(input: AssociateSignalInput) {
  const ukTerm = (
    input.hotKeywords?.ukKeywords?.[0] ||
    input.ukHint ||
    input.title ||
    "home organizer"
  )
    .trim()
    .slice(0, 48);
  const deTerm = (
    input.hotKeywords?.deKeywords?.[0] ||
    input.deHint ||
    ukTerm
  )
    .trim()
    .slice(0, 48);
  const label = input.zhTitle || input.title;
  return [
    {
      nameCn: `围绕「${label.slice(0, 22)}」痛点的实体解决配件`,
      ukKeyword: ukTerm,
      deKeyword: deTerm,
      sourcingKeywordCn:
        input.hotKeywords?.sourcingKeywordsCn?.[0] || label.slice(0, 14),
      ukPriceBand: "£14.99 - £22.99",
      dePriceBand: "€16.99 - €24.99",
      demandLogic:
        "直接承接该信号背后的真实消费痛点，避开泛热点本身，从轻小件高复购配件切入。",
      microInnovation:
        "建议采用 2-4 件组合装 + 免工具安装结构，控制单件重量在 500g 内优化海运利润。",
      complianceHint: "立项前需核实德区 VerpackG 包装法及带电/食品接触类目认证要求",
    },
  ];
}

async function readAiAssocCache(): Promise<
  Record<string, AssociatedProductConcept[]>
> {
  try {
    const row = await prisma.appSetting.findUnique({
      where: { key: PRODUCT_ASSOC_AI_CACHE_KEY },
    });
    if (!row?.value) return {};
    const parsed = JSON.parse(row.value) as Record<
      string,
      AssociatedProductConcept[]
    >;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function writeAiAssocCache(
  cache: Record<string, AssociatedProductConcept[]>
): Promise<void> {
  try {
    const entries = Object.entries(cache).slice(-40);
    await prisma.appSetting.upsert({
      where: { key: PRODUCT_ASSOC_AI_CACHE_KEY },
      update: { value: JSON.stringify(Object.fromEntries(entries)) },
      create: {
        key: PRODUCT_ASSOC_AI_CACHE_KEY,
        value: JSON.stringify(Object.fromEntries(entries)),
      },
    });
  } catch {
    // Ignore DB cache error
  }
}

export async function associateProductsForSignal(
  input: AssociateSignalInput,
  mode: "free" | "ai" = "free"
): Promise<AssociateProductsResponse> {
  const signalTitle = input.zhTitle || input.title;

  if (mode === "ai") {
    const cache = await readAiAssocCache();
    const cached = cache[input.signalId];
    if (cached && cached.length > 0 && cached[0].crossValidation) {
      return {
        signalId: input.signalId,
        signalTitle,
        mode: "ai",
        fromCache: true,
        products: cached,
      };
    }

    const kwSummary = input.hotKeywords
      ? [
          input.hotKeywords.opportunityType
            ? `机会类型: ${input.hotKeywords.opportunityType}`
            : "",
          input.hotKeywords.ukKeywords?.length
            ? `英国参考词: ${input.hotKeywords.ukKeywords.join(", ")}`
            : "",
          input.hotKeywords.deKeywords?.length
            ? `德国参考词: ${input.hotKeywords.deKeywords.join(", ")}`
            : "",
          input.hotKeywords.sourcingKeywordsCn?.length
            ? `1688参考词: ${input.hotKeywords.sourcingKeywordsCn.join(", ")}`
            : "",
        ]
          .filter(Boolean)
          .join("\n")
      : "";

    const prompt = `你是亚马逊英国站(UK)和德国站(DE)的资深跨境选品与供应链微创新总监。
现在有一条真实英德站外/官方情报信号，请结合信号原文、政策约束与重点热词，推演 **3 款最适合中国卖家采购并走中欧海运至 Amazon UK/DE 售卖的具体实体微创新商品**（非大牌电子、非纯数字产品、单件含包装 ≤ 2kg、避开强侵权与超高门槛认证）。

情报详情：
- 来源通道: ${input.signalKind}
- 目标站点: ${input.site}
- 原始标题: ${input.title}
- 中文标题: ${input.zhTitle || input.title}
- 摘要与政策约束: ${input.summary || "无"}
${kwSummary}

严格返回合法 JSON 对象（不要输出 Markdown 围栏外文字）：
{
  "products": [
    {
      "nameCn": "具体实体商品名称与规格（如：德式内倒窗免打孔防盗限位卡扣 2件装）",
      "ukKeyword": "2-5个精准英文词的亚马逊英国核心搜索词",
      "deKeyword": "2-5个精准德文复合词的亚马逊德国核心搜索词",
      "sourcingKeywordCn": "1688 精准找货中文词",
      "ukPriceBand": "建议英亚售价区间，如 £14.99 - £19.99",
      "dePriceBand": "建议德亚售价区间，如 €16.99 - €22.99",
      "demandLogic": "该信号如何催生真实消费需求与核心差异化卖点（1-2句）",
      "microInnovation": "可落地的国内自包装改款与结构微创新建议（控抛重、降退货、配双语说明卡）",
      "complianceHint": "英德站合规注意点（VerpackG / UKCA / CE / 食品级 / 低门槛等）"
    }
  ]
}`;

    const aiRes = await invokeConfiguredAiJson<{
      products?: Array<{
        nameCn?: string;
        ukKeyword?: string;
        deKeyword?: string;
        sourcingKeywordCn?: string;
        ukPriceBand?: string;
        dePriceBand?: string;
        demandLogic?: string;
        microInnovation?: string;
        complianceHint?: string;
      }>;
    }>(prompt, {
      timeoutMs: 35000,
      taskProfile: "fast",
      featureName: "首页信号 AI 深度联想与站内交叉验证",
      manualTrigger: true,
    });

    if (!aiRes.ok || !aiRes.data?.products || aiRes.data.products.length === 0) {
      return {
        signalId: input.signalId,
        signalTitle,
        mode: "ai",
        products: [],
        error:
          aiRes.error ||
          "AI 未返回有效产品联想结果，请检查右上角 API 设置或先查看免费规则联想。",
      };
    }

    const enriched = await Promise.all(
      aiRes.data.products.slice(0, 4).map(async (p, idx) => {
        const ukKw = String(
          p.ukKeyword || input.hotKeywords?.ukKeywords?.[0] || input.ukHint || ""
        ).trim();
        const deKw = String(
          p.deKeyword || input.hotKeywords?.deKeywords?.[0] || input.deHint || ukKw
        ).trim();
        const crossValidation = await crossValidateWithAmazon(ukKw, deKw);
        const supply = classifySupplyStatus(
          crossValidation.ukSuggestCount,
          crossValidation.deSuggestCount
        );
        return {
          id: `${input.signalId}-ai-${idx}`,
          nameCn: String(p.nameCn || "AI 衍生选品方案").trim(),
          ukKeyword: ukKw,
          deKeyword: deKw,
          sourcingKeywordCn: String(p.sourcingKeywordCn || "").trim() || undefined,
          ukPriceBand: String(p.ukPriceBand || "£14.99 - £22.99").trim(),
          dePriceBand: String(p.dePriceBand || "€16.99 - €24.99").trim(),
          demandLogic: String(p.demandLogic || "").trim(),
          microInnovation: String(p.microInnovation || "").trim(),
          complianceHint: String(
            p.complianceHint || "按常规英国/德国站点合规检查"
          ).trim(),
          sourceEngine: "ai_deep" as const,
          ukAmazonCount: crossValidation.ukSuggestCount,
          deAmazonCount: crossValidation.deSuggestCount,
          ukAmazonPreview: crossValidation.ukSuggestSamples,
          deAmazonPreview: crossValidation.deSuggestSamples,
          supplyStatusLabel: supply.label,
          supplyTone: supply.tone,
          crossValidation,
        } satisfies AssociatedProductConcept;
      })
    );

    cache[input.signalId] = enriched;
    await writeAiAssocCache(cache);

    return {
      signalId: input.signalId,
      signalTitle,
      mode: "ai",
      fromCache: false,
      aiModel: aiRes.model,
      aiProvider: aiRes.providerLabel,
      products: enriched,
    };
  }

  // Free zero-Gemini associative pipeline + deterministic Amazon cross-validation
  const haystack = [
    input.title,
    input.summary || "",
    ...(input.tags || []),
    input.ukHint || "",
    input.deHint || "",
    ...(input.hotKeywords?.ukKeywords || []),
    ...(input.hotKeywords?.deKeywords || []),
  ].join(" ");

  const matchedConcepts: Array<{
    nameCn: string;
    ukKeyword: string;
    deKeyword: string;
    sourcingKeywordCn: string;
    ukPriceBand: string;
    dePriceBand: string;
    demandLogic: string;
    microInnovation: string;
    complianceHint: string;
  }> = [];

  for (const node of SIGNAL_OPPORTUNITY_GRAPH) {
    if (node.pattern.test(haystack)) {
      matchedConcepts.push(...node.concepts);
    }
  }

  const baseList =
    matchedConcepts.length > 0
      ? matchedConcepts.slice(0, 3)
      : buildFallbackConcept(input);

  const probeConcepts = await Promise.all(
    baseList.map(async (c, idx) => {
      const crossValidation = await crossValidateWithAmazon(
        c.ukKeyword,
        c.deKeyword
      );
      const supply = classifySupplyStatus(
        crossValidation.ukSuggestCount,
        crossValidation.deSuggestCount
      );
      return {
        id: `${input.signalId}-free-${idx}`,
        ...c,
        sourceEngine: "rule_live_amazon" as const,
        ukAmazonCount: crossValidation.ukSuggestCount,
        deAmazonCount: crossValidation.deSuggestCount,
        ukAmazonPreview: crossValidation.ukSuggestSamples,
        deAmazonPreview: crossValidation.deSuggestSamples,
        supplyStatusLabel: supply.label,
        supplyTone: supply.tone,
        crossValidation,
      } satisfies AssociatedProductConcept;
    })
  );

  // If primary keyword had live Amazon suggestions not yet covered, add 1 live-derived long-tail concept
  const firstUkSample = probeConcepts[0]?.crossValidation.ukSuggestSamples[0];
  if (
    firstUkSample &&
    firstUkSample.length >= 6 &&
    !probeConcepts.some(
      (pc) => pc.ukKeyword.toLowerCase() === firstUkSample.toLowerCase()
    )
  ) {
    try {
      const tr = await translateBatchServer(
        [{ text: firstUkSample, lang: "en" }],
        { maxItems: 2 }
      );
      const deKw = input.deHint || input.hotKeywords?.deKeywords?.[0] || firstUkSample;
      const cv = await crossValidateWithAmazon(firstUkSample, deKw);
      const supply = classifySupplyStatus(cv.ukSuggestCount, cv.deSuggestCount);
      probeConcepts.push({
        id: `${input.signalId}-amz-live`,
        nameCn: tr.translations[firstUkSample] || firstUkSample,
        ukKeyword: firstUkSample,
        deKeyword: deKw,
        sourcingKeywordCn: tr.translations[firstUkSample] || firstUkSample,
        ukPriceBand: "£14.99 - £22.99",
        dePriceBand: "€16.99 - €24.99",
        demandLogic: "由亚马逊英国站实时下拉联想直接命中该高频长尾买家词。",
        microInnovation: "建议转入选品工作台补采前 15 竞品，重点针对差评尺寸或配件缺失痛点改款。",
        complianceHint: "请结合具体类目核对英德包装法与安全标贴要求",
        sourceEngine: "rule_live_amazon",
        ukAmazonCount: cv.ukSuggestCount,
        deAmazonCount: cv.deSuggestCount,
        ukAmazonPreview: cv.ukSuggestSamples,
        deAmazonPreview: cv.deSuggestSamples,
        supplyStatusLabel: supply.label,
        supplyTone: supply.tone,
        crossValidation: cv,
      });
    } catch {
      // Non-fatal
    }
  }

  return {
    signalId: input.signalId,
    signalTitle,
    mode: "free",
    products: probeConcepts,
  };
}
