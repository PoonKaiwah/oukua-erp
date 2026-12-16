import { computeDaysSince, type CompetitorInput } from "./evaluation";
import { normalizeCompetitorSite } from "./competitor-utils";

export interface AutoInsightItem {
  id: string;
  category: "评分痛点" | "价格带机会" | "跟卖与红海" | "新品与类目特征";
  tone: "opportunity" | "warning" | "neutral";
  title: string;
  detail: string;
}

interface PriceBandSummary {
  site: "UK" | "DE";
  symbol: "£" | "€";
  min: number;
  max: number;
  median: number;
  gapFrom: number;
  gapTo: number;
  gapRatio: number;
  count: number;
}

function analyzeSitePriceBand(
  competitors: CompetitorInput[],
  site: "UK" | "DE"
): PriceBandSummary | null {
  const prices = competitors
    .filter((c) => normalizeCompetitorSite(c.site, c.currency) === site && c.price > 0)
    .map((c) => Number(c.price))
    .sort((a, b) => a - b);

  if (prices.length === 0) return null;

  const min = prices[0];
  const max = prices[prices.length - 1];
  const mid = Math.floor(prices.length / 2);
  const median =
    prices.length % 2 === 0 ? (prices[mid - 1] + prices[mid]) / 2 : prices[mid];

  let gapFrom = min;
  let gapTo = max;
  let maxGap = 0;
  for (let i = 1; i < prices.length; i++) {
    const diff = prices[i] - prices[i - 1];
    if (diff > maxGap) {
      maxGap = diff;
      gapFrom = prices[i - 1];
      gapTo = prices[i];
    }
  }

  return {
    site,
    symbol: site === "DE" ? "€" : "£",
    min,
    max,
    median,
    gapFrom,
    gapTo,
    gapRatio: median > 0 ? maxGap / median : 0,
    count: prices.length,
  };
}

function detectCategoryMicroInnovation(corpus: string): {
  domain: string;
  advice: string;
} {
  const text = corpus.toLowerCase();

  if (
    /bottle|flask|tumbler|trinkflasche|isolierflasche|水壶|保温杯|水杯/.test(text)
  ) {
    return {
      domain: "保温饮水/杯壶类目",
      advice:
        "英德买家对杯壶类差评集中在「盖子漏水、吸管难清洗、杯底磕碰掉漆与保温衰减」。建议标配食品级加厚硅胶密封圈 + 双盖（直饮/吸管）+ 静音防滑硅胶底套，并随盒附赠长柄清洁刷与德英双语清洗说明卡。",
    };
  }

  if (
    /heat|blanket|warmer|heiz|wärme|thermo|取暖|电热|暖手|发热/.test(text)
  ) {
    return {
      domain: "冬季保暖/温控小家电",
      advice:
        "欧洲冬季温控产品高度关注「能耗电费、自动断电安全与面料可机洗」。建议在标题与五点突出低功率省电（Wh/小时成本）、多档定时自动关机保护，并提前备齐 CE/UKCA、WEEE 与德英双语安全警示贴。",
    };
  }

  if (
    /organizer|storage|rack|shelf|basket|box|aufbewahrung|ordnung|收纳|置物架|整理/.test(
      text
    )
  ) {
    return {
      domain: "家居收纳/厨房整理",
      advice:
        "收纳类高频痛点为「承重变形、卡扣易断、与欧标橱柜尺寸不匹配及头程抛重过大」。建议优化可折叠/嵌套结构压缩包装体积以压低 FBA 费，提供明确厘米（cm）尺寸图与免打孔加强承重配件。",
    };
  }

  if (
    /led|lamp|light|charger|cable|usb|bluetooth|wireless|lampe|licht|灯|充电|数码|蓝牙/.test(
      text
    )
  ) {
    return {
      domain: "3C 数码与照明配件",
      advice:
        "数码照明类差评多发于「续航虚标、接口松动、色温频闪与无英规/欧规适配头」。建议明确真实续航实测参数、采用 USB-C 通用快充与记忆调光功能，同时严检英国 BS1363 / 欧盟插头及电池法合规。",
    };
  }

  if (
    /pet|dog|cat|hund|katze|宠物|猫|狗/.test(text)
  ) {
    return {
      domain: "宠物用品",
      advice:
        "英德宠物主极度看重「咬不烂的耐用度、易拆洗去异味与无毒材质证明」。建议选用加厚防抓咬面料、可拆机洗内胆，并在主图直观呈现大/中/小型犬体长尺码对照表降低退货率。",
    };
  }

  if (
    /camp|outdoor|hike|tent|bike|run|sport|fahrrad|运动|露营|户外|骑行/.test(text)
  ) {
    return {
      domain: "户外运动与出行",
      advice:
        "英德户外场景（多雨湿冷、冬季天黑早）核心痛点在「防水防滑、夜间高反光安全与轻量化收纳」。建议强化 IPX 级防水工艺与高可视反光条细节，并附送便携收纳袋提升礼盒质感。",
    };
  }

  if (
    /kitchen|silicone|cut|chop|coffee|tea|küche|kaffee|厨房|咖啡|烘焙/.test(text)
  ) {
    return {
      domain: "厨房小工具与餐厨",
      advice:
        "德国与英国厨房用品重点关注「可进洗碗机（Dishwasher Safe / Spülmaschinenfest）、无异味及 LFGB 食品接触安全」。建议加厚防烫手柄并在包装与详情页清晰标注耐温范围与洗碗机友好特性。",
    };
  }

  return {
    domain: "细分消费品微创新",
    advice:
      "建议重点抓取样本中 4.0★ 以下竞品的 1–3 星高频差评（重点排查材质单薄、配件缺失、说明书仅有英文缺少德文、包装破损导致的退货），通过增加实用小配件与德英双语彩盒包装实现低成本差异化。",
  };
}

