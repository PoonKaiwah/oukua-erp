/**
 * 英德「低搜索 · 强需求」官方政策、产品安全召回与德国权威测评引擎（客户端/服务端共用）
 * 覆盖：UK DESNZ / DEFRA / DBT / OPSS、德国 produktwarnung.eu / Stiftung Warentest (test.de) / vzbv / Tagesschau
 */

import { decodeHtmlEntities } from "./html-entities";

export type PolicyImpactCategory =
  | "RECALL_VACUUM"
  | "AUTHORITATIVE_TEST"
  | "ENERGY_HEATING"
  | "ECO_RECYCLING"
  | "HOME_SAFETY"
  | "TAX_SUBSIDY";

export type PolicyImpactLevel = "MANDATORY" | "INCENTIVE" | "WATCH";

export type PolicyOpportunityType =
  | "合规替代真空"
  | "补贴节能拉动"
  | "权威测评带货"
  | "消费新规刚需";

export interface PolicyHotKeywords {
  ukKeywords: string[];
  deKeywords: string[];
  longtailKeywords: string[];
  sourcingKeywordsCn: string[];
  opportunityType: PolicyOpportunityType;
}

export interface RawPolicyDocument {
  id: string;
  site: "UK" | "DE";
  sourceName: string;
  title: string;
  zhTitle: string;
  titleEn?: string;
  summary: string;
  zhSummary: string;
  fullSummaryZh?: string;
  articleExcerpt?: string;
  url: string;
  publishedAtMs: number;
  publishedAtLabel: string; // YYYY-MM-DD HH:mm
  isOfficialRecallFeed?: boolean;
  isConsultation?: boolean;
  isAuthoritativeTestFeed?: boolean;
  isConsumerCenterFeed?: boolean;
}

export interface PolicyBulletinCard extends RawPolicyDocument {
  category: PolicyImpactCategory;
  categoryLabel: string;
  impactLevel: PolicyImpactLevel;
  impactBadge: string;
  demandLogic: string;
  suggestedGoods: string[];
  sourcingKeywordCn: string;
  ukKeywordHint: string;
  deKeywordHint: string;
  hotKeywords: PolicyHotKeywords;
  relevanceScore: number;
}

export interface PolicyBulletinsResponse {
  lastFetchedAtMs: number;
  lastFetchedAt: string;
  nextAutoFetchAtMs: number;
  nextAutoFetchAt: string;
  msUntilNextAutoFetch: number;
  dataFreshness: "live" | "cache" | "empty";
  autoRefreshedNow: boolean;
  aiSummarized?: boolean;
  counts: {
    total: number;
    ukCount: number;
    deCount: number;
    recallCount: number;
    testCount: number;
    consultationCount: number;
    energyCount: number;
    ecoCount: number;
    homeCount: number;
    taxCount: number;
  };
  items: PolicyBulletinCard[];
  error?: string;
}

export const POLICY_CATEGORY_META: Record<
  PolicyImpactCategory,
  { label: string; shortLabel: string; pillClassName: string }
