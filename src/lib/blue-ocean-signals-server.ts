import { prisma } from "./prisma";
import { fetchTextWithOptionalProxy } from "./proxy-fetch";
import { translateBatchServer } from "./translate-server";
import type {
  BlueOceanSignalItem,
  BlueOceanSignalsResponse,
  NicheFocusCategory,
  SignalHotKeywords,
  WeatherPulseSummary,
} from "./blue-ocean-signals";

export const BLUE_OCEAN_STORE_KEY = "BLUE_OCEAN_SIGNALS_STORE_V4";
export const BLUE_OCEAN_AUTO_FETCH_INTERVAL_MS = 12 * 60 * 60 * 1000; // 12h cycle

interface PersistedBlueOceanStore {
  lastFetchedAtMs: number;
  lastFetchedAt: string;
  weatherPulses: WeatherPulseSummary[];
  items: BlueOceanSignalItem[];
}

const globalForBlueOcean = globalThis as unknown as {
  __erpBlueOceanInFlight?: Promise<PersistedBlueOceanStore>;
};

function formatDateTime(ms = Date.now()): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function decodeXml(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return m ? decodeXml(m[1]) : "";
}

function dedupeKeywords(arr: string[], limit = 3): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of arr) {
    const s = String(raw || "")
      .replace(/[\r\n]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!s || s.length < 2) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

export function classifyNicheCategory(text: string): NicheFocusCategory {
  const hay = text.toLowerCase();
  if (
    /\b(dog|cat|pet|puppy|kitten|hund|katze|haustier|litter|leash|fur|hair removal|krallen)\b/i.test(
      hay
    )
  ) {
    return "PETS";
  }
  if (
    /\b(bike|bicycle|cycling|ebike|e-bike|tire|tyre|chain|helmet|fahrrad|camping|tent|hiking|outdoor|trail|backpack|car|auto|motorrad)\b/i.test(
      hay
    )
  ) {
    return "CYCLING_OUTDOOR";
  }
  if (
    /\b(garden|lawn|plant|soil|watering|slug|weed|pest|greenhouse|patio|gazebo|garten|rasen|pflanze|balkon)\b/i.test(
      hay
    )
  ) {
    return "GARDEN";
  }
  if (
    /\b(kitchen|cooking|fridge|pantry|food storage|cleaning|stain|laundry|sink|bathroom|organize|limescale|kalk|küche|putzen|reinigung|ordnung|haushalt)\b/i.test(
      hay
    )
  ) {
    return "KITCHEN_CLEAN";
  }
  if (
    /\b(desk|cable|usb|smart home|sensor|zigbee|matter|charger|ergonomic|3d print|functionalprint|holder|mount|bracket|clip|organizer|gadget|tech|gridfinity|pegboard)\b/i.test(
      hay
    )
  ) {
    return "TECH_DESIGN";
  }
  if (
    /\b(draught|draft|condensation|mould|mold|damp|seal|insulation|pipe|frost|leaking|door|window|drehkipp|kippfenster|plissee|wall|screw|drill|diy|heimwerken|wohnen|hausbau|zugluft|schimmel|dichtung|balkonkraftwerk)\b/i.test(
      hay
    )
  ) {
    return "HOME_SEALING";
  }
  return "OTHER";
}

interface NicheHotKeywordTemplate {
  pattern: RegExp;
  uk: string[];
  de: string[];
  longtail: string[];
  cn: string[];
}

const SIGNAL_KEYWORD_TEMPLATES: NicheHotKeywordTemplate[] = [
  {
    pattern: /\b(drehkipp|kippfenster|plissee|fliegengitter|tilt and turn|sash window|window restrictor)\b/i,
    uk: ["tilt and turn window restrictor", "no drill window screen"],
    de: ["kippfenster sicherung ohne bohren", "plissee klemmfix ohne bohren"],
    longtail: ["drehkipp fenster fliegengitter magnet", "no drill upvc window vent lock"],
    cn: ["德式内开内倒窗免打孔卡扣", "免打孔磁吸防蚊纱窗", "百叶窗夹装配件"],
  },
  {
    pattern: /\b(condensation|damp|mould|mold|schimmel|feuchtigkeit|dehumidifier|luftentfeuchter)\b/i,
    uk: ["window condensation absorber", "hanging dehumidifier refill"],
    de: ["fenster kondenswasser schutzmatte", "luftentfeuchter beutel schrank"],
    longtail: ["reusable window condensation strip", "schimmelschutz silikon abdichtband"],
    cn: ["窗台防结露吸水条", "衣柜防潮除湿袋补充装", "防霉自粘密封胶带"],
  },
  {
    pattern: /\b(draught|draft|zugluft|insulation|heating|radiator|pipes?|freezing|frost|kälte|wasserhahn)\b/i,
    uk: ["silicone door draught excluder", "outdoor tap frost cover"],
    de: ["türdichtung zugluftstopper", "wasserhahn frostschutz haube"],
    longtail: ["radiator reflector foil magnetic", "pipe insulation foam sleeve outdoor"],
    cn: ["门底硅胶隔音防风条", "户外水龙头加厚防冻罩", "暖气片铝箔保温膜"],
  },
  {
    pattern: /\b(balkonkraftwerk|balcony solar|solar panel|power station|flachkabel)\b/i,
    uk: ["balcony solar panel bracket", "flat window solar cable"],
    de: ["balkonkraftwerk halterung gitterbalkon", "flachkabel fensterdurchführung solar"],
    longtail: ["balkonkraftwerk befestigung ohne bohren", "solar cable entry gland waterproof"],
    cn: ["阳台光伏免打孔支架", "穿窗超薄光伏扁线", "储能电源防水收纳包"],
  },
  {
    pattern: /\b(dog|cat|pet|puppy|hund|katze|katzenhaare|pet hair|chewing|scratch|krallen|litter)\b/i,
    uk: ["reusable pet hair remover roller", "cat scratch furniture protector"],
    de: ["tierhaarentferner bürste sofa", "kratzschutz möbel katze transparent"],
    longtail: ["waterproof dog car seat cover hammock", "pet hair remover laundry ball"],
    cn: ["双面自洁宠物除毛滚刷", "防猫抓透明家具保护贴", "宠物车载防水防脏垫"],
  },
  {
    pattern: /\b(ebike|e-bike|bike|bicycle|cycling|fahrrad|tire|tyre|helmet|scooter)\b/i,
    uk: ["ebike waterproof battery cover", "bike airtag hidden mount"],
    de: ["e-bike akku schutzhülle neopren", "fahrradhalterung handy wasserdicht"],
    longtail: ["ebike display waterproof cover rain", "heavy duty bike wall mount hook"],
    cn: ["E-Bike 电池氯丁橡胶防雨套", "单车隐藏定位器水壶架底座", "防水自行车车把包"],
  },
  {
    pattern: /\b(kitchen|küche|limescale|kalk|under sink|pantry|storage|cleaning|putzen|plastik|recycling)\b/i,
    uk: ["under sink pull out organizer", "silicone faucet splash guard"],
    de: ["unterschrank organizer ausziehbar", "silikon wasserhahn spritzschutz"],
    longtail: ["small kitchen expandable shelf rack", "reusable silicone food storage bags"],
    cn: ["水槽下抽拉式伸缩收纳架", "厨房硅胶防溅沥水垫", "窄缝多层厨房收纳车"],
  },
  {
    pattern: /\b(gazebo|slug|garden|garten|balkon|sichtschutz|sturm|wind|anchor|gutter|watering|lawn|soil)\b/i,
    uk: ["heavy duty ground anchor storm strap", "copper slug tape barrier"],
    de: ["bodenanker sturmsicherung garten", "balkon sichtschutz ohne bohren"],
    longtail: ["terracotta self watering plant spikes", "stainless steel downspout leaf guard"],
    cn: ["庭院防风螺旋地锚套装", "阳台免打孔遮挡防风网", "铜箔防蜗牛胶带与滴灌器"],
  },
  {
    pattern: /\b(cable|desk|3d print|functionalprint|holder|mount|bracket|pegboard|gridfinity|tool|organizer|babyproof)\b/i,
    uk: ["under desk cable management tray", "magnetic tool holder wall rack"],
    de: ["kabelkanal schreibtisch ohne bohren", "werkzeughalter wand magnetisch"],
    longtail: ["modular desk drawer organizer bins", "no drill baby cabinet safety locks"],
    cn: ["免打孔桌下理线槽套装", "洞洞板/模块化工具挂架", "免打孔桌面防撞理线扣"],
  },
];

export function buildSignalHotKeywords(params: {
  title: string;
  summary: string;
  site: "UK" | "DE" | "BOTH";
  ukHint?: string;
  deHint?: string;
  amazonPreview?: string[];
  niche: NicheFocusCategory;
}): SignalHotKeywords {
  const hay = `${params.title} ${params.summary} ${params.ukHint || ""} ${
    params.deHint || ""
  }`;
  const matched = SIGNAL_KEYWORD_TEMPLATES.find((t) => t.pattern.test(hay));
  const cleanUkHint =
    params.ukHint && params.ukHint.length >= 3 && params.ukHint.length <= 42
      ? params.ukHint
      : "";
  const cleanDeHint =
    params.deHint && params.deHint.length >= 3 && params.deHint.length <= 42
      ? params.deHint
      : "";

  if (matched) {
    return {
      ukKeywords: dedupeKeywords(
        [
          ...(cleanUkHint ? [cleanUkHint] : []),
          ...matched.uk,
          ...(params.site !== "DE" ? (params.amazonPreview || []).slice(0, 1) : []),
        ],
        3
      ),
      deKeywords: dedupeKeywords(
        [
          ...(cleanDeHint ? [cleanDeHint] : []),
          ...matched.de,
          ...(params.site === "DE" ? (params.amazonPreview || []).slice(0, 1) : []),
        ],
        3
      ),
      longtailKeywords: dedupeKeywords(
        [...(params.amazonPreview || []).slice(0, 2), ...matched.longtail],
        2
      ),
      sourcingKeywordsCn: dedupeKeywords(matched.cn, 3),
    };
  }

  const fallbackByNiche: Record<
    NicheFocusCategory,
    { uk: string[]; de: string[]; cn: string[] }
  > = {
    HOME_SEALING: {
      uk: ["home draught seal kit", "no drill door stopper"],
      de: ["türdichtung selbstklebend", "haus reparatur zubehör"],
      cn: ["居家门窗密封维修配件", "免打孔防撞五金"],
    },
    KITCHEN_CLEAN: {
      uk: ["kitchen space saver organizer", "microfibre cleaning brush set"],
      de: ["küche ordnungssystem platzsparend", "reinigungsbürste fugen set"],
      cn: ["厨房省空间收纳架", "精细缝隙清洁刷套装"],
    },
    PETS: {
      uk: ["pet grooming brush", "dog travel water bottle"],
      de: ["haustier fellpflege bürste", "hunde trinkflasche unterwegs"],
      cn: ["宠物除毛护理配件", "宠物户外便携出行件"],
    },
    CYCLING_OUTDOOR: {
      uk: ["bike waterproof accessory bag", "camping lightweight repair kit"],
      de: ["fahrrad zubehör wasserdicht", "camping zubehör leicht"],
      cn: ["骑行防水防护配件", "户外露营轻量化小件"],
    },
    GARDEN: {
      uk: ["garden plant support clips", "patio waterproof cover"],
      de: ["garten pflanzenclips set", "balkon wetter schutzhülle"],
      cn: ["庭院园艺固定夹具", "户外防水防尘罩"],
    },
    TECH_DESIGN: {
      uk: ["desk cable organizer clip", "modular wall storage mount"],
      de: ["kabelhalter schreibtisch", "wandhalterung modular ohne bohren"],
      cn: ["桌面理线固定卡扣", "模块化免打孔支架"],
    },
    OTHER: {
      uk: ["home storage organizer", "multi purpose repair kit"],
      de: ["haushalt aufbewahrung box", "universal ersatzteil zubehör"],
      cn: ["家居实用收纳配件", "通用替换耗材套装"],
    },
  };

  const fb = fallbackByNiche[params.niche] || fallbackByNiche.OTHER;
  return {
    ukKeywords: dedupeKeywords([cleanUkHint, ...fb.uk], 3),
    deKeywords: dedupeKeywords([cleanDeHint, ...fb.de], 3),
    longtailKeywords: dedupeKeywords(
      [
        ...(params.amazonPreview || []).slice(0, 2),
        `${cleanUkHint || fb.uk[0]} heavy duty`,
      ],
      2
    ),
    sourcingKeywordsCn: dedupeKeywords(fb.cn, 3),
  };
}

// ---------------------------------------------------------------------------
// Channel 1: Google 34-Probe Multi-Category Pain Queries x Amazon UK/DE Supply Curve
// ---------------------------------------------------------------------------
const NON_PHYSICAL_PAIN_NOISE: RegExp =
  /\b(hiccup|cough|snor|diarrhea|runny nose|headache|anxiety|panic|acne|pimple|hair loss|weight|sleep|spam|ads on|password|instagram|facebook|tiktok|youtube|netflix|spotify|mortgage|credit score|tax|salary|visa|job|resume|dating|schluckauf|husten|schnarchen|abnehmen|werbung|passwort|kopfschmerzen|pickel|haarausfall)\b/i;

const PHYSICAL_PAIN_PROBES: Array<{
  site: "UK" | "DE";
  prefix: string;
  domain: string;
  niche: NicheFocusCategory;
}> = [
  // 英式老房防潮除霉 & 门窗密封保暖 (9)
  { site: "UK", prefix: "how to stop condensation ", domain: "英式老房防结露", niche: "HOME_SEALING" },
  { site: "UK", prefix: "how to prevent mould ", domain: "防潮除霉", niche: "HOME_SEALING" },
  { site: "UK", prefix: "how to stop damp ", domain: "老房防潮", niche: "HOME_SEALING" },
  { site: "UK", prefix: "how to stop draught ", domain: "门窗防风密封", niche: "HOME_SEALING" },
  { site: "UK", prefix: "how to insulate sash windows ", domain: "英式推拉窗保温", niche: "HOME_SEALING" },
  { site: "UK", prefix: "how to keep pipes from ", domain: "管道防冻保温", niche: "HOME_SEALING" },
  { site: "DE", prefix: "was hilft gegen zugluft ", domain: "德式门窗密封", niche: "HOME_SEALING" },
  { site: "DE", prefix: "was hilft gegen schimmel ", domain: "防潮除霉", niche: "HOME_SEALING" },
  { site: "DE", prefix: "fenster abdichten gegen ", domain: "窗户隔热防风", niche: "HOME_SEALING" },
  // 德式内开内倒窗（Dreh-Kipp）免打孔配件 (4)
  { site: "DE", prefix: "drehkipp fenster fliegengitter ", domain: "德式窗免打孔纱窗", niche: "HOME_SEALING" },
  { site: "DE", prefix: "kippfenster sicherung ", domain: "内倒窗防盗防猫卡扣", niche: "HOME_SEALING" },
  { site: "DE", prefix: "plissee ohne bohren ", domain: "德式窗夹装百叶帘", niche: "HOME_SEALING" },
  { site: "UK", prefix: "no drill window ", domain: "免打孔窗框配件", niche: "HOME_SEALING" },
  // 阳台光伏 / 储能收纳 (3)
  { site: "DE", prefix: "balkonkraftwerk halterung ", domain: "德国阳台光伏支架", niche: "HOME_SEALING" },
  { site: "DE", prefix: "balkonkraftwerk flachkabel ", domain: "光伏穿窗扁线", niche: "HOME_SEALING" },
  { site: "UK", prefix: "portable power station ", domain: "储能防水收纳", niche: "TECH_DESIGN" },
  // 庭院防风固定 & 园艺 (5)
  { site: "UK", prefix: "how to secure gazebo ", domain: "庭院防风固定", niche: "GARDEN" },
  { site: "UK", prefix: "how to stop slugs ", domain: "花园物理防虫", niche: "GARDEN" },
  { site: "UK", prefix: "how to protect garden ", domain: "庭院防护", niche: "GARDEN" },
  { site: "DE", prefix: "sturmsicherung garten ", domain: "德国庭院防风地锚", niche: "GARDEN" },
  { site: "DE", prefix: "balkon sichtschutz ohne ", domain: "阳台免打孔遮挡", niche: "GARDEN" },
  // E-Bike 防雨防盗 & 骑行出行 (4)
  { site: "UK", prefix: "ebike battery protection ", domain: "E-Bike 电池防护", niche: "CYCLING_OUTDOOR" },
  { site: "UK", prefix: "how to protect bike ", domain: "单车防盗防雨", niche: "CYCLING_OUTDOOR" },
  { site: "DE", prefix: "e-bike akku schutz ", domain: "德区电助力车防护", niche: "CYCLING_OUTDOOR" },
  { site: "DE", prefix: "fahrrad schutz gegen ", domain: "德国骑行防雨防盗", niche: "CYCLING_OUTDOOR" },
  // 宠物除毛出行与防护 (4)
  { site: "UK", prefix: "how to stop dog chewing ", domain: "宠物防啃咬保护", niche: "PETS" },
  { site: "UK", prefix: "best way to remove pet hair ", domain: "宠物除毛清洁", niche: "PETS" },
  { site: "UK", prefix: "dog car seat protection ", domain: "宠物车载防脏", niche: "PETS" },
  { site: "DE", prefix: "katzenhaare entfernen ", domain: "德区宠物除毛", niche: "PETS" },
  // 小户型厨房收纳 & 精细清洁 & 桌面/母婴 (5)
  { site: "UK", prefix: "how to organize small kitchen ", domain: "小户型厨房收纳", niche: "KITCHEN_CLEAN" },
  { site: "UK", prefix: "under sink storage ", domain: "水槽下抽拉收纳", niche: "KITCHEN_CLEAN" },
  { site: "UK", prefix: "how to remove limescale ", domain: "英国硬水除垢", niche: "KITCHEN_CLEAN" },
  { site: "DE", prefix: "küche platzsparend ", domain: "小户型德式厨房收纳", niche: "KITCHEN_CLEAN" },
  { site: "UK", prefix: "how to hide desk cables ", domain: "桌面免打孔理线", niche: "TECH_DESIGN" },
  { site: "UK", prefix: "how to babyproof ", domain: "母婴居家防撞", niche: "HOME_SEALING" },
];

async function fetchGoogleAutocomplete(
  site: "UK" | "DE",
  prefix: string
): Promise<string[]> {
  const gl = site === "DE" ? "de" : "uk";
  const hl = site === "DE" ? "de" : "en-GB";
  const url = `https://suggestqueries.google.com/complete/search?client=firefox&gl=${gl}&hl=${hl}&q=${encodeURIComponent(
    prefix
  )}`;
  const res = await fetchTextWithOptionalProxy(
    url,
    { Accept: "application/json, text/plain, */*" },
    6500
  );
  if (!res.ok || !res.text) return [];
  try {
    const parsed = JSON.parse(res.text) as [string, string[]];
    return Array.isArray(parsed[1])
      ? parsed[1].map((s) => String(s || "").trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

async function fetchAmazonAutocomplete(
  site: "UK" | "DE",
  query: string
): Promise<string[]> {
  const host =
    site === "DE" ? "completion.amazon.de" : "completion.amazon.co.uk";
  const mid = site === "DE" ? "A1PA6795UKMFR9" : "A1F83G8C2ARO7P";
  const url = `https://${host}/api/2017/suggestions?mid=${mid}&alias=aps&prefix=${encodeURIComponent(
    query
  )}`;
  const headers = {
    Accept: "application/json, text/plain, */*",
    "Accept-Language": site === "DE" ? "de-DE,de;q=0.9" : "en-GB,en;q=0.9",
  };
  let rawText = "";
  try {
    const direct = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(4000),
    });
    if (direct.ok) rawText = await direct.text();
  } catch {
    // Fallback to proxy
  }
  if (!rawText) {
    const res = await fetchTextWithOptionalProxy(url, headers, 5500);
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

function extractCoreNounPhrase(site: "UK" | "DE", painQuery: string): string {
  const cleaned = painQuery
    .replace(
      /^(how to stop|how to prevent|how to fix|how to keep|how to protect|how to organize|how to remove|how to hide|how to babyproof|how to insulate|how to secure|best way to remove|best way to stop|alternative to|was hilft gegen|schutz gegen|wie dichte ich|ersatz für|küche platzsparend|fenster abdichten gegen)\s+/i,
      ""
    )
    .replace(
      /\b(in winter|in uk|in germany|at night|naturally|ohne bohren|im winter|im haus|zu hause|from|on|without|when)\b/gi,
      ""
    )
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned.split(" ").filter((w) => w.length >= 2);
  if (words.length === 0) return painQuery;
  return words.slice(0, site === "DE" ? 3 : 3).join(" ");
}

/**
 * Calibrated Supply-Demand Curve (Eliminates false-blue-ocean amzCount=0 inflation):
 * - amzCount === 0: 18 pts -> "站内待验证"
 * - amzCount === 1: 30 pts -> "萌芽词 · 需验证"
 * - amzCount 2..7:  48 pts (PEAK) -> "需求已成形 · 低竞争切入"
 * - amzCount >= 8:  28 pts -> "成熟词 · 需细分切入"
 */
export function scorePainSupplyCurve(
  amzCount: number,
  googleRankIdx: number
): { score: number; supplyGapBadge: string } {
  const rankBonus = Math.max(12, (4 - Math.min(3, googleRankIdx)) * 10 + 12); // 12..42
  if (amzCount === 0) {
    return {
      score: Math.min(65, rankBonus + 18),
      supplyGapBadge: "Amazon 0 联想 · 站内待验证",
    };
  }
  if (amzCount === 1) {
    return {
      score: Math.min(76, rankBonus + 30),
      supplyGapBadge: "Amazon 1 条联想 · 站内萌芽期",
    };
  }
  if (amzCount >= 2 && amzCount <= 7) {
    return {
      score: Math.min(96, rankBonus + 48),
      supplyGapBadge: `Amazon ${amzCount} 条联想 · 需求已成形·低竞争切入`,
    };
  }
  return {
    score: Math.min(74, rankBonus + 28),
    supplyGapBadge: `Amazon ${amzCount} 条联想 · 成熟词·需细分切入`,
  };
}

async function fetchPainSupplyGapSignals(
  nowMs: number
): Promise<BlueOceanSignalItem[]> {
  const googleResults: Array<{
    probe: (typeof PHYSICAL_PAIN_PROBES)[number];
    suggestions: string[];
  }> = [];

  // Batched concurrency of 8 so 35 probes complete quickly without throttling
  for (let i = 0; i < PHYSICAL_PAIN_PROBES.length; i += 8) {
    const batch = PHYSICAL_PAIN_PROBES.slice(i, i + 8);
    const res = await Promise.all(
      batch.map(async (probe) => ({
        probe,
        suggestions: await fetchGoogleAutocomplete(probe.site, probe.prefix),
      }))
    );
    googleResults.push(...res);
  }

  const candidates: Array<{
    site: "UK" | "DE";
    domain: string;
    niche: NicheFocusCategory;
    query: string;
    coreNoun: string;
    rankIdx: number;
  }> = [];
  const seenQuery = new Set<string>();

  for (let rankIdx = 0; rankIdx < 3; rankIdx++) {
    for (const { probe, suggestions } of googleResults) {
      const q = suggestions[rankIdx];
      if (!q) continue;
      const lower = q.toLowerCase();
      if (seenQuery.has(lower) || NON_PHYSICAL_PAIN_NOISE.test(lower)) continue;
      if (lower.length < 8) continue;
      seenQuery.add(lower);
      const coreNoun = extractCoreNounPhrase(probe.site, q);
      if (coreNoun.length < 4) continue;
      candidates.push({
        site: probe.site,
        domain: probe.domain,
        niche: probe.niche,
        query: q,
        coreNoun,
        rankIdx,
      });
      if (candidates.length >= 26) break;
    }
    if (candidates.length >= 26) break;
  }

  const items: BlueOceanSignalItem[] = [];
  for (let i = 0; i < candidates.length; i += 6) {
    const chunk = candidates.slice(i, i + 6);
    const evaluated = await Promise.all(
      chunk.map(async (c) => {
        const amzSuggestions = await fetchAmazonAutocomplete(c.site, c.coreNoun);
        const amzCount = amzSuggestions.length;
        const curve = scorePainSupplyCurve(amzCount, c.rankIdx);
        const hotKeywords = buildSignalHotKeywords({
          title: c.query,
          summary: c.domain,
          site: c.site,
          ukHint: c.site === "UK" ? c.coreNoun : "",
          deHint: c.site === "DE" ? c.coreNoun : "",
          amazonPreview: amzSuggestions,
          niche: c.niche,
        });

        return {
          id: `pain-${c.site}-${c.query.toLowerCase().replace(/[^a-z0-9äöüß]+/g, "-")}`,
          channel: "PAIN_GAP" as const,
          channelLabel: "🔍 痛点真空",
          nicheCategory: c.niche,
          site: c.site,
          sourceName:
            c.site === "DE"
              ? "Google DE 痛点探针 × Amazon.de 供需校验"
              : "Google UK 痛点探针 × Amazon.co.uk 供需校验",
          title: c.query,
          zhTitle: "",
          summary: `[${c.domain}] 词根「${c.coreNoun}」在 Google 痛点排第 #${
            c.rankIdx + 1
          }，亚马逊${c.site === "DE" ? "德国" : "英国"}站联想命中 ${amzCount} 条。`,
          zhSummary: "",
          url: `https://www.google.${
            c.site === "DE" ? "de" : "co.uk"
          }/search?q=${encodeURIComponent(c.query)}`,
          publishedAtMs: nowMs,
          publishedAtLabel: formatDateTime(nowMs),
          blueOceanScore: curve.score,
          demandBadge: `Google 痛点 Top ${c.rankIdx + 1}`,
          supplyGapBadge: curve.supplyGapBadge,
          metricValue: curve.score,
          domainCategory: c.domain,
          tags: [c.domain, c.coreNoun],
          ukProbeTerm: hotKeywords.ukKeywords[0] || (c.site === "UK" ? c.coreNoun : ""),
          deProbeTerm: hotKeywords.deKeywords[0] || (c.site === "DE" ? c.coreNoun : ""),
          hotKeywords,
          amazonSuggestCount: amzCount,
          amazonSuggestPreview: amzSuggestions.slice(0, 3),
        } satisfies BlueOceanSignalItem;
      })
    );
    items.push(...evaluated);
  }

  return items.sort((a, b) => b.blueOceanScore - a.blueOceanScore);
}

// ---------------------------------------------------------------------------
// Channel 2: BUYER_FORUM_QA (UK/DE Native Buyer Help & Recommendation Threads)
// Sources: gutefrage.net RSS, MoneySavingExpert RSS, Arctic Shift Reddit Search API
// ---------------------------------------------------------------------------
const BUYER_RECOMMEND_INTENT =
  /\b(recommend|recommendation|looking for|alternative|suggestions?|best\s+\w+|advice|worth buying|what\s+(?:do you use|brand)|fix|stop|prevent|seal|mount|empfehlung|empfehlen|suche|alternativ|welches|welche\s+\w+|tipp|lösung|kaufen|schützen|abdichten)\b/i;

const FORUM_NON_PRODUCT_NOISE =
  /\b(solicitor|mortgage|landlord eviction|deposit dispute|council tax|estate agent|surveyor|leasehold|freehold|conveyancing|lawyer|mieterhöhung|kündigung|nebenkostenabrechnung|anwalt|gericht|kaution|jobcenter|bürgergeld)\b/i;

async function fetchGenericForumRss(cfg: {
  url: string;
  site: "UK" | "DE";
  sourceName: string;
  domain: string;
  niche: NicheFocusCategory;
}): Promise<BlueOceanSignalItem[]> {
  try {
    const res = await fetchTextWithOptionalProxy(
      cfg.url,
      {
        Accept: "application/rss+xml, application/xml, text/xml, */*",
        "Accept-Language": cfg.site === "DE" ? "de-DE,de;q=0.9" : "en-GB,en;q=0.9",
      },
      7500
    );
    if (!res.ok || !res.text || !res.text.includes("<item>")) return [];
    const blocks = res.text.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
    const out: BlueOceanSignalItem[] = [];
    for (const block of blocks.slice(0, 12)) {
      const title = extractTag(block, "title");
      const desc = extractTag(block, "description");
      const link = extractTag(block, "link");
      const pubStr = extractTag(block, "pubDate");
      if (!title || !link) continue;
      if (FORUM_NON_PRODUCT_NOISE.test(`${title} ${desc}`)) continue;
      const ts = pubStr ? Date.parse(pubStr) : Date.now();
      const publishedAtMs = Number.isFinite(ts) ? ts : Date.now();
      const niche =
        cfg.niche !== "OTHER" ? cfg.niche : classifyNicheCategory(`${title} ${desc}`);
      const hotKeywords = buildSignalHotKeywords({
        title,
        summary: desc.slice(0, 180),
        site: cfg.site,
        ukHint: cfg.site === "UK" ? title.slice(0, 40) : "",
        deHint: cfg.site === "DE" ? title.slice(0, 40) : "",
        niche,
      });
      out.push({
        id: `forum-${cfg.site}-${link}`,
        channel: "BUYER_FORUM_QA",
        channelLabel: "💬 问答求助",
        nicheCategory: niche,
        site: cfg.site,
        sourceName: cfg.sourceName,
        title,
        zhTitle: "",
        summary: `[${cfg.domain}] ${desc.slice(0, 150) || "英德本地买家真实生活求助与选购推荐贴"}`,
        zhSummary: "",
        url: link,
        publishedAtMs,
        publishedAtLabel: formatDateTime(publishedAtMs),
        blueOceanScore: 84,
        demandBadge: `${cfg.domain}真实求助`,
        supplyGapBadge: "本土论坛需求先于热搜",
        metricValue: publishedAtMs,
        domainCategory: cfg.domain,
        tags: [cfg.domain],
        ukProbeTerm: hotKeywords.ukKeywords[0] || "",
        deProbeTerm: hotKeywords.deKeywords[0] || "",
        hotKeywords,
      });
      if (out.length >= 4) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchArcticShiftSubreddit(cfg: {
  subreddit: string;
  site: "UK" | "DE" | "BOTH";
  domain: string;
  defaultNiche: NicheFocusCategory;
  mode: "forum" | "maker";
}): Promise<BlueOceanSignalItem[]> {
  try {
    const url = `https://arctic-shift.photon-reddit.com/api/posts/search?subreddit=${encodeURIComponent(
      cfg.subreddit
    )}&limit=35&sort=desc`;
    const res = await fetchTextWithOptionalProxy(
      url,
      { Accept: "application/json" },
      8500
    );
    if (!res.ok || !res.text) return [];
    const parsed = JSON.parse(res.text) as {
      data?: Array<{
        id?: string;
        title?: string;
        selftext?: string;
        permalink?: string;
        score?: number;
        num_comments?: number;
        created_utc?: number;
      }>;
    };
    const out: BlueOceanSignalItem[] = [];
    for (const post of parsed.data || []) {
      const title = String(post.title || "").trim();
      const body = String(post.selftext || "").trim();
      if (!title || title.length < 10) continue;
      const hay = `${title} ${body.slice(0, 260)}`;

      if (cfg.mode === "forum") {
        if (FORUM_NON_PRODUCT_NOISE.test(hay)) continue;
        if (!BUYER_RECOMMEND_INTENT.test(hay)) continue;
      } else {
        // Maker mode: filter out pure figurines/cosplay/toys, prioritize practical mounts/holders/organizers/repairs
        if (
          /\b(cosplay|figurine|miniature|warhammer|pokemon|d&d|statue|meme|helmet prop)\b/i.test(
            hay
          )
        ) {
          continue;
        }
      }

      const permalink = post.permalink
        ? `https://www.reddit.com${post.permalink}`
        : `https://www.reddit.com/r/${cfg.subreddit}`;
      const ts = Number(post.created_utc || Date.now() / 1000) * 1000;
      const engagement = Number(post.score || 1) + Number(post.num_comments || 0) * 2;
      const niche =
        classifyNicheCategory(hay) !== "OTHER"
          ? classifyNicheCategory(hay)
          : cfg.defaultNiche;
      const hotKeywords = buildSignalHotKeywords({
        title,
        summary: body.slice(0, 200),
        site: cfg.site,
        ukHint: cfg.site !== "DE" ? title.slice(0, 42) : "",
        deHint: cfg.site === "DE" ? title.slice(0, 42) : "",
        niche,
      });

      const score = Math.min(
        94,
        Math.max(
          72,
          Math.round((cfg.mode === "maker" ? 76 : 74) + Math.min(18, Math.log10(engagement + 5) * 8))
        )
      );

      out.push({
        id: `${cfg.mode === "maker" ? "maker" : "forum"}-r-${cfg.subreddit}-${post.id || ts}`,
        channel: cfg.mode === "maker" ? "MAKER_PROTOTYPE" : "BUYER_FORUM_QA",
        channelLabel: cfg.mode === "maker" ? "🧩 创客原型" : "💬 问答求助",
        nicheCategory: niche,
        site: cfg.site,
        sourceName:
          cfg.mode === "maker"
            ? `创客实用结构原型 (r/${cfg.subreddit} · Arctic Shift)`
            : `英德买家社区求助 (r/${cfg.subreddit} · Arctic Shift)`,
        title,
        zhTitle: "",
        summary:
          body.replace(/\s+/g, " ").slice(0, 150) ||
          `来自 r/${cfg.subreddit} 的真实${
            cfg.mode === "maker" ? "结构微创新原型" : "买家求推荐/找平替帖"
          }，适合反推高复购实用小件。`,
        zhSummary: "",
        url: permalink,
        publishedAtMs: ts,
        publishedAtLabel: formatDateTime(ts),
        blueOceanScore: score,
        demandBadge:
          cfg.mode === "maker"
            ? `实用创客原型 · r/${cfg.subreddit}`
            : `r/${cfg.subreddit} 买家求助`,
        supplyGapBadge:
          cfg.mode === "maker"
            ? "尚未大规模量产 · 结构微创新"
            : "真实求推荐 / 找替代品",
        metricValue: engagement,
        domainCategory: cfg.domain,
        tags: [`r/${cfg.subreddit}`, cfg.domain],
        ukProbeTerm: hotKeywords.ukKeywords[0] || "",
        deProbeTerm: hotKeywords.deKeywords[0] || "",
        hotKeywords,
      });
      if (out.length >= 4) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchBuyerForumQaSignals(): Promise<BlueOceanSignalItem[]> {
  const settled = await Promise.allSettled([
    // a) gutefrage.net German Q&A RSS (fault-tolerant)
    fetchGenericForumRss({
      url: "https://www.gutefrage.net/rss/fragen/haushalt",
      site: "DE",
      sourceName: "德国 gutefrage.net · 居家家务求助",
      domain: "德国家务痛点",
      niche: "KITCHEN_CLEAN",
    }),
    fetchGenericForumRss({
      url: "https://www.gutefrage.net/rss/fragen/heimwerken",
      site: "DE",
      sourceName: "德国 gutefrage.net · 家居DIY修缮",
      domain: "德国DIY修缮",
      niche: "HOME_SEALING",
    }),
    fetchGenericForumRss({
      url: "https://www.gutefrage.net/rss/fragen/haustiere",
      site: "DE",
      sourceName: "德国 gutefrage.net · 宠物养护求助",
      domain: "德国宠物痛点",
      niche: "PETS",
    }),
    fetchGenericForumRss({
      url: "https://www.gutefrage.net/rss/fragen/auto-motorrad",
      site: "DE",
      sourceName: "德国 gutefrage.net · 汽配摩托求助",
      domain: "德国汽配出行",
      niche: "CYCLING_OUTDOOR",
    }),
    // b) UK MoneySavingExpert Forum RSS (fault-tolerant)
    fetchGenericForumRss({
      url: "https://forums.moneysavingexpert.com/categories/in-my-home/feed.rss",
      site: "UK",
      sourceName: "英国 MoneySavingExpert · 居家省钱论坛",
      domain: "英国居家省钱",
      niche: "HOME_SEALING",
    }),
    fetchGenericForumRss({
      url: "https://forums.moneysavingexpert.com/categories/green-ethical/feed.rss",
      site: "UK",
      sourceName: "英国 MoneySavingExpert · 环保节能论坛",
      domain: "英国节能环保",
      niche: "HOME_SEALING",
    }),
    // c) Arctic Shift Keyless Reddit Search API (UK & DE homeowner / BIFL / cycling communities)
    fetchArcticShiftSubreddit({
      subreddit: "DIYUK",
      site: "UK",
      domain: "英国老房DIY",
      defaultNiche: "HOME_SEALING",
      mode: "forum",
    }),
    fetchArcticShiftSubreddit({
      subreddit: "HousingUK",
      site: "UK",
      domain: "英国租房居住",
      defaultNiche: "HOME_SEALING",
      mode: "forum",
    }),
    fetchArcticShiftSubreddit({
      subreddit: "BuyItForLife",
      site: "BOTH",
      domain: "耐用神品求推荐",
      defaultNiche: "KITCHEN_CLEAN",
      mode: "forum",
    }),
    fetchArcticShiftSubreddit({
      subreddit: "wohnen",
      site: "DE",
      domain: "德国租房居家",
      defaultNiche: "HOME_SEALING",
      mode: "forum",
    }),
    fetchArcticShiftSubreddit({
      subreddit: "Hausbau",
      site: "DE",
      domain: "德国房屋装修",
      defaultNiche: "HOME_SEALING",
      mode: "forum",
    }),
    fetchArcticShiftSubreddit({
      subreddit: "Fahrrad",
      site: "DE",
      domain: "德国骑行配件",
      defaultNiche: "CYCLING_OUTDOOR",
      mode: "forum",
    }),
  ]);

  const all: BlueOceanSignalItem[] = [];
  for (const r of settled) {
    if (r.status === "fulfilled") all.push(...r.value);
  }
  return all
    .sort((a, b) => b.blueOceanScore - a.blueOceanScore || b.publishedAtMs - a.publishedAtMs)
    .slice(0, 22);
}

// ---------------------------------------------------------------------------
// Channel 3: MAKER_PROTOTYPE (Printables / Thingiverse / functionalprint / Core77)
// ---------------------------------------------------------------------------
async function fetchMakerRss(url: string, sourceName: string): Promise<BlueOceanSignalItem[]> {
  try {
    const res = await fetchTextWithOptionalProxy(
      url,
      { Accept: "application/rss+xml, application/atom+xml, application/xml, */*" },
      8000
    );
    if (!res.ok || !res.text || (!res.text.includes("<item>") && !res.text.includes("<entry>"))) {
      return [];
    }
    const isAtom = res.text.includes("<entry>") && !res.text.includes("<item>");
    const blocks = isAtom
      ? res.text.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || []
      : res.text.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];

    const out: BlueOceanSignalItem[] = [];
    for (const block of blocks.slice(0, 12)) {
      const title = extractTag(block, "title");
      const desc =
        extractTag(block, "description") || extractTag(block, "summary");
      let link = extractTag(block, "link");
      if (!link) {
        const m = block.match(/<link[^>]+href="([^"]+)"/i);
        if (m) link = m[1];
      }
      if (!title || !link) continue;
      const pubStr = extractTag(block, "pubDate") || extractTag(block, "published");
      const ts = pubStr ? Date.parse(pubStr) : Date.now();
      const publishedAtMs = Number.isFinite(ts) ? ts : Date.now();
      const niche = classifyNicheCategory(`${title} ${desc}`);
      const resolvedNiche: NicheFocusCategory =
        niche === "OTHER" ? "TECH_DESIGN" : niche;
      const hotKeywords = buildSignalHotKeywords({
        title,
        summary: desc.slice(0, 180),
        site: "BOTH",
        ukHint: title.slice(0, 42),
        niche: resolvedNiche,
      });

      out.push({
        id: `maker-rss-${link}`,
        channel: "MAKER_PROTOTYPE",
        channelLabel: "🧩 创客原型",
        nicheCategory: resolvedNiche,
        site: "BOTH",
        sourceName,
        title,
        zhTitle: "",
        summary: `[结构原型] ${desc.slice(0, 145) || "海外创客实用工具挂架、理线或生活小配件结构灵感"}`,
        zhSummary: "",
        url: link,
        publishedAtMs,
        publishedAtLabel: formatDateTime(publishedAtMs),
        blueOceanScore: 81,
        demandBadge: "创客微创新原型",
        supplyGapBadge: "注塑/硅胶量产切入机会",
        metricValue: publishedAtMs,
        domainCategory: "结构微创新",
        tags: ["创客原型", "结构微创新"],
        ukProbeTerm: hotKeywords.ukKeywords[0] || "",
        deProbeTerm: hotKeywords.deKeywords[0] || "",
        hotKeywords,
      });
      if (out.length >= 5) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchMakerPrototypeSignals(): Promise<BlueOceanSignalItem[]> {
  const settled = await Promise.allSettled([
    fetchMakerRss("https://www.printables.com/rss", "Printables 实用 3D 模型榜"),
    fetchMakerRss("https://www.thingiverse.com/rss/featured", "Thingiverse 热门创客模型"),
    fetchArcticShiftSubreddit({
      subreddit: "functionalprint",
      site: "BOTH",
      domain: "实用 3D 创客原型",
      defaultNiche: "TECH_DESIGN",
      mode: "maker",
    }),
    fetchMakerRss(
      "https://feeds.feedburner.com/core77/blog",
      "Core77 全球工业设计与结构创意"
    ),
  ]);

  const all: BlueOceanSignalItem[] = [];
  for (const r of settled) {
    if (r.status === "fulfilled") all.push(...r.value);
  }
  return all.slice(0, 14);
}

// ---------------------------------------------------------------------------
// Channel 4: PRICE_DROP_SURGE (CamelCamelCamel UK/DE + DealDoktor + LatestDeals + HotUKDeals + mydealz)
// ---------------------------------------------------------------------------
const DEAL_DIGITAL_FOOD_NOISE: RegExp =
  /\b(ps5|playstation|xbox|nintendo|switch|steam|pc game|gift card|voucher|gutschein|sim only|broadband|mobile plan|handyvertrag|tarif|cashback|credit card|bank account|airline|flight|hotel|holiday|cinema|netflix|spotify|disney\+|prime video|apple watch|iphone|ipad|macbook|samsung galaxy|chocolate|beer|bier|wine|wein|whisky|coffee|kaffee|pizza|burger|crisps|lego|pokemon|funko|eau de parfum|eau de toilette|perfume|fragrance|aftershave|parfum|edp|edt|shearling boot|trainers|sneakers|neuwagen|bestellfahrzeug|tageszulassung|leasing|jahreswagen|mobile\.de|autoscout|payback|blu-ray|dvd|vinyl|paperback|kindle edition)\b/i;

const CONSUMER_GOODS_CATEGORY_HINT: RegExp =
  /\b(home|living|garden|diy|tools|auto|car|pet|family|kids|health|kitchen|sport|outdoor|electronics|bike|cycling)\b/i;

async function fetchPriceDropRss(cfg: {
  url: string;
  site: "UK" | "DE";
  sourceName: string;
  isCamel?: boolean;
  isPepper?: boolean;
  isDiscussionFeed?: boolean;
}): Promise<BlueOceanSignalItem[]> {
  try {
    const res = await fetchTextWithOptionalProxy(
      cfg.url,
      {
        Accept: "application/rss+xml, application/xml, text/xml, */*",
        "Accept-Language": cfg.site === "DE" ? "de-DE,de;q=0.9" : "en-GB,en;q=0.9",
      },
      9500
    );
    if (!res.ok || !res.text || !res.text.includes("<item>")) return [];

    const blocks = res.text.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
    const out: BlueOceanSignalItem[] = [];

    for (const block of blocks.slice(0, 22)) {
      const rawTitle = extractTag(block, "title");
      const desc = extractTag(block, "description");
      const link = extractTag(block, "link");
      const category = extractTag(block, "category");
      const pubStr = extractTag(block, "pubDate");
      const merchantM = block.match(
        /<pepper:merchant[^>]+name="([^"]*)"(?:\s+price="([^"]*)")?/i
      );
      const merchant = merchantM ? decodeXml(merchantM[1]) : "";
      const price = merchantM?.[2] ? decodeXml(merchantM[2]) : "";

      if (!rawTitle || !link) continue;
      if (cfg.isPepper && !cfg.isDiscussionFeed && /\bamazon\b/i.test(merchant)) {
        continue;
      }

      const hay = `${rawTitle} ${category} ${desc}`;
      if (DEAL_DIGITAL_FOOD_NOISE.test(hay)) continue;
      if (
        cfg.isPepper &&
        category &&
        !CONSUMER_GOODS_CATEGORY_HINT.test(category) &&
        !cfg.isDiscussionFeed
      ) {
        continue;
      }

      const tempM = rawTitle.match(/^(-?\d+)\s*°\s*-\s*(.+)$/);
      const heatDeg = tempM ? Number(tempM[1]) : cfg.isCamel ? 85 : 65;
      const cleanTitle = (tempM ? tempM[2] : rawTitle).trim();
      if (heatDeg < 0) continue;

      const ts = pubStr ? Date.parse(pubStr) : Date.now();
      const publishedAtMs = Number.isFinite(ts) ? ts : Date.now();
      const niche = classifyNicheCategory(`${cleanTitle} ${category}`);

      const hotKeywords = buildSignalHotKeywords({
        title: cleanTitle,
        summary: desc.slice(0, 150),
        site: cfg.site,
        ukHint: cfg.site === "UK" ? cleanTitle.slice(0, 44) : "",
        deHint: cfg.site === "DE" ? cleanTitle.slice(0, 44) : "",
        niche,
      });

      const score = Math.min(
        92,
        Math.max(54, Math.round(58 + Math.min(34, heatDeg / 7)))
      );

      out.push({
        id: `drop-${cfg.site}-${link}`,
        channel: "PRICE_DROP_SURGE",
        channelLabel: "📉 商超与比价异动",
        nicheCategory: niche,
        site: cfg.site,
        sourceName: cfg.sourceName,
        title: cleanTitle,
        zhTitle: "",
        summary: cfg.isCamel
          ? `亚马逊${cfg.site === "DE" ? "德国" : "英国"}站监控到大幅降价异动，常伴随头部清仓或类目价格战，可反向观察替代品利润空间。`
          : cfg.isDiscussionFeed
          ? desc.slice(0, 160) || "英国本地消费者经验交流与平替讨论贴"
          : `${merchant ? `非亚马逊渠道「${merchant}」` : cfg.sourceName}热议单品${
              price ? `（参考价 ${price}）` : ""
            }，验证本土需求后可查亚马逊同款竞争格局。`,
        zhSummary: "",
        url: link,
        publishedAtMs,
        publishedAtLabel: formatDateTime(publishedAtMs),
        blueOceanScore: score,
        demandBadge: cfg.isCamel
          ? `Camel 比价异动 (${cfg.site})`
          : cfg.isDiscussionFeed
          ? "本土消费求助"
          : `社区热度 ${heatDeg}°`,
        supplyGapBadge: cfg.isCamel
          ? "站内降价异动 · 监控切入"
          : merchant
          ? `${merchant} 先火 · 非 Amazon`
          : "商超/比价脉冲",
        metricValue: heatDeg,
        domainCategory: category || (cfg.isCamel ? "比价异动" : "本地商超"),
        tags: [merchant || (cfg.isCamel ? "CamelCamelCamel" : "商超"), category || "消费品"],
        ukProbeTerm: hotKeywords.ukKeywords[0] || "",
        deProbeTerm: hotKeywords.deKeywords[0] || "",
        hotKeywords,
        merchantName: merchant || undefined,
        priceLabel: price || undefined,
      });
      if (out.length >= 6) break;
    }
    return out;
  } catch {
    return [];
  }
}

async function fetchPriceDropAndSpilloverSignals(): Promise<BlueOceanSignalItem[]> {
  const settled = await Promise.allSettled([
    fetchPriceDropRss({
      url: "https://uk.camelcamelcamel.com/top_drops/feed",
      site: "UK",
      sourceName: "CamelCamelCamel UK 降价异动榜",
      isCamel: true,
    }),
    fetchPriceDropRss({
      url: "https://de.camelcamelcamel.com/top_drops/feed",
      site: "DE",
      sourceName: "CamelCamelCamel DE 降价异动榜",
      isCamel: true,
    }),
    fetchPriceDropRss({
      url: "https://www.latestdeals.co.uk/rss",
      site: "UK",
      sourceName: "LatestDeals 英国消费特惠",
    }),
    fetchPriceDropRss({
      url: "https://www.dealdoktor.de/feed/",
      site: "DE",
      sourceName: "DealDoktor 德国商超与单品脉冲",
    }),
    fetchPriceDropRss({
      url: "https://www.hotukdeals.com/rss/trending",
      site: "UK",
      sourceName: "HotUKDeals 英国非亚马逊热议",
      isPepper: true,
    }),
    fetchPriceDropRss({
      url: "https://www.hotukdeals.com/rss/discussions",
      site: "UK",
      sourceName: "HotUKDeals 英国消费求助讨论",
      isPepper: true,
      isDiscussionFeed: true,
    }),
    fetchPriceDropRss({
      url: "https://www.mydealz.de/rss/trending",
      site: "DE",
      sourceName: "mydealz.de 德国非亚马逊热议",
      isPepper: true,
    }),
  ]);

  const byId = new Map<string, BlueOceanSignalItem>();
  for (const r of settled) {
    if (r.status === "fulfilled") {
      for (const item of r.value) {
        if (!byId.has(item.id)) byId.set(item.id, item);
      }
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => b.blueOceanScore - a.blueOceanScore || b.metricValue - a.metricValue)
    .slice(0, 24);
}

// ---------------------------------------------------------------------------
// Channel 5: DIY_GARDEN (StackExchange Multi-Category Pain Questions + Vertical Media)
// ---------------------------------------------------------------------------
const STACK_ABSTRACT_NOISE: RegExp =
  /\b(nec|breaker panel|subpanel|240v|200 amp|junction box code|romex|gfci|afci|conduit fill|permit|mortgage|zoning|bird-identification|species-identification)\b/i;

const STACK_SITE_CONFIG: Array<{
  siteKey: string;
  sourceLabel: string;
  domainLabel: string;
  niche: NicheFocusCategory;
}> = [
  { siteKey: "diy", sourceLabel: "StackExchange 居家修缮问答", domainLabel: "居家修缮", niche: "HOME_SEALING" },
  { siteKey: "gardening", sourceLabel: "StackExchange 庭院园艺问答", domainLabel: "庭院园艺", niche: "GARDEN" },
  { siteKey: "pets", sourceLabel: "StackExchange 宠物护理问答", domainLabel: "宠物用品", niche: "PETS" },
  { siteKey: "bicycles", sourceLabel: "StackExchange 骑行/单车维修问答", domainLabel: "骑行与E-Bike", niche: "CYCLING_OUTDOOR" },
  { siteKey: "outdoors", sourceLabel: "StackExchange 户外露营问答", domainLabel: "户外露营", niche: "CYCLING_OUTDOOR" },
  { siteKey: "lifehacks", sourceLabel: "StackExchange 居家生活巧思", domainLabel: "清洁收纳巧思", niche: "KITCHEN_CLEAN" },
  { siteKey: "cooking", sourceLabel: "StackExchange 厨房工具/存储问答", domainLabel: "厨房收纳/工具", niche: "KITCHEN_CLEAN" },
];

async function fetchStackExchangeSite(cfg: {
  siteKey: string;
  sourceLabel: string;
  domainLabel: string;
  niche: NicheFocusCategory;
}): Promise<BlueOceanSignalItem[]> {
  try {
    const url = `https://api.stackexchange.com/2.3/questions?order=desc&sort=activity&site=${cfg.siteKey}&pagesize=10`;
    const res = await fetchTextWithOptionalProxy(
      url,
      { Accept: "application/json" },
      9000
    );
    if (!res.ok || !res.text) return [];

    const parsed = JSON.parse(res.text) as {
      items?: Array<{
        question_id?: number;
        title?: string;
        link?: string;
        tags?: string[];
        view_count?: number;
        creation_date?: number;
        last_activity_date?: number;
      }>;
    };

    const out: BlueOceanSignalItem[] = [];
    for (const q of parsed.items || []) {
      const title = decodeXml(String(q.title || ""));
      const link = String(q.link || "");
      const tags = Array.isArray(q.tags) ? q.tags : [];
      const viewCount = Number(q.view_count || 0);
      if (!title || !link || viewCount < 35) continue;
      if (STACK_ABSTRACT_NOISE.test(`${title} ${tags.join(" ")}`)) continue;

      const ts =
        Number(q.last_activity_date || q.creation_date || Date.now() / 1000) * 1000;
      const blueOceanScore = Math.min(
        92,
        Math.max(50, Math.round(52 + Math.min(40, Math.log10(viewCount + 10) * 12)))
      );
      const hotKeywords = buildSignalHotKeywords({
        title,
        summary: tags.join(" "),
        site: "BOTH",
        ukHint: tags.slice(0, 2).join(" "),
        niche: cfg.niche,
      });

      out.push({
        id: `stack-${cfg.siteKey}-${q.question_id || link}`,
        channel: "DIY_GARDEN",
        channelLabel: "🛠️ 垂直痛点",
        nicheCategory: cfg.niche,
        site: "BOTH",
        sourceName: cfg.sourceLabel,
        title,
        zhTitle: "",
        summary: `[${cfg.domainLabel}] 真实用户痛点帖，累计 ${viewCount.toLocaleString()} 次浏览（标签：${tags
          .slice(0, 3)
          .join(" / ")}）。`,
        zhSummary: "",
        url: link,
        publishedAtMs: ts,
        publishedAtLabel: formatDateTime(ts),
        blueOceanScore,
        demandBadge: `${viewCount.toLocaleString()} 次浏览`,
        supplyGapBadge: `${cfg.domainLabel}实操痛点`,
        metricValue: viewCount,
        domainCategory: cfg.domainLabel,
        tags: tags.slice(0, 4),
        ukProbeTerm: hotKeywords.ukKeywords[0] || "",
        deProbeTerm: hotKeywords.deKeywords[0] || "",
        hotKeywords,
      });
    }
    return out.sort((a, b) => b.metricValue - a.metricValue).slice(0, 3);
  } catch {
    return [];
  }
}

async function fetchDiyGardenPainSignals(): Promise<BlueOceanSignalItem[]> {
  const results = await Promise.allSettled(
    STACK_SITE_CONFIG.map((cfg) => fetchStackExchangeSite(cfg))
  );
  const all: BlueOceanSignalItem[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") all.push(...r.value);
  }
  return all.sort((a, b) => b.metricValue - a.metricValue).slice(0, 20);
}

// ---------------------------------------------------------------------------
// Channel 6: WEATHER_TRIGGER (Open-Meteo 14-Day UK/DE + DWD Warnings)
// ---------------------------------------------------------------------------
async function fetchWeatherTriggers(nowMs: number): Promise<{
  pulses: WeatherPulseSummary[];
  items: BlueOceanSignalItem[];
}> {
  const pulses: WeatherPulseSummary[] = [];
  const items: BlueOceanSignalItem[] = [];

  try {
    const omUrl =
      "https://api.open-meteo.com/v1/forecast?latitude=51.5072,53.4808,52.5200,48.1351&longitude=-0.1276,-2.2426,13.4050,11.5820&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max&forecast_days=14&timezone=auto";
    const omRes = await fetchTextWithOptionalProxy(
      omUrl,
      { Accept: "application/json" },
      9000
    );

    if (omRes.ok && omRes.text) {
      const parsed = JSON.parse(omRes.text) as Array<{
        daily?: {
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
          precipitation_sum?: number[];
          wind_speed_10m_max?: number[];
        };
      }>;
      const cities: Array<{ site: "UK" | "DE"; name: string }> = [
        { site: "UK", name: "伦敦/英国南部" },
        { site: "UK", name: "曼彻斯特/英国中北部" },
        { site: "DE", name: "柏林/德国东部" },
        { site: "DE", name: "慕尼黑/德国南部" },
      ];

      for (const siteCode of ["UK", "DE"] as const) {
        const siteEntries = parsed
          .map((p, idx) => ({ p, meta: cities[idx] }))
          .filter((x) => x.meta?.site === siteCode && x.p?.daily);

        let minTemp = 99;
        let maxTemp = -99;
        let maxRainDay = 0;
        let maxWind = 0;
        let coldDays = 0;

        for (const { p } of siteEntries) {
          (p.daily?.temperature_2m_min || []).forEach((v) => {
            if (typeof v === "number") {
              minTemp = Math.min(minTemp, v);
              if (v <= 1) coldDays++;
            }
          });
          (p.daily?.temperature_2m_max || []).forEach((v) => {
            if (typeof v === "number") maxTemp = Math.max(maxTemp, v);
          });
          (p.daily?.precipitation_sum || []).forEach((v) => {
            if (typeof v === "number") maxRainDay = Math.max(maxRainDay, v);
          });
          (p.daily?.wind_speed_10m_max || []).forEach((v) => {
            if (typeof v === "number") maxWind = Math.max(maxWind, v);
          });
        }

        const label = siteCode === "UK" ? "英国(伦敦/曼城)" : "德国(柏林/慕尼黑)";
        if (minTemp <= 1) {
          const pulse: WeatherPulseSummary = {
            id: `weather-frost-${siteCode}`,
            site: siteCode,
            cityLabel: label,
            severity: minTemp <= -2 ? "ALERT" : "WATCH",
            headline: `未来 14 天最低温 ${minTemp.toFixed(1)}°C（含 ${coldDays} 次霜冻日）`,
            triggerType: "FROST",
            windowDays: 14,
            metricBadge: `${minTemp.toFixed(1)}°C 霜冻`,
            probeTermUk: "outdoor tap frost cover",
            probeTermDe: "wasserhahn frostschutz haube",
          };
          pulses.push(pulse);
          const hotKeywords = buildSignalHotKeywords({
            title: "frost freeze pipe insulation draught",
            summary: pulse.headline,
            site: siteCode,
            ukHint: "outdoor tap frost cover",
            deHint: "wasserhahn frostschutz haube",
            niche: "HOME_SEALING",
          });
          items.push({
            id: pulse.id,
            channel: "WEATHER_TRIGGER",
            channelLabel: "🌦️ 14天气象触发",
            nicheCategory: "HOME_SEALING",
            site: siteCode,
            sourceName: "Open-Meteo 未来 14 天气象突变雷达",
            title: `${label}未来 14 天低温霜冻预警（低至 ${minTemp.toFixed(1)}°C）`,
            zhTitle: `${label}未来 14 天低温霜冻预警（低至 ${minTemp.toFixed(1)}°C）`,
            summary: `比谷歌热搜曲线提前 5–10 天触发：低温霜冻直接拉动水龙头防冻罩、管道保温套、门底密封条与除冰防滑配件需求。`,
            zhSummary: "",
            url: "https://open-meteo.com/",
            publishedAtMs: nowMs,
            publishedAtLabel: formatDateTime(nowMs),
            blueOceanScore: minTemp <= -2 ? 90 : 82,
            demandBadge: `14天低至 ${minTemp.toFixed(1)}°C`,
            supplyGapBadge: "气候前置 5-10 天",
            metricValue: 90,
            domainCategory: "防冻保暖刚需",
            tags: ["霜冻预警", "防冻罩", "门窗密封"],
            ukProbeTerm: hotKeywords.ukKeywords[0] || "outdoor tap frost cover",
            deProbeTerm: hotKeywords.deKeywords[0] || "wasserhahn frostschutz haube",
            hotKeywords,
          });
        } else if (maxWind >= 45) {
          const pulse: WeatherPulseSummary = {
            id: `weather-wind-${siteCode}`,
            site: siteCode,
            cityLabel: label,
            severity: maxWind >= 60 ? "ALERT" : "WATCH",
            headline: `未来 14 天阵风可达 ${Math.round(maxWind)} km/h`,
            triggerType: "WIND",
            windowDays: 14,
            metricBadge: `${Math.round(maxWind)} km/h 大风`,
            probeTermUk: "heavy duty ground anchor storm strap",
            probeTermDe: "bodenanker sturmsicherung garten",
          };
          pulses.push(pulse);
          const hotKeywords = buildSignalHotKeywords({
            title: "wind storm ground anchor gazebo",
            summary: pulse.headline,
            site: siteCode,
            ukHint: pulse.probeTermUk,
            deHint: pulse.probeTermDe,
            niche: "GARDEN",
          });
          items.push({
            id: pulse.id,
            channel: "WEATHER_TRIGGER",
            channelLabel: "🌦️ 14天气象触发",
            nicheCategory: "GARDEN",
            site: siteCode,
            sourceName: "Open-Meteo 未来 14 天气象突变雷达",
            title: `${label}未来 14 天强风预警（峰值 ${Math.round(maxWind)} km/h）`,
            zhTitle: `${label}未来 14 天强风预警（峰值 ${Math.round(maxWind)} km/h）`,
            summary: `强风来临前拉动庭院防风地锚、垃圾桶防风锁扣、阳台遮阳固定夹与门窗防撞缓冲件需求。`,
            zhSummary: "",
            url: "https://open-meteo.com/",
            publishedAtMs: nowMs,
            publishedAtLabel: formatDateTime(nowMs),
            blueOceanScore: 84,
            demandBadge: `风速 ${Math.round(maxWind)} km/h`,
            supplyGapBadge: "气候前置 5-10 天",
            metricValue: 84,
            domainCategory: "防风固定刚需",
            tags: ["强风预警", "防风地锚", "阳台固定"],
            ukProbeTerm: hotKeywords.ukKeywords[0] || pulse.probeTermUk,
            deProbeTerm: hotKeywords.deKeywords[0] || pulse.probeTermDe,
            hotKeywords,
          });
        } else if (maxRainDay >= 12) {
          const pulse: WeatherPulseSummary = {
            id: `weather-rain-${siteCode}`,
            site: siteCode,
            cityLabel: label,
            severity: maxRainDay >= 25 ? "ALERT" : "WATCH",
            headline: `未来 14 天单日强降水最高 ${maxRainDay.toFixed(1)} mm`,
            triggerType: "RAIN",
            windowDays: 14,
            metricBadge: `${maxRainDay.toFixed(0)} mm 强降雨`,
            probeTermUk: "outdoor waterproof electrical box",
            probeTermDe: "wasserdichte kabelbox aussen",
          };
          pulses.push(pulse);
          const hotKeywords = buildSignalHotKeywords({
            title: "rain flood gutter waterproof cable box",
            summary: pulse.headline,
            site: siteCode,
            ukHint: pulse.probeTermUk,
            deHint: pulse.probeTermDe,
            niche: "HOME_SEALING",
          });
          items.push({
            id: pulse.id,
            channel: "WEATHER_TRIGGER",
            channelLabel: "🌦️ 14天气象触发",
            nicheCategory: "HOME_SEALING",
            site: siteCode,
            sourceName: "Open-Meteo 未来 14 天气象突变雷达",
            title: `${label}未来 14 天强降水提醒（单日最高 ${maxRainDay.toFixed(1)} mm）`,
            zhTitle: `${label}未来 14 天强降水提醒（单日最高 ${maxRainDay.toFixed(1)} mm）`,
            summary: `持续强降雨前拉动门缝防水挡条、户外防水接线盒、排水沟防堵网及室内除湿耗材需求。`,
            zhSummary: "",
            url: "https://open-meteo.com/",
            publishedAtMs: nowMs,
            publishedAtLabel: formatDateTime(nowMs),
            blueOceanScore: 80,
            demandBadge: `降水 ${maxRainDay.toFixed(1)} mm`,
            supplyGapBadge: "气候前置 5-10 天",
            metricValue: 80,
            domainCategory: "防水防潮刚需",
            tags: ["强降雨", "防水盒", "排水防堵"],
            ukProbeTerm: hotKeywords.ukKeywords[0] || pulse.probeTermUk,
            deProbeTerm: hotKeywords.deKeywords[0] || pulse.probeTermDe,
            hotKeywords,
          });
        } else if (maxTemp >= 26) {
          const pulse: WeatherPulseSummary = {
            id: `weather-heat-${siteCode}`,
            site: siteCode,
            cityLabel: label,
            severity: "WATCH",
            headline: `未来 14 天最高温升至 ${maxTemp.toFixed(1)}°C`,
            triggerType: "HEAT",
            windowDays: 14,
            metricBadge: `${maxTemp.toFixed(1)}°C 升温`,
            probeTermUk: "window heat reflective film",
            probeTermDe: "sonnenschutzfolie fenster",
          };
          pulses.push(pulse);
          const hotKeywords = buildSignalHotKeywords({
            title: "heatwave sun window reflective film cooling",
            summary: pulse.headline,
            site: siteCode,
            ukHint: pulse.probeTermUk,
            deHint: pulse.probeTermDe,
            niche: "HOME_SEALING",
          });
          items.push({
            id: pulse.id,
            channel: "WEATHER_TRIGGER",
            channelLabel: "🌦️ 14天气象触发",
            nicheCategory: "HOME_SEALING",
            site: siteCode,
            sourceName: "Open-Meteo 未来 14 天气象突变雷达",
            title: `${label}未来 14 天升温预警（最高 ${maxTemp.toFixed(1)}°C）`,
            zhTitle: `${label}未来 14 天升温预警（最高 ${maxTemp.toFixed(1)}°C）`,
            summary: `欧洲家庭空调普及率低，提前升温强刺激窗户反光隔热膜、无叶风扇、宠物冰垫及遮阳帆需求。`,
            zhSummary: "",
            url: "https://open-meteo.com/",
            publishedAtMs: nowMs,
            publishedAtLabel: formatDateTime(nowMs),
            blueOceanScore: 83,
            demandBadge: `升温 ${maxTemp.toFixed(1)}°C`,
            supplyGapBadge: "气候前置 5-10 天",
            metricValue: 83,
            domainCategory: "隔热防晒刚需",
            tags: ["高温升温", "隔热膜", "宠物降温"],
            ukProbeTerm: hotKeywords.ukKeywords[0] || pulse.probeTermUk,
            deProbeTerm: hotKeywords.deKeywords[0] || pulse.probeTermDe,
            hotKeywords,
          });
        } else {
          pulses.push({
            id: `weather-mild-${siteCode}`,
            site: siteCode,
            cityLabel: label,
            severity: "NORMAL",
            headline: `未来 14 天温和波动（${minTemp.toFixed(0)}°C ~ ${maxTemp.toFixed(0)}°C）`,
            triggerType: "MILD",
            windowDays: 14,
            metricBadge: `${minTemp.toFixed(0)}~${maxTemp.toFixed(0)}°C`,
            probeTermUk: "home garden organizer",
            probeTermDe: "haus garten aufbewahrung",
          });
        }
      }
    }
  } catch {
    // Fault-tolerant degradation
  }

  try {
    const dwdRes = await fetchTextWithOptionalProxy(
      "https://www.dwd.de/DWD/warnungen/warnapp/json/warnings.json",
      { Accept: "application/json, text/javascript, */*" },
      9000
    );
    if (dwdRes.ok && dwdRes.text) {
      const stripped = dwdRes.text
        .replace(/^warnWetter\.loadWarnings\(/, "")
        .replace(/\);\s*$/, "");
      const parsed = JSON.parse(stripped) as {
        warnings?: Record<
          string,
          Array<{
            state?: string;
            regionName?: string;
            headline?: string;
            description?: string;
            event?: string;
            level?: number;
          }>
        >;
      };
      const seenEvent = new Set<string>();
      for (const list of Object.values(parsed.warnings || {})) {
        for (const w of list || []) {
          const headline = String(w.headline || w.event || "").trim();
          const state = String(w.state || w.regionName || "Deutschland").trim();
          if (!headline || seenEvent.has(headline.toLowerCase())) continue;
          seenEvent.add(headline.toLowerCase());
          if (seenEvent.size > 3) break;
          const hotKeywords = buildSignalHotKeywords({
            title: `${headline} frost draught`,
            summary: String(w.description || ""),
            site: "DE",
            deHint: "frostschutz zugluft schutz",
            niche: "HOME_SEALING",
          });
          items.push({
            id: `dwd-${headline.toLowerCase().replace(/[^a-z0-9äöüß]+/g, "-")}`,
            channel: "WEATHER_TRIGGER",
            channelLabel: "🌦️ 14天气象触发",
            nicheCategory: "HOME_SEALING",
            site: "DE",
            sourceName: `德国气象局 DWD 官方预警 (${state})`,
            title: headline,
            zhTitle: "",
            summary: String(w.description || "德国气象局官方发布区域气象警戒").slice(
              0,
              180
            ),
            zhSummary: "",
            url: "https://www.dwd.de/DE/wetter/warnungen/warnungen_node.html",
            publishedAtMs: nowMs,
            publishedAtLabel: formatDateTime(nowMs),
            blueOceanScore: 85,
            demandBadge: `DWD 级别 ${w.level || 2}`,
            supplyGapBadge: "德国官方气象预警",
            metricValue: 85,
            domainCategory: "德国气象预警",
            tags: ["DWD官方", state],
            ukProbeTerm: hotKeywords.ukKeywords[0] || "",
            deProbeTerm: hotKeywords.deKeywords[0] || "frostschutz zugluft",
            hotKeywords,
          });
        }
        if (seenEvent.size > 3) break;
      }
    }
  } catch {
    // Fault-tolerant degradation
  }

  return { pulses, items };
}

async function readBlueOceanStore(): Promise<PersistedBlueOceanStore | null> {
  try {
    const row = await prisma.appSetting.findUnique({
      where: { key: BLUE_OCEAN_STORE_KEY },
    });
    if (!row?.value) return null;
    const parsed = JSON.parse(row.value) as PersistedBlueOceanStore;
    if (typeof parsed.lastFetchedAtMs === "number" && Array.isArray(parsed.items)) {
      return parsed;
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

async function writeBlueOceanStore(store: PersistedBlueOceanStore): Promise<void> {
  try {
    await prisma.appSetting.upsert({
      where: { key: BLUE_OCEAN_STORE_KEY },
      update: { value: JSON.stringify(store) },
      create: {
        key: BLUE_OCEAN_STORE_KEY,
        value: JSON.stringify(store),
      },
    });
  } catch {
    // Ignore write error
  }
}

// ---------------------------------------------------------------------------
// Channel 6: YOUTUBE_REVIEWS (UK/DE Home / DIY / Organization / Garden / Tech Atom RSS)
// ---------------------------------------------------------------------------
const YOUTUBE_REVIEW_CHANNELS: Array<{
  channelId: string;
  name: string;
  site: "UK" | "DE";
  domain: string;
  niche: NicheFocusCategory;
}> = [
  {
    channelId: "UC7x7wk8yeN2ZEJCo6BgP2ag",
    name: "Charlie DIYte (UK)",
    site: "UK",
    domain: "英国居家DIY测评",
    niche: "HOME_SEALING",
  },
  {
    channelId: "UCB1J6siDdmhwah7q0O2WJBg",
    name: "Charles Dowding (UK)",
    site: "UK",
    domain: "英国庭院园艺实测",
    niche: "GARDEN",
  },
  {
    channelId: "UCYLnawaM-36HncBBUeWrlGA",
    name: "Paul Hibbert (UK)",
    site: "UK",
    domain: "英国智能家居测评",
    niche: "TECH_DESIGN",
  },
  {
    channelId: "UCMiJRAwDNSNzuYeN2uWa0pA",
    name: "Mrwhosetheboss (UK)",
    site: "UK",
    domain: "英国数码配件测评",
    niche: "TECH_DESIGN",
  },
  {
    channelId: "UCtm_QO2213AYCsBb8ibXCJA",
    name: "Clean My Space",
    site: "UK",
    domain: "居家清洁收纳测评",
    niche: "KITCHEN_CLEAN",
  },
  {
    channelId: "UClWRgl85-pp0ks6u5vFP9HQ",
    name: "Bauforum24 (DE)",
    site: "DE",
    domain: "德国工具与家装实测",
    niche: "HOME_SEALING",
  },
  {
    channelId: "UCM1jNA8DM90LE4ywxBe8RmA",
    name: "Spiel und Zeug (DE)",
    site: "DE",
    domain: "德国智能家居与桌搭测评",
    niche: "TECH_DESIGN",
  },
  {
    channelId: "UCk7qGqZIZ-R9r2pC0YvA33w",
    name: "China-Gadgets.de (DE)",
    site: "DE",
    domain: "德国实用小物件测评",
    niche: "TECH_DESIGN",
  },
  {
    channelId: "UCJv622u52uYv67n1m3lO2qg",
    name: "Gartengemüsekiosk (DE)",
    site: "DE",
    domain: "德国庭院园艺实测",
    niche: "GARDEN",
  },
];

function extractYoutubeProductHint(title: string): string {
  const cleaned = title
    .replace(/\[[^\]]*\]|\([^)]*\)|#[a-z0-9äöüß_]+/gi, " ")
    .replace(/[|!?🔥⚡✅❌🏆👉👇💡★☆]/g, " ")
    .replace(
      /\b(review|tested|testing|unboxing|vs\.?|top\s*\d+|best\s*\d*|202\d|im\s+test|getestet|erfahrung|vergleich|wirklich\s+gut|worth\s+it|you\s+need|must\s+have)\b/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
  const words = cleaned.split(" ").filter((w) => w.length >= 2);
  return words.slice(0, 4).join(" ").slice(0, 42);
}

async function fetchSingleYoutubeChannelRss(
  cfg: (typeof YOUTUBE_REVIEW_CHANNELS)[number]
): Promise<BlueOceanSignalItem[]> {
  try {
    const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(
      cfg.channelId
    )}`;
    const res = await fetchTextWithOptionalProxy(
      url,
      {
        Accept: "application/atom+xml, application/xml, text/xml, */*",
        "Accept-Language": cfg.site === "DE" ? "de-DE,de;q=0.9" : "en-GB,en;q=0.9",
      },
      8000
    );
    if (!res.ok || !res.text || !res.text.includes("<entry>")) return [];

    const blocks = res.text.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
    const out: BlueOceanSignalItem[] = [];

    for (const block of blocks.slice(0, 4)) {
      const title = extractTag(block, "title");
      const linkMatch = block.match(/<link[^>]+href=["']([^"']+)["']/i);
      const link = linkMatch ? linkMatch[1].trim() : "";
      const videoId = extractTag(block, "yt:videoId");
      const pubStr = extractTag(block, "published") || extractTag(block, "updated");
      const rawDesc =
        extractTag(block, "media:description") || extractTag(block, "summary");
      const thumbMatch = block.match(/<media:thumbnail[^>]+url=["']([^"']+)["']/i);
      const viewsMatch = block.match(/<media:statistics[^>]+views=["'](\d+)["']/i);
      const authorName = extractTag(block, "name") || cfg.name;

      if (!title || (!link && !videoId)) continue;
      const finalUrl = link || `https://www.youtube.com/watch?v=${videoId}`;
      const ts = pubStr ? Date.parse(pubStr) : Date.now();
      const publishedAtMs = Number.isFinite(ts) ? ts : Date.now();
      const views = viewsMatch ? Number.parseInt(viewsMatch[1], 10) : 0;

      const cleanDesc = rawDesc
        .replace(/https?:\/\/\S+/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 180);

      const detectedNiche = classifyNicheCategory(`${title} ${cleanDesc}`);
      const niche = detectedNiche !== "OTHER" ? detectedNiche : cfg.niche;
      const productHint = extractYoutubeProductHint(title);

      const hotKeywords = buildSignalHotKeywords({
        title,
        summary: cleanDesc,
        site: cfg.site,
        ukHint: cfg.site === "UK" ? productHint : "",
        deHint: cfg.site === "DE" ? productHint : "",
        niche,
      });

      const ageDays = Math.max(0, (Date.now() - publishedAtMs) / (24 * 3600 * 1000));
      const recencyBonus = ageDays <= 7 ? 8 : ageDays <= 21 ? 4 : 0;
      const viewsBonus =
        views > 0 ? Math.min(12, Math.round(Math.log10(views + 10) * 2.2)) : 4;
      const score = Math.min(93, Math.max(74, 72 + recencyBonus + viewsBonus));

      const viewsBadge =
        views >= 10000
          ? `${(views / 1000).toFixed(1)}K 播放`
          : views > 0
          ? `${views.toLocaleString()} 播放`
          : `${cfg.domain}`;

      out.push({
        id: `yt-${cfg.site}-${videoId || finalUrl}`,
        channel: "YOUTUBE_REVIEWS",
        channelLabel: "🎬 YouTube 测评",
        nicheCategory: niche,
        site: cfg.site,
        sourceName: `YouTube · ${authorName}`,
        title,
        zhTitle: "",
        summary:
          cleanDesc ||
          `[${cfg.domain}] 英德垂类测评频道最新实测视频，适合观察痛点吐槽与高转化配件卖点。`,
        zhSummary: "",
        url: finalUrl,
        publishedAtMs,
        publishedAtLabel: formatDateTime(publishedAtMs),
        blueOceanScore: score,
        demandBadge: `🎬 ${viewsBadge}`,
        supplyGapBadge: "英德垂类测评带货前兆",
        metricValue: views || publishedAtMs,
        domainCategory: cfg.domain,
        tags: [cfg.domain, authorName],
        ukProbeTerm: hotKeywords.ukKeywords[0] || "",
        deProbeTerm: hotKeywords.deKeywords[0] || "",
        hotKeywords,
        thumbnailUrl: thumbMatch ? thumbMatch[1].trim() : undefined,
        authorName,
      });

      if (out.length >= 2) break;
    }

    return out;
  } catch {
    return [];
  }
}

export async function fetchYoutubeReviewSignals(): Promise<BlueOceanSignalItem[]> {
  const settled = await Promise.allSettled(
    YOUTUBE_REVIEW_CHANNELS.map((ch) => fetchSingleYoutubeChannelRss(ch))
  );
  const all: BlueOceanSignalItem[] = [];
  const seen = new Set<string>();

  for (const r of settled) {
    if (r.status !== "fulfilled") continue;
    for (const item of r.value) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      all.push(item);
    }
  }

  return all
    .sort((a, b) => b.publishedAtMs - a.publishedAtMs)
    .slice(0, 18);
}

async function performLiveBlueOceanFetch(
  nowMs = Date.now()
): Promise<PersistedBlueOceanStore> {
  const [
    painGap,
    buyerForum,
    priceDrops,
    makerProto,
    diyGarden,
    youtubeReviews,
    weatherRes,
  ] = await Promise.all([
    fetchPainSupplyGapSignals(nowMs),
    fetchBuyerForumQaSignals(),
    fetchPriceDropAndSpilloverSignals(),
    fetchMakerPrototypeSignals(),
    fetchDiyGardenPainSignals(),
    fetchYoutubeReviewSignals(),
    fetchWeatherTriggers(nowMs),
  ]);

  const combined = [
    ...painGap,
    ...buyerForum,
    ...priceDrops,
    ...makerProto,
    ...diyGarden,
    ...youtubeReviews,
    ...weatherRes.items,
  ];

  const toTranslate: Array<{ text: string; lang: "en" | "de" }> = [];
  for (const item of combined) {
    if (!item.zhTitle && item.title) {
      toTranslate.push({
        text: item.title,
        lang: item.site === "DE" ? "de" : "en",
      });
    }
  }
  if (toTranslate.length > 0) {
    try {
      const tr = await translateBatchServer(toTranslate, { maxItems: 160 });
      for (const item of combined) {
        if (!item.zhTitle && item.title) {
          item.zhTitle = tr.translations[item.title] || item.title;
        }
      }
    } catch {
      // Non-fatal
    }
  }

  const nextStore: PersistedBlueOceanStore = {
    lastFetchedAtMs: nowMs,
    lastFetchedAt: formatDateTime(nowMs),
    weatherPulses: weatherRes.pulses,
    items: combined,
  };

  if (combined.length > 0) {
    await writeBlueOceanStore(nextStore);
  }
  return nextStore;
}

export async function getBlueOceanSignalsFeed(opts?: {
  forceRefresh?: boolean;
  nowMs?: number;
}): Promise<BlueOceanSignalsResponse> {
  const nowMs = opts?.nowMs ?? Date.now();
  const forceRefresh = Boolean(opts?.forceRefresh);

  let store = await readBlueOceanStore();
  const isFirstEmpty = !store || store.items.length === 0;
  const isDue12h =
    !store || nowMs - store.lastFetchedAtMs >= BLUE_OCEAN_AUTO_FETCH_INTERVAL_MS;

  let autoRefreshedNow = false;
  let freshness: "live" | "cache" | "empty" = "cache";

  if (forceRefresh || isFirstEmpty || isDue12h) {
    if (!globalForBlueOcean.__erpBlueOceanInFlight) {
      globalForBlueOcean.__erpBlueOceanInFlight = performLiveBlueOceanFetch(
        nowMs
      ).finally(() => {
        globalForBlueOcean.__erpBlueOceanInFlight = undefined;
      });
    }
    store = await globalForBlueOcean.__erpBlueOceanInFlight;
    if (store.items.length > 0 && store.lastFetchedAtMs === nowMs) {
      freshness = "live";
      autoRefreshedNow = true;
    } else if (store.items.length === 0) {
      freshness = "empty";
    }
  }

  const items = store?.items ?? [];
  if (items.length === 0) freshness = "empty";

  const lastFetchedAtMs = store?.lastFetchedAtMs || nowMs;
  const nextAutoFetchAtMs = lastFetchedAtMs + BLUE_OCEAN_AUTO_FETCH_INTERVAL_MS;

  return {
    lastFetchedAtMs,
    lastFetchedAt: store?.lastFetchedAt || formatDateTime(lastFetchedAtMs),
    nextAutoFetchAtMs,
    nextAutoFetchAt: formatDateTime(nextAutoFetchAtMs),
    msUntilNextAutoFetch: Math.max(0, nextAutoFetchAtMs - nowMs),
    dataFreshness: freshness,
    autoRefreshedNow,
    counts: {
      total: items.length,
      painGapCount: items.filter((i) => i.channel === "PAIN_GAP").length,
      buyerForumCount: items.filter((i) => i.channel === "BUYER_FORUM_QA").length,
      priceDropCount: items.filter((i) => i.channel === "PRICE_DROP_SURGE").length,
      makerProtoCount: items.filter((i) => i.channel === "MAKER_PROTOTYPE").length,
      diyGardenCount: items.filter((i) => i.channel === "DIY_GARDEN").length,
      youtubeCount: items.filter((i) => i.channel === "YOUTUBE_REVIEWS").length,
      weatherCount: items.filter((i) => i.channel === "WEATHER_TRIGGER").length,
      ukCount: items.filter((i) => i.site === "UK" || i.site === "BOTH").length,
      deCount: items.filter((i) => i.site === "DE" || i.site === "BOTH").length,
    },
    weatherPulses: store?.weatherPulses ?? [],
    items,
  };
}