/**
 * Automatically synthesize 3–4 structured micro-innovation & risk insights
 * from collected competitor ratings, price bands, seller competition, and keyword/domain features.
 */
export function generateAutoPainPointInsights(params: {
  competitors: CompetitorInput[];
  siteScope?: "ALL" | "UK" | "DE";
  ukKeyword?: string;
  deKeyword?: string;
  productName?: string;
  referenceDate?: Date;
}): AutoInsightItem[] {
  const {
    competitors,
    siteScope = "ALL",
    ukKeyword = "",
    deKeyword = "",
    productName = "",
    referenceDate = new Date(),
  } = params;

  if (competitors.length === 0) {
    return [];
  }

  const insights: AutoInsightItem[] = [];
  const totalCount = competitors.length;

  // 1. Rating distribution & < 4.3★ pain-point opportunity
  const rated = competitors.filter((c) => Number(c.rating) > 0);
  const lowRated = rated.filter((c) => Number(c.rating) < 4.3);
  const lowRatedPct =
    rated.length > 0 ? Math.round((lowRated.length / rated.length) * 100) : 0;
  const lowRatedHot = [...lowRated].sort(
    (a, b) => (Number(b.monthlySales) || 0) - (Number(a.monthlySales) || 0)
  )[0];

  if (rated.length === 0) {
    insights.push({
      id: "rating-empty",
      category: "评分痛点",
      tone: "neutral",
      title: "暂缺竞品星级数据，建议补抓详情页评分",
      detail:
        "当前样本暂未包含有效星级评分，建议通过 Chrome 插件在搜索页或单品页重新同步，以便系统识别 < 4.3★ 的痛点突破口。",
    });
  } else if (lowRatedPct >= 40) {
    const sampleHint = lowRatedHot
      ? `典型如 ${lowRatedHot.brand}（${lowRatedHot.asin}，${lowRatedHot.rating.toFixed(
          1
        )}★ 但月销仍达 ${lowRatedHot.monthlySales.toLocaleString()} 件），说明买家有强需求却对现有产品不满。`
      : "";
    insights.push({
      id: "rating-opportunity",
      category: "评分痛点",
      tone: "opportunity",
      title: `${lowRatedPct}% 竞品低于 4.3★（${lowRated.length}/${rated.length} 款），微创新窗口显著`,
      detail: `${sampleHint}建议优先下载这些低分高销竞品的 1–3 星差评，针对高频质量短板做结构加厚与品控升级，上市即有机会实现评分降维打击。`,
    });
  } else if (lowRated.length > 0) {
    insights.push({
      id: "rating-targeted",
      category: "评分痛点",
      tone: "opportunity",
      title: `存在 ${lowRated.length} 款 < 4.3★ 竞品（占比 ${lowRatedPct}%），可定向切入痛点`,
      detail: `${
        lowRatedHot
          ? `重点对标 ${lowRatedHot.brand}（${lowRatedHot.rating.toFixed(
              1
            )}★，月销 ${lowRatedHot.monthlySales.toLocaleString()} 件）的体验短板，`
          : ""
      }其余头部链接评分已较稳定，切忌只做同质化低价款，需围绕外观质感、附赠配件或德英本地化说明书做精准微创新。`,
    });
  } else {
    const avgRating =
      rated.reduce((sum, c) => sum + Number(c.rating), 0) / rated.length;
    insights.push({
      id: "rating-high-bar",
      category: "评分痛点",
      tone: "warning",
      title: `全部样本均 ≥ 4.3★（均分 ${avgRating.toFixed(2)}★），品质基准线较高`,
      detail:
        "该细分市场现有产品成熟度高、硬伤较少，单纯靠“修差评”难以快速起量。建议转向套装组合（Bundle）、季节礼盒包装或更细分使用场景切入，并严格把控首批次大货质检防止前期掉星。",
    });
  }

  // 2. Price band gap analysis (strictly separated by UK £ and DE €, never mixed)
  const ukBand =
    siteScope !== "DE" ? analyzeSitePriceBand(competitors, "UK") : null;
  const deBand =
    siteScope !== "UK" ? analyzeSitePriceBand(competitors, "DE") : null;
  const activeBands = [ukBand, deBand].filter(
    (b): b is PriceBandSummary => b !== null
  );

  if (activeBands.length > 0) {
    const bandSummaries = activeBands.map((b) => {
      const hasNotableGap = b.count >= 3 && b.gapRatio >= 0.22;
      if (hasNotableGap) {
        return `${b.site} 售价区间 ${b.symbol}${b.min.toFixed(2)}–${
          b.symbol
        }${b.max.toFixed(2)}（中位 ${b.symbol}${b.median.toFixed(2)}），在 ${
          b.symbol
        }${b.gapFrom.toFixed(2)}–${b.symbol}${b.gapTo.toFixed(
          2
        )} 之间存在明显价格断层，适合通过配件/礼盒升级卡位该真空带`;
      }
      return `${b.site} 售价集中在 ${b.symbol}${b.min.toFixed(2)}–${
        b.symbol
      }${b.max.toFixed(2)}（中位 ${b.symbol}${b.median.toFixed(2)}），价格带较紧凑`;
    });

    const hasAnyGap = activeBands.some((b) => b.count >= 3 && b.gapRatio >= 0.22);
    insights.push({
      id: "price-band",
      category: "价格带机会",
      tone: hasAnyGap ? "opportunity" : "neutral",
      title: hasAnyGap
        ? "检测到可切入的中高端价格断层"
        : "主流价格带分布紧密，需以价值感撑住毛利",
      detail: `${bandSummaries.join("；")}。定价建议避开最低价引流段，力争锚定中位价以上 10%–20% 以覆盖英德 VAT 与广告成本。`,
    });
  }

  // 3. Sellers count / hijacking & generic red-ocean risk
  const multiSellers = competitors.filter(
    (c) => Math.max(1, Number(c.sellersCount) || 1) > 1
  );
  const multiSellerPct = Math.round((multiSellers.length / totalCount) * 100);
  const maxSellers = competitors.reduce(
    (max, c) => Math.max(max, Math.max(1, Number(c.sellersCount) || 1)),
    1
  );

  if (multiSellers.length > 0 && (multiSellerPct >= 30 || maxSellers >= 4)) {
    insights.push({
      id: "sellers-risk",
      category: "跟卖与红海",
      tone: "warning",
      title: `存在通货跟卖风险：${multiSellers.length} 款竞品出现多卖家跟卖（最高 ${maxSellers} 家）`,
      detail: `样本中 ${multiSellerPct}% 的链接存在 2 家以上跟卖，说明该类目公模流通度高、容易陷入价格战。强烈建议避开 1688 纯通货白牌，至少完成定制包装、独家配件组合或申请 UK/EU 商标与品牌备案（透明计划防跟卖）。`,
    });
  } else if (multiSellers.length > 0) {
    insights.push({
      id: "sellers-moderate",
      category: "跟卖与红海",
      tone: "neutral",
      title: `少数链接存在跟卖（${multiSellers.length}/${totalCount} 款，最高 ${maxSellers} 家），整体可控`,
      detail:
        "市场以品牌独卖为主，但个别爆款已出现渠道分销或跟卖迹象。建议在新品打样阶段同步规划自有品牌 Logo 丝印与定制彩盒，降低后期起量后被恶搞跟卖的概率。",
    });
  } else {
    insights.push({
      id: "sellers-clean",
      category: "跟卖与红海",
      tone: "opportunity",
      title: "当前样本全部为 1 家独卖，品牌隔离度高、通货跟卖少",
      detail:
        "说明类目卖家普遍具备私模或品牌备案意识，价格体系较稳定；同时意味着同行知识产权维权意愿强，立项前务必通过区块 D 的 EUIPO / UKIPO / Google Patents 严查外观专利。",
    });
  }

  // 4. Keyword & category feature insight + recent 180d new listing signal
  const corpus = [
    productName,
    ukKeyword,
    deKeyword,
    ...competitors.slice(0, 12).map((c) => c.title),
  ].join(" ");
  const domainHint = detectCategoryMicroInnovation(corpus);

  const hotNewCount = competitors.filter((c) => {
    const d = computeDaysSince(c.listingDate, referenceDate);
    return d !== null && d >= 0 && d <= 180 && (Number(c.monthlySales) || 0) >= 300;
  }).length;

  insights.push({
    id: "category-feature",
    category: "新品与类目特征",
    tone: hotNewCount > 0 ? "opportunity" : "neutral",
    title:
      hotNewCount > 0
        ? `${domainHint.domain} · 近半年已有 ${hotNewCount} 款新品跑出 300+ 月销`
        : `${domainHint.domain} · 英德本地化微创新落地建议`,
    detail: domainHint.advice,
  });

  return insights;
}

export function formatInsightsAsSummaryText(insights: AutoInsightItem[]): string {
  return insights.map((i) => `【${i.category}】${i.title}：${i.detail}`).join("\n");
}