> = {
  RECALL_VACUUM: {
    label: "🛡️ 产品安全召回（清场替代）",
    shortLabel: "召回清场",
    pillClassName: "border-red-200 bg-red-50 text-red-700",
  },
  AUTHORITATIVE_TEST: {
    label: "🏆 德国权威测评 (test.de)",
    shortLabel: "权威测评",
    pillClassName: "border-orange-200 bg-orange-50 text-orange-800",
  },
  ENERGY_HEATING: {
    label: "⚡ 家庭能效与供暖",
    shortLabel: "能效供暖",
    pillClassName: "border-amber-200 bg-amber-50 text-amber-800",
  },
  ECO_RECYCLING: {
    label: "♻️ 环保禁令与回收包装",
    shortLabel: "环保回收",
    pillClassName: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  HOME_SAFETY: {
    label: "🏠 居家与租赁强制标准",
    shortLabel: "居家标准",
    pillClassName: "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3]",
  },
  TAX_SUBSIDY: {
    label: "💶 补贴税改与消费民生",
    shortLabel: "补贴税改",
    pillClassName: "border-indigo-200 bg-indigo-50 text-indigo-800",
  },
};

export const POLICY_IMPACT_LEVEL_META: Record<
  PolicyImpactLevel,
  { badge: string; leftBarClassName: string }
> = {
  MANDATORY: {
    badge: "强制合规 / 刚需替代",
    leftBarClassName: "border-l-[3px] border-l-red-500",
  },
  INCENTIVE: {
    badge: "测评带货 / 补贴拉动",
    leftBarClassName: "border-l-[3px] border-l-amber-500",
  },
  WATCH: {
    badge: "中长期消费新规",
    leftBarClassName: "border-l-[3px] border-l-indigo-500",
  },
};

// Filter out irrelevant government admin/military/diplomatic/livestock/finance notices
const NON_CONSUMER_GOV_NOISE: RegExp[] = [
  /\b(military|defence|defense|armed forces|army|navy|raf|nato|offshore oil|offshore gas|carbon dioxide storage|nuclear|fisheries|fishing quota|bovine|cattle|avian influenza|bird flu|livestock|animal health|rabies|horse|equine|veterinary)\b/i,
  /\b(diplomatic|embassy|foreign secretary|sanctions notice|appointment of|appointed as|ministerial code|honours list|peerage|treaty|border force|asylum|migration|employment status|employment rights|self-employed|tribunal|parole|sentencing|court fee|legal aid|broadcasting licence|telecoms spectrum|local government pensions? scheme|public service pension|civil service pension|teachers'? pension|police pension|taxi and private hire|private hire vehicle|offshore penalties|inheritance tax|stamp duty|capital gains|non-dom|corporation tax)\b/i,
  /\b(bundeswehr|verteidigung|rüstung|nato|außenminister|botschaft|waffenlieferung|ukraine-gipfel|parteitag|koalitionsausschuss|umfragewerte|sonntagsfrage|wahlrecht|beamt|tarifvertrag)\b/i,
];

// Filter out pure finance/insurance/banking articles on Stiftung Warentest & vzbv
const NON_PHYSICAL_TEST_NOISE: RegExp =
  /\b(etf|aktien|fonds|girokonto|tagesgeld|festgeld|kreditkarte|baufinanzierung|riester|rentenversicherung|berufsunfähigkeit|haftpflicht|kfz-versicherung|krankenkasse|gesetzliche kranken|rechtsschutz|sterbegeld|erbschaft|steuererklärung|handytarif|stromanbieter wechseln|gasanbieter wechseln|bausparvertrag|schufa|inkasso|flugrecht)\b/i;

interface ProductKeywordExtractor {
  pattern: RegExp;
  ukKeywords: string[];
  deKeywords: string[];
  longtailKeywords: string[];
  sourcingKeywordsCn: string[];
}

const DOMAIN_KEYWORD_EXTRACTORS: ProductKeywordExtractor[] = [
  {
    pattern: /\b(heater|heating|radiator|boiler|heat pump|draught|insulation|heizung|heizlüfter|wärmepumpe|dämmung|heizkosten|thermostat|warm home|energy bill)\b/i,
    ukKeywords: ["radiator reflector foil", "door draught excluder", "smart radiator valve"],
    deKeywords: ["heizkörper reflexionsfolie", "zugluftstopper tür", "heizkörperthermostat"],
    longtailKeywords: ["silicone door draught strip no drill", "fensterdichtung selbstklebend kälte"],
    sourcingKeywordsCn: ["门窗硅胶防风密封条", "暖气片铝箔保温反射膜", "节能温控配件"],
  },
  {
    pattern: /\b(solar|balkonkraftwerk|pv|photovoltaik|inverter|wechselrichter|battery|akku|powerbank|charger|ladegerät|lithium)\b/i,
    ukKeywords: ["flat window solar cable", "fireproof battery bag", "portable power station cover"],
    deKeywords: ["balkonkraftwerk halterung", "flachkabel fensterdurchführung", "feuerfeste akku tasche"],
    longtailKeywords: ["balkonkraftwerk befestigung ohne bohren", "lipo battery fireproof storage bag"],
    sourcingKeywordsCn: ["阳台光伏免打孔支架", "穿窗扁平延长线", "阻燃锂电池防爆收纳袋"],
  },
  {
    pattern: /\b(toy|spielzeug|baby|kinder|stroller|buggy|crib|cots?|choking|verschluck|pushchair|pacifier|schnuller)\b/i,
    ukKeywords: ["silicone baby proofing corner guard", "bpa free baby sensory toy", "stroller organizer bag"],
    deKeywords: ["eckenschutz baby silikon", "kinderwagen organizer tasche", "holzspielzeug ungiftig"],
    longtailKeywords: ["baby safety cabinet locks no drill", "kindersicherung schrank ohne bohren"],
    sourcingKeywordsCn: ["食品级硅胶防撞护角", "免打孔婴儿抽屉安全锁", "母婴推车收纳袋"],
  },
  {
    pattern: /\b(kitchen|küche|air fryer|heißluftfritteuse|coffee|kaffee|kettle|wasserkocher|toaster|blender|pan|pfanne|food|lebensmittel|recycling|mülltrennung|plastik)\b/i,
    ukKeywords: ["air fryer silicone liner", "kitchen food waste caddy", "reusable silicone food bag"],
    deKeywords: ["heißluftfritteuse silikon einsatz", "biomülleimer küche filter", "silikon frischhaltedosen"],
    longtailKeywords: ["countertop compost bin carbon filter", "mülltrennung system küche schmal"],
    sourcingKeywordsCn: ["空气炸锅食品级硅胶烤盘", "带碳滤芯厨余分类垃圾桶", "可折叠硅胶保鲜盒"],
  },
  {
    pattern: /\b(damp|mould|mold|dehumidifier|luftentfeuchter|ventilation|lüftung|schimmel|feuchtigkeit|air purifier|luftreiniger|smoke alarm|rauchmelder)\b/i,
    ukKeywords: ["window condensation absorber", "hanging dehumidifier refill", "hygrometer room thermometer"],
    deKeywords: ["fenster kondenswasser schutz", "luftentfeuchter beutel schrank", "hygrometer raumklima"],
    longtailKeywords: ["reusable dehumidifier moisture absorber", "schimmelschutz abdichtband bad"],
    sourcingKeywordsCn: ["窗台防结露吸水条", "衣柜可替换防潮除湿盒", "高精度电子温湿度计"],
  },
  {
    pattern: /\b(bike|bicycle|e-bike|fahrrad|scooter|e-scooter|helmet|helm|car|auto|tyre|reifen|dashcam|mobility|verkehr)\b/i,
    ukKeywords: ["ebike waterproof battery cover", "bike airtag hidden mount", "car boot organizer foldable"],
    deKeywords: ["e-bike akku schutzhülle", "fahrradhalterung handy wasserdicht", "kofferraum organizer faltbar"],
    longtailKeywords: ["waterproof bike frame bag phone holder", "fahrradschloss halterung rahmen"],
    sourcingKeywordsCn: ["电助力车电池防雨保温套", "自行车防水手机支架包", "汽车后备箱折叠收纳箱"],
  },
  {
    pattern: /\b(vacuum|staubsauger|mop|wischmopp|washing|waschmaschine|toothbrush|zahnbürste|hair dryer|föhn|shaver|rasierer|led|lamp|lampe|smart home)\b/i,
    ukKeywords: ["universal vacuum brush attachment", "microfibre mop pad refill", "led motion sensor cabinet light"],
    deKeywords: ["staubsauger aufsatz universal", "wischmopp ersatzbezüge mikrofaser", "led bewegungsmelder schrank"],
    longtailKeywords: ["rechargeable under cabinet magnetic light", "staubsauger fugendüse flexibel"],
    sourcingKeywordsCn: ["通用吸尘器缝隙刷头配件", "可替换超细纤维拖把布", "磁吸人体感应橱柜灯"],
  },
];

function dedupeStrings(arr: string[], limit = 4): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of arr) {
    const s = String(raw || "").trim();
    if (!s || seen.has(s.toLowerCase())) continue;
    seen.add(s.toLowerCase());
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

function extractCleanTitleHint(title: string): string {
  return decodeHtmlEntities(title)
    .replace(
      /^(Product\s+(?:Safety\s+Report|Recall)|Rückruf|Warnung|Test|Stiftung Warentest)\s*[:：\-–—]\s*/i,
      ""
    )
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(/[,:–—|]/)[0]
    ?.trim()
    .slice(0, 42) || "";
}

/**
 * 构造「需求传导」括号内完整双语内容（严格禁止字符截断）：
 * - 德国站（DE）：（完整德文原文 ｜ EN: 完整英文翻译）
 * - 英国站（UK）：（完整英文原文）
 */
export function buildDemandParenthetical(params: {
  site: "UK" | "DE";
  title: string;
  titleEn?: string;
}): string {
  const cleanOriginal = decodeHtmlEntities(params.title).trim();
  const cleanEn = decodeHtmlEntities(params.titleEn || "").trim();
  if (!cleanOriginal) return "";

  if (params.site === "DE") {
    if (cleanEn && cleanEn.toLowerCase() !== cleanOriginal.toLowerCase()) {
      return `（${cleanOriginal} ｜ EN: ${cleanEn}）`;
    }
    return `（${cleanOriginal}）`;
  }

  return `（${cleanOriginal}）`;
}

export function buildPolicyHotKeywords(params: {
  title: string;
  summary: string;
  site: "UK" | "DE";
  category: PolicyImpactCategory;
  fallbackUk: string;
  fallbackDe: string;
  fallbackCn: string;
}): PolicyHotKeywords {
  const hay = `${params.title} ${params.summary}`;
  const cleanHint = extractCleanTitleHint(params.title);

  const opportunityType: PolicyOpportunityType =
    params.category === "RECALL_VACUUM"
      ? "合规替代真空"
      : params.category === "AUTHORITATIVE_TEST"
      ? "权威测评带货"
      : params.category === "ENERGY_HEATING"
      ? "补贴节能拉动"
      : "消费新规刚需";

  for (const ext of DOMAIN_KEYWORD_EXTRACTORS) {
    if (ext.pattern.test(hay)) {
      return {
        ukKeywords: dedupeStrings(
          [
            ...(params.site === "UK" && cleanHint.length >= 4 && cleanHint.length <= 36
              ? [cleanHint]
              : []),
            ...ext.ukKeywords,
          ],
          3
        ),
        deKeywords: dedupeStrings(
          [
            ...(params.site === "DE" && cleanHint.length >= 4 && cleanHint.length <= 36
              ? [cleanHint]
              : []),
            ...ext.deKeywords,
          ],
          3
        ),
        longtailKeywords: dedupeStrings(ext.longtailKeywords, 2),
        sourcingKeywordsCn: dedupeStrings(ext.sourcingKeywordsCn, 3),
        opportunityType,
      };
    }
  }

  return {
    ukKeywords: dedupeStrings(
      [
        params.site === "UK" && cleanHint ? cleanHint : "",
        params.fallbackUk,
      ],
      3
    ),
    deKeywords: dedupeStrings(
      [
        params.site === "DE" && cleanHint ? cleanHint : "",
        params.fallbackDe,
      ],
      3
    ),
    longtailKeywords: dedupeStrings([`${params.fallbackUk} heavy duty`, `${params.fallbackDe} set`], 2),
    sourcingKeywordsCn: dedupeStrings([params.fallbackCn, "英德合规升级配件"], 3),
    opportunityType,
  };
}

interface PolicyClassificationRule {
  category: PolicyImpactCategory;
  impactLevel: PolicyImpactLevel;
  pattern: RegExp;
  demandLogic: string;
  suggestedGoods: string[];
  sourcingKeywordCn: string;
  ukKeywordHint: string;
  deKeywordHint: string;
}

const POLICY_MATCH_RULES: PolicyClassificationRule[] = [
  {
    category: "RECALL_VACUUM",
    impactLevel: "MANDATORY",
    pattern:
      /\b(recall|product safety|safety alert|safety report|unsafe|electric shock|fire risk|choking|suffocation|burns?|rückruf|produktwarnung|produktsicherheit|verbraucherwarnung|brandgefahr|stromschlag|schadstoff|verletzungsgefahr)\b/i,
    demandLogic:
      "官方强制通报或召回问题商品会清退一批低价不合规竞品，亚马逊站内随即产生替代刚需，适合以高规格、材料/包装升级款快速补位。",
    suggestedGoods: ["合规安全升级替代款", "强化结构与双语警示说明配件", "防摔保护套与安全收纳配件"],
    sourcingKeywordCn: "家居安全防护升级配件",
    ukKeywordHint: "heavy duty safety replacement",
    deKeywordHint: "sicherheit ersatzteil zubehör",
  },
  {
    category: "ENERGY_HEATING",
    impactLevel: "INCENTIVE",
    pattern:
      /\b(energy bill|heating|warm home|insulation|heat pump|boiler|draught|ofgem|smart meter|solar|balcony solar|strompreis|heizung|heizkosten|wärmepumpe|dämmung|balkonkraftwerk|gaspreis|fernwärme|energieeffizienz|energiesparen|energie)\b/i,
    demandLogic:
      "政府调整能源补贴或推动建筑节能减排，直接刺激家庭主动加装低成本保温、防风、太阳能与热能管理配件以降低账单。",
    suggestedGoods: ["门窗硅胶防风密封条", "暖气片铝箔反射保温膜", "阳台光伏免打孔支架与穿墙扁线", "机械/数字温湿度节能表"],
    sourcingKeywordCn: "门窗密封条保温防风贴",
    ukKeywordHint: "window draught excluder seal",
    deKeywordHint: "fensterdichtung wärmedämmung heizung",
  },
  {
    category: "ECO_RECYCLING",
    impactLevel: "MANDATORY",
    pattern:
      /\b(simpler recycling|recycling|plastic ban|single-use|packaging|extended producer|pfand|verpackg|ppwr|mülltrennung|plastikverbot|einweg|mehrweg|umweltbonus|kompost|waste bin|food waste|nachhaltig|reparatur)\b/i,
    demandLogic:
      "环保禁令与垃圾强制分类新规倒逼家庭和商户更换分拣容器、禁用一次性耗材并转向耐用可复用材质（不锈钢/硅胶/玻璃/布艺）。",
    suggestedGoods: ["多格厨房分类垃圾桶/除味过滤芯", "可复用硅胶保鲜袋与食物收纳盒", "无塑环保厨房清洁刷/木浆棉"],
    sourcingKeywordCn: "厨房分类垃圾桶收纳盒",
    ukKeywordHint: "kitchen recycling bin compartment",
    deKeywordHint: "mülltrennung system küche eimer",
  },
  {
    category: "HOME_SAFETY",
    impactLevel: "MANDATORY",
    pattern:
      /\b(renter|awaab|damp|mould|mold|ventilation|dehumidifier|smoke alarm|carbon monoxide|building safety|fire door|mieter|schimmel|feuchtigkeit|lüftung|wohnraum|rauchmelder|hausordnung|sanierung|mobilität|verkehr|fahrrad|e-bike|auto|digital|smart home)\b/i,
    demandLogic:
      "租房、居家质量或出行监管加严（如防潮防霉、通风、骑行与居家智能安全），直接催生低门槛物理防护、防盗与免打孔五金采购需求。",
    suggestedGoods: ["衣柜/房间防潮除湿盒补充装", "浴室/窗台防霉自粘密封胶带", "免打孔窗缝限位锁与通风支架", "骑行/居家防护配件"],
    sourcingKeywordCn: "居家防潮除湿防霉密封带",
    ukKeywordHint: "window damp mould dehumidifier",
    deKeywordHint: "schimmelschutz abdichtband entfeuchter",
  },
  {
    category: "TAX_SUBSIDY",
    impactLevel: "WATCH",
    pattern:
      /\b(vat|tax|tariff|customs|subsidy|grant|cost of living|winter fuel|pension|consumer|recht|zuschuss|förderung|steuer|mwst|rente|bürgergeld|kaufkraft|preise|verbraucher|lieferung|paket|porto|gesundheit|ernährung)\b/i,
    demandLogic:
      "税费、物流费率或居民消费保护政策变动影响家庭预算与选择，民众偏向用高性价比耐用配件（DIY 维修件、替换耗材、自给收纳）替代整机换新。",
    suggestedGoods: ["高性价比通用替换耗材（滤网/密封圈/刷头）", "DIY 家居维修五金小套装", "居家省空间折叠收纳盒"],
    sourcingKeywordCn: "家居耐用替换配件收纳盒",
    ukKeywordHint: "home repair organizer replacement",
    deKeywordHint: "haushalt ersatzteile aufbewahrung",
  },
];

export function evaluatePolicyDocument(
  rawDoc: RawPolicyDocument
): PolicyBulletinCard | null {
  const cleanTitle = decodeHtmlEntities(rawDoc.title);
  const cleanZhTitle = decodeHtmlEntities(rawDoc.zhTitle || "");
  const cleanTitleEn = decodeHtmlEntities(
    rawDoc.titleEn || (rawDoc.site === "UK" ? cleanTitle : "")
  );
  const cleanSummary = decodeHtmlEntities(rawDoc.summary || "", {
    preserveNewlines: true,
  });
  const cleanZhSummary = decodeHtmlEntities(rawDoc.zhSummary || "", {
    preserveNewlines: true,
  });
  const cleanFullSummaryZh = decodeHtmlEntities(rawDoc.fullSummaryZh || "", {
    preserveNewlines: true,
  });

  const doc: RawPolicyDocument = {
    ...rawDoc,
    title: cleanTitle,
    zhTitle: cleanZhTitle,
    titleEn: cleanTitleEn || undefined,
    summary: cleanSummary,
    zhSummary: cleanZhSummary,
    fullSummaryZh: cleanFullSummaryZh || undefined,
  };

  const haystack = `${doc.title} ${doc.summary}`.trim();
  if (!doc.title.trim()) return null;

  if (
    !doc.isOfficialRecallFeed &&
    NON_CONSUMER_GOV_NOISE.some((re) => re.test(haystack))
  ) {
    return null;
  }

  const parenthetical = buildDemandParenthetical({
    site: doc.site,
    title: doc.title,
    titleEn: doc.titleEn,
  });

  // 1. Official Recall Feeds (UK OPSS & DE produktwarnung.eu)
  if (doc.isOfficialRecallFeed) {
    const recallRule = POLICY_MATCH_RULES[0];
    const keywordHint = extractCleanTitleHint(doc.title) || doc.title;
    const hotKeywords = buildPolicyHotKeywords({
      title: doc.title,
      summary: doc.summary,
      site: doc.site,
      category: "RECALL_VACUUM",
      fallbackUk: doc.site === "UK" ? keywordHint : recallRule.ukKeywordHint,
      fallbackDe: doc.site === "DE" ? keywordHint : recallRule.deKeywordHint,
      fallbackCn: recallRule.sourcingKeywordCn,
    });
    return {
      ...doc,
      category: "RECALL_VACUUM",
      categoryLabel: POLICY_CATEGORY_META.RECALL_VACUUM.label,
      impactLevel: "MANDATORY",
      impactBadge: POLICY_IMPACT_LEVEL_META.MANDATORY.badge,
      demandLogic: `${
        doc.site === "DE" ? "德国产品召回预警" : "英国 OPSS 官方安全通报"
      }${parenthetical}。该类目因安全缺陷被清退一批低质竞品，可反向排查同类低分链接，以高合规升级款切入替代真空。`,
      suggestedGoods: hotKeywords.sourcingKeywordsCn,
      sourcingKeywordCn:
        hotKeywords.sourcingKeywordsCn[0] || recallRule.sourcingKeywordCn,
      ukKeywordHint: hotKeywords.ukKeywords[0] || recallRule.ukKeywordHint,
      deKeywordHint: hotKeywords.deKeywords[0] || recallRule.deKeywordHint,
      hotKeywords,
      relevanceScore: 95,
    };
  }

  // 2. German Authoritative Consumer Testing (Stiftung Warentest - test.de)
  if (doc.isAuthoritativeTestFeed) {
    if (NON_PHYSICAL_TEST_NOISE.test(haystack)) {
      return null;
    }
    const keywordHint = extractCleanTitleHint(doc.title) || doc.title;
    const hotKeywords = buildPolicyHotKeywords({
      title: doc.title,
      summary: doc.summary,
      site: "DE",
      category: "AUTHORITATIVE_TEST",
      fallbackUk: keywordHint,
      fallbackDe: keywordHint,
      fallbackCn: "德国测评同款升级配件",
    });
    return {
      ...doc,
      category: "AUTHORITATIVE_TEST",
      categoryLabel: POLICY_CATEGORY_META.AUTHORITATIVE_TEST.label,
      impactLevel: "INCENTIVE",
      impactBadge: "权威测评带货 · 德亚搜索升温",
      demandLogic: `德国最权威消费测评机构 Stiftung Warentest 发布品类实测${parenthetical}。德国买家极度信赖 test.de 结论，上榜品类及对应替换耗材/保护配件常在德亚迅速起量。`,
      suggestedGoods: hotKeywords.sourcingKeywordsCn,
      sourcingKeywordCn:
        hotKeywords.sourcingKeywordsCn[0] || "德国测评品类配套耗材",
      ukKeywordHint: hotKeywords.ukKeywords[0] || keywordHint,
      deKeywordHint: hotKeywords.deKeywords[0] || keywordHint,
      hotKeywords,
      relevanceScore: 92,
    };
  }

  // 3. Consumer Center (vzbv.de) & Government Policies
  if (doc.isConsumerCenterFeed && NON_PHYSICAL_TEST_NOISE.test(haystack)) {
    return null;
  }

  for (const rule of POLICY_MATCH_RULES) {
    if (rule.pattern.test(haystack)) {
      const catMeta = POLICY_CATEGORY_META[rule.category];
      const lvlMeta = POLICY_IMPACT_LEVEL_META[rule.impactLevel];
      const baseScore =
        rule.impactLevel === "MANDATORY"
          ? 90
          : rule.impactLevel === "INCENTIVE"
          ? 82
          : 70;
      const hotKeywords = buildPolicyHotKeywords({
        title: doc.title,
        summary: doc.summary,
        site: doc.site,
        category: rule.category,
        fallbackUk: rule.ukKeywordHint,
        fallbackDe: rule.deKeywordHint,
        fallbackCn: rule.sourcingKeywordCn,
      });
      const prefix =
        doc.site === "DE" ? "德国官方/消费新规" : "英国官方政策动向";
      return {
        ...doc,
        category: rule.category,
        categoryLabel: catMeta.label,
        impactLevel: rule.impactLevel,
        impactBadge: lvlMeta.badge,
        demandLogic: `${prefix}${parenthetical}。${rule.demandLogic}`,
        suggestedGoods:
          hotKeywords.sourcingKeywordsCn.length > 0
            ? hotKeywords.sourcingKeywordsCn
            : rule.suggestedGoods,
        sourcingKeywordCn:
          hotKeywords.sourcingKeywordsCn[0] || rule.sourcingKeywordCn,
        ukKeywordHint: hotKeywords.ukKeywords[0] || rule.ukKeywordHint,
        deKeywordHint: hotKeywords.deKeywords[0] || rule.deKeywordHint,
        hotKeywords,
        relevanceScore: doc.isConsultation ? baseScore + 4 : baseScore,
      };
    }
  }

  // Allow vzbv consumer center items that didn't hit noise into TAX_SUBSIDY / WATCH
  if (doc.isConsumerCenterFeed) {
    const fallbackRule = POLICY_MATCH_RULES[POLICY_MATCH_RULES.length - 1];
    const hotKeywords = buildPolicyHotKeywords({
      title: doc.title,
      summary: doc.summary,
      site: "DE",
      category: "TAX_SUBSIDY",
      fallbackUk: fallbackRule.ukKeywordHint,
      fallbackDe: extractCleanTitleHint(doc.title) || fallbackRule.deKeywordHint,
      fallbackCn: fallbackRule.sourcingKeywordCn,
    });
    return {
      ...doc,
      category: "TAX_SUBSIDY",
      categoryLabel: POLICY_CATEGORY_META.TAX_SUBSIDY.label,
      impactLevel: "WATCH",
      impactBadge: POLICY_IMPACT_LEVEL_META.WATCH.badge,
      demandLogic: `德国联邦消费者中心（vzbv）发布消费动态${parenthetical}。反映德国民众在能源、健康、出行与数字生活上的最新消费诉求。`,
      suggestedGoods: hotKeywords.sourcingKeywordsCn,
      sourcingKeywordCn:
        hotKeywords.sourcingKeywordsCn[0] || fallbackRule.sourcingKeywordCn,
      ukKeywordHint: hotKeywords.ukKeywords[0] || fallbackRule.ukKeywordHint,
      deKeywordHint: hotKeywords.deKeywords[0] || fallbackRule.deKeywordHint,
      hotKeywords,
      relevanceScore: 72,
    };
  }

  return null;
}
