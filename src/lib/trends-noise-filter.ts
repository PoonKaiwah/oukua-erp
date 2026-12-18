/**
 * Google 72h 热搜确定性降噪过滤器（L1 规则与新闻语境硬过滤 + L2 亚马逊商业意图校验）
 * 严格零付费 API 依赖，彻底剔除人名、明星/球星、体育赛事、泛国家/城市名及纯娱乐/新闻噪点。
 */

export type TrendEntityType =
  | "PERSON"
  | "GEO_POLITICS"
  | "SPORTS_MEDIA"
  | "PHYSICAL_PRODUCT"
  | "EVENT_NEED";

export type TrendFilterLayer =
  | "CUSTOM_BLOCKLIST"
  | "L1_RULE"
  | "L1_CONTEXT"
  | "L2_AMAZON"
  | "L3_AI";

export interface FilteredOutEntry {
  term: string;
  site?: "UK" | "DE";
  reason: string;
  layer: TrendFilterLayer;
  entityType?: TrendEntityType;
}

export interface TrendFilterCandidate {
  term: string;
  site?: "UK" | "DE";
  newsTitles?: string[];
  newsSnippets?: string[];
}

export interface FilterGoogleTrendsResult<T extends TrendFilterCandidate> {
  kept: T[];
  filteredOut: FilteredOutEntry[];
}

export interface AmazonCommercialCheckResult {
  isCommercial: boolean;
  totalSuggestions: number;
  nonCommercialCount: number;
  nonCommercialRatioPct: number;
  reason: string;
}

// ---------------------------------------------------------------------------
// L1-a: Broad Geographic / Politics / Public Broadcaster / Lottery Terms
// ---------------------------------------------------------------------------
const BROAD_GEO_POLITICS_ROOTS = new Set([
  "uk",
  "u.k",
  "u.k.",
  "gb",
  "united kingdom",
  "great britain",
  "britain",
  "england",
  "scotland",
  "wales",
  "northern ireland",
  "london",
  "manchester",
  "birmingham",
  "liverpool",
  "leeds",
  "glasgow",
  "edinburgh",
  "bristol",
  "sheffield",
  "newcastle",
  "germany",
  "deutschland",
  "berlin",
  "münchen",
  "muenchen",
  "munich",
  "bayern",
  "bavaria",
  "hamburg",
  "frankfurt",
  "köln",
  "koeln",
  "cologne",
  "stuttgart",
  "düsseldorf",
  "duesseldorf",
  "leipzig",
  "dortmund",
  "bremen",
  "hannover",
  "nürnberg",
  "nuernberg",
  "nrw",
  "sachsen",
  "hessen",
  "usa",
  "us",
  "u.s",
  "u.s.",
  "united states",
  "america",
  "amerika",
  "europe",
  "europa",
  "eu",
  "china",
  "france",
  "frankreich",
  "spain",
  "spanien",
  "italy",
  "italien",
  "russia",
  "russland",
  "ukraine",
  "israel",
  "iran",
  "india",
  "indien",
  "japan",
  "turkey",
  "türkei",
  "austria",
  "österreich",
  "switzerland",
  "schweiz",
  "poland",
  "polen",
  "netherlands",
  "niederlande",
  "bundestag",
  "bundesrat",
  "bundesregierung",
  "parliament",
  "westminster",
  "downing street",
  "whitehall",
  "polizei",
  "police",
  "wetter",
  "weather",
  "lotto",
  "lottozahlen",
  "euromillions",
  "eurojackpot",
  "bbc",
  "bbc news",
  "bbc one",
  "bbc iplayer",
  "itv",
  "sky news",
  "ard",
  "zdf",
  "rtl",
  "bild",
  "spiegel",
  "tagesschau",
  "英国",
  "德国",
  "伦敦",
  "柏林",
  "慕尼黑",
  "汉堡",
  "法兰克福",
  "美国",
  "欧洲",
  "中国",
]);

const GENERIC_GEO_SUFFIX_TOKENS = new Set([
  "news",
  "today",
  "live",
  "update",
  "updates",
  "latest",
  "weather",
  "forecast",
  "wetter",
  "aktuell",
  "heute",
  "nachrichten",
  "map",
  "karte",
  "time",
  "uhrzeit",
  "population",
  "einwohner",
  "flag",
  "flagge",
  "holiday",
  "holidays",
  "feiertag",
  "feiertage",
  "election",
  "wahl",
  "wahlen",
  "results",
  "ergebnis",
  "polizei",
  "police",
  "bbc",
  "ard",
  "zdf",
  "2024",
  "2025",
  "2026",
  "2027",
  "2028",
]);

// Explicit physical product / consumer durable nouns that protect real product searches
const EXPLICIT_PRODUCT_NOUN_REGEX =
  /\b(heater|heating|radiator|blanket|kettle|air\s*fryer|dehumidifier|humidifier|purifier|fan|cooler|thermostat|insulation|draught|excluder|seal|gasket|strip|tape|lamp|light|torch|flashlight|lantern|charger|power\s*bank|powerbank|cable|adapter|plug|socket|solar|panel|battery|vacuum|mop|brush|broom|sponge|storage|organizer|organiser|rack|shelf|box|bin|basket|container|bag|pouch|case|cover|tarp|tent|mat|chair|table|grill|bbq|hose|sprinkler|planter|pot|feeder|leash|collar|litter|bed|crate|carrier|dashcam|tyre|tire|pump|bike|ebike|e-bike|helmet|lock|gloves|jacket|boots|umbrella|poncho|bottle|flask|mug|tumbler|thermos|knife|pan|pot|blender|mixer|coffee|espresso|toaster|microwave|oven|fridge|freezer|drill|saw|wrench|screwdriver|ladder|glue|adhesive|hook|hanger|curtain|blind|plissee|screen|mesh|net|filter|cartridge|refill|pad|cushion|pillow|mattress|duvet|towel|soap|dispenser|mirror|scale|thermometer|hygrometer|sensor|camera|doorbell|alarm|mount|holder|stand|bracket|clip|strap|anchor|spike|trap|repeller|repellent|heizdecke|heizlüfter|entfeuchter|luftbefeuchter|ventilator|dichtung|zugluftstopper|lampe|taschenlampe|balkonkraftwerk|staubsauger|aufbewahrung|regal|halterung|kabel|ladegerät|schutzhülle|abdeckung|fahrrad|regenjacke|trinkflasche|kaffeemaschine|heißluftfritteuse|werkzeug|fliegengitter|sichtschutz|bodenanker)\b/i;

// ---------------------------------------------------------------------------
// L1-b: Sports, Matches, Entertainment, Streaming & Tech Outage Patterns
// ---------------------------------------------------------------------------
const SPORTS_MATCH_PATTERNS: RegExp[] = [
  /\b(vs\.?|v\.|versus|gegen)\b/i,
  /\b(fc|sc|afc|sv|tsv|vfb|bvb|rb\s+leipzig)\b/i,
  /\b(man\s+utd|man\s+city|manchester\s+united|manchester\s+city|arsenal|chelsea|liverpool|tottenham|aston\s+villa|west\s+ham|everton|newcastle\s+united|leicester\s+city|leeds\s+united|crystal\s+palace|brighton|brentford|fulham|wolves|nottingham\s+forest|celtic|rangers|real\s+madrid|barcelona|atletico|juventus|inter\s+milan|ac\s+milan|psg|bayern\s+münchen|bayern\s+munich|borussia\s+dortmund|dortmund|bayer\s+leverkusen|eintracht\s+frankfurt|werder\s+bremen|schalke|hamburger\s+sv|vfl\s+wolfsburg|borussia\s+mönchengladbach|sc\s+freiburg|union\s+berlin|mainz\s+05|augsburg|bochum|heidenheim|st\.?\s*pauli|holstein\s+kiel)\b/i,
  /\b(premier\s+league|bundesliga|champions\s+league|europa\s+league|conference\s+league|dfb-?pokal|fa\s+cup|carabao\s+cup|efl|la\s+liga|serie\s+a|ligue\s+1|nba|nfl|nhl|mlb|f1|formula\s*1|grand\s+prix|ufc|wwe|boxing|tennis|wimbledon|roland\s+garros|us\s+open|australian\s+open|cricket|rugby|six\s+nations|darts|snooker|motogp|fußball|fussball|handball|eishockey|biathlon|skispringen)\b/i,
  /\b(score|scores|highlights|fixture|fixtures|standings|playoff|playoffs|lineup|lineups|kick-?off|hat-?trick|penalty|red\s+card|ergebnis|ergebnisse|tabelle|aufstellung|liveticker|spielplan|spieltag|torjäger|abstieg|meisterschaft|transfermarkt)\b/i,
];

const MEDIA_ENTERTAINMENT_OUTAGE_PATTERNS: RegExp[] = [
  /\b(netflix|disney\+?|spotify|hbo|prime\s+video|apple\s+tv|paramount\+?|bbc\s+iplayer|itv\s*x|sky\s+go|ard\s+mediathek|zdf\s+mediathek|twitch|youtube\s+music)\b/i,
  /\b(trailer|teaser|episode\s*\d*|season\s*\d+|staffel\s*\d*|folge\s*\d*|cast|actors?|lyrics|songtext|kinostart|box\s+office|soundtrack|album|single|tour\s+dates|tournee|konzert|eurovision|esc\s+202\d|oscars?|bafta|grammy|emmy|golden\s+globe)\b/i,
  /\b(love\s+island|strictly\s+come\s+dancing|eastenders|coronation\s+street|emmerdale|hollyoaks|big\s+brother|britain'?s\s+got\s+talent|x\s+factor|celebrity\s+traitors|i'?m\s+a\s+celebrity|tatort|dschungelcamp|bauer\s+sucht\s+frau|let'?s\s+dance|germany'?s\s+next\s+topmodel|bachelor|bachelorette|wer\s+wird\s+millionär)\b/i,
  /\b(outage|server\s+down|is\s+\w+\s+down|not\s+working|login|sign\s+in|störung|anmelden|einloggen|server\s+status|downdetector)\b/i,
  /\b(euromillions|lottozahlen|lotto\s+6aus49|powerball|national\s+lottery|jackpot|horoscope|horoskop|wordle|connections\s+hints?|strands\s+hints?|crossword|sudoku)\b/i,
  /\b(bitcoin|ethereum|crypto|stock\s+price|share\s+price|aktie|aktienkurs|dax|ftse\s*100|nasdaq|s&p\s*500|nasdaq)\b/i,
];

// ---------------------------------------------------------------------------
// L1-c: RSS News-Context Person / Celebrity / Politician / Athlete Sniper
// ---------------------------------------------------------------------------
const PERSON_CONTEXT_EN_REGEX =
  /\b(age|aged\s+\d+|wife|husband|girlfriend|boyfriend|fianc[eé]e?|dies|dead|death|died|passed\s+away|tribute\s+to|born\s+in|actor|actress|singer|rapper|musician|comedian|presenter|broadcaster|coach|manager|striker|midfielder|defender|goalkeeper|footballer|player|transfer|injury|injured|mp\b|minister|president|chancellor|prime\s+minister|politician|mayor|mp\s+for|net\s+worth|arrested|sentenced|jailed|convicted|divorce|wedding|engaged|pregnant|baby\s+bump|royal\s+family|prince|princess|king\s+charles|obituary|funeral)\b/i;

const PERSON_CONTEXT_DE_REGEX =
  /\b(alter|ehefrau|ehemann|freundin|lebensgefährte|tot|verstorben|gestorben|tod\s+von|trauer\s+um|beerdigung|geboren|schauspieler|schauspielerin|sänger|sängerin|rapper|moderator|moderatorin|komiker|trainer|bundestrainer|spieler|stürmer|torwart|fußballer|wechsel|wechselt|verletzt|verletzung|politiker|politikerin|minister|ministerin|kanzler|bundeskanzler|präsident|bürgermeister|vermögen|festgenommen|verurteilt|haft|prozess|scheidung|trennung|hochzeit|verlobt|schwanger|prinzessin|könig)\b/i;

// Pure crime / war / geopolitical non-productizable news context
const PURE_CRIME_WAR_NEWS_REGEX =
  /\b(murder|stabbing|manslaughter|shooting|gunman|terrorist|airstrike|missile|ceasefire|hostage|frontline|troops|invasion|mord|totschlag|messerangriff|amoklauf|luftangriff|rakete|waffenstillstand|geisel|fahndung)\b/i;

// ---------------------------------------------------------------------------
// L2: Non-Commercial Amazon Suggestion Suffixes (Media / Books / Merch / Flags)
// ---------------------------------------------------------------------------
const AMAZON_NON_COMMERCIAL_SUFFIX_REGEX =
  /\b(books?|buch|bücher|ebook|e-book|kindle|audiobook|hörbuch|vinyl|lp|cd|cds|dvd|dvds|blu-?ray|poster|posters|plakat|calendar|kalender|flag|flags|flagge|fahne|trikot|jersey|jerseys|merch|merchandise|biography|biografie|autobiography|memoir|funko|funko\s*pop|autograph|autogramm|magazine|zeitschrift|comic|manga|album|soundtrack|sheet\s+music|noten|dvd\s+box|box\s+set|movie|film|series|serie|figure|figur|statue|bobblehead|card|cards|trading\s+card|sticker\s+album|panini)\b/i;

function normalizeSpaces(raw: string): string {
  return String(raw || "").replace(/\s+/g, " ").trim();
}

function isPureNumericOrDate(term: string): boolean {
  const s = term.trim();
  if (/^[\d\s.,:/\-+]+$/.test(s)) return true;
  if (
    /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember)\s+\d{1,2}(\s+\d{4})?$/i.test(
      s
    )
  ) {
    return true;
  }
  if (
    /^\d{1,2}\.?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember)(\s+\d{4})?$/i.test(
      s
    )
  ) {
    return true;
  }
  return false;
}

function isBroadGeoOrPoliticsTerm(term: string): boolean {
  const cleaned = term
    .toLowerCase()
    .replace(/['"`!?()[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (BROAD_GEO_POLITICS_ROOTS.has(cleaned)) return true;

  // Check if stripping generic suffixes (year/weather/news/today/etc.) leaves only a broad geo/politics root
  const tokens = cleaned.split(" ").filter(Boolean);
  if (tokens.length >= 2 && tokens.length <= 4) {
    const remaining = tokens.filter((t) => !GENERIC_GEO_SUFFIX_TOKENS.has(t));
    if (remaining.length === 0) return true;
    const remPhrase = remaining.join(" ");
    if (BROAD_GEO_POLITICS_ROOTS.has(remPhrase)) return true;
  }

  return false;
}

function matchesCustomBlocklist(
  term: string,
  newsHaystack: string,
  customBlocklist: string[]
): string | null {
  if (!customBlocklist || customBlocklist.length === 0) return null;
  const tLower = term.toLowerCase();
  const hLower = newsHaystack.toLowerCase();
  for (const rawWord of customBlocklist) {
    const w = String(rawWord || "").trim().toLowerCase();
    if (w.length < 2) continue;
    if (tLower.includes(w) || (w.length >= 4 && hLower.includes(w))) {
      return rawWord.trim();
    }
  }
  return null;
}

export function parseCustomBlocklistString(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(raw).split(/[,，;\n]+/)) {
    const clean = part.trim();
    if (clean.length < 2) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

/**
 * L1 确定性硬过滤：拦截自定义屏蔽词、超短/纯数字、泛地理/政经/媒体、体育赛事、影视娱乐以及基于 RSS 新闻语境的人名狙击。
 */
export function filterGoogleTrendCandidates<T extends TrendFilterCandidate>(
  items: T[],
  geo: "GB" | "DE" | "UK",
  options?: { customBlocklist?: string[] }
): FilterGoogleTrendsResult<T> {
  const site: "UK" | "DE" = geo === "DE" ? "DE" : "UK";
  const customBlocklist = options?.customBlocklist ?? [];
  const kept: T[] = [];
  const filteredOut: FilteredOutEntry[] = [];

  for (const item of items) {
    const term = normalizeSpaces(item.term);
    const itemSite = item.site || site;
    const newsTitles = (item.newsTitles || []).map(normalizeSpaces).filter(Boolean);
    const newsSnippets = (item.newsSnippets || [])
      .map(normalizeSpaces)
      .filter(Boolean);
    const newsContext = [...newsTitles, ...newsSnippets].join(" ");
    const fullHaystack = `${term} ${newsContext}`.trim();
    const hasExplicitProductNoun = EXPLICIT_PRODUCT_NOUN_REGEX.test(term);

    // 0. Custom user blocklist (permanent block)
    const blockedHit = matchesCustomBlocklist(term, newsContext, customBlocklist);
    if (blockedHit) {
      filteredOut.push({
        term,
        site: itemSite,
        reason: `命中自定义屏蔽词「${blockedHit}」`,
        layer: "CUSTOM_BLOCKLIST",
      });
      continue;
    }

    // L1-d. Single character / too short (< 3) / pure numeric or date
    if (term.length < 3 || isPureNumericOrDate(term)) {
      filteredOut.push({
        term: term || "(空词条)",
        site: itemSite,
        reason: "超短词、纯字母缩写或纯数字/日期无意义词",
        layer: "L1_RULE",
      });
      continue;
    }

    // L1-a. Broad geographic / politics / public broadcaster / lottery
    if (!hasExplicitProductNoun && isBroadGeoOrPoliticsTerm(term)) {
      filteredOut.push({
        term,
        site: itemSite,
        reason: "泛国家/城市地名、公共媒体或无实体指向泛词",
        layer: "L1_RULE",
        entityType: "GEO_POLITICS",
      });
      continue;
    }

    // L1-b. Sports matches & leagues
    if (
      !hasExplicitProductNoun &&
      SPORTS_MATCH_PATTERNS.some((re) => re.test(term) || re.test(newsTitles.join(" ")))
    ) {
      filteredOut.push({
        term,
        site: itemSite,
        reason: "体育赛事、球队对战或比赛比分热搜",
        layer: "L1_RULE",
        entityType: "SPORTS_MEDIA",
      });
      continue;
    }

    // L1-b2. Streaming, TV shows, lyrics, tech outages, lottery, stocks
    if (
      !hasExplicitProductNoun &&
      MEDIA_ENTERTAINMENT_OUTAGE_PATTERNS.some((re) => re.test(fullHaystack))
    ) {
      filteredOut.push({
        term,
        site: itemSite,
        reason: "影视剧集、娱乐综艺、网站宕机或金融彩票词",
        layer: "L1_RULE",
        entityType: "SPORTS_MEDIA",
      });
      continue;
    }

    // L1-c. RSS News-Context Person Sniper (title + snippet person/celebrity/politician/athlete indicators)
    if (
      !hasExplicitProductNoun &&
      newsContext.length > 0 &&
      (PERSON_CONTEXT_EN_REGEX.test(newsContext) ||
        PERSON_CONTEXT_DE_REGEX.test(newsContext))
    ) {
      filteredOut.push({
        term,
        site: itemSite,
        reason: "关联新闻命中人名/明星/政要/球员特征（PERSON）",
        layer: "L1_CONTEXT",
        entityType: "PERSON",
      });
      continue;
    }

    // Also catch direct person/celebrity title terms even when news snippet is sparse
    if (
      !hasExplicitProductNoun &&
      (PERSON_CONTEXT_EN_REGEX.test(term) || PERSON_CONTEXT_DE_REGEX.test(term))
    ) {
      filteredOut.push({
        term,
        site: itemSite,
        reason: "词条本身命中人物/八卦/政要特征（PERSON）",
        layer: "L1_RULE",
        entityType: "PERSON",
      });
      continue;
    }

    // Pure crime / war / geopolitical news with no product noun
    if (!hasExplicitProductNoun && PURE_CRIME_WAR_NEWS_REGEX.test(fullHaystack)) {
      filteredOut.push({
        term,
        site: itemSite,
        reason: "纯治安案件或地缘冲突新闻，无 1688 实体商品切入点",
        layer: "L1_CONTEXT",
        entityType: "GEO_POLITICS",
      });
      continue;
    }

    kept.push(item);
  }

  return { kept, filteredOut };
}

/**
 * L2 亚马逊商业意图反查校验：
 * 检查免费 Amazon UK/DE 下拉联想词列表，若 ≥ 60% 仅包含书籍/唱片/海报/国旗/球衣/明星周边后缀，
 * 判定为非实体商品 IP / 人名 / 泛地理词并拦截。
 */
export function isCommercialAmazonSuggestions(
  suggestions: string[]
): AmazonCommercialCheckResult {
  const cleaned = (Array.isArray(suggestions) ? suggestions : [])
    .map((s) => normalizeSpaces(s))
    .filter(Boolean);

  if (cleaned.length === 0) {
    return {
      isCommercial: true,
      totalSuggestions: 0,
      nonCommercialCount: 0,
      nonCommercialRatioPct: 0,
      reason: "Amazon 暂无下拉联想（留待规则/AI 结合政策与事件需求定性）",
    };
  }

  let nonCommercialCount = 0;
  for (const s of cleaned) {
    if (
      AMAZON_NON_COMMERCIAL_SUFFIX_REGEX.test(s) &&
      !EXPLICIT_PRODUCT_NOUN_REGEX.test(s)
    ) {
      nonCommercialCount += 1;
    }
  }

  const ratio = nonCommercialCount / cleaned.length;
  const nonCommercialRatioPct = Math.round(ratio * 100);

  if (ratio >= 0.6) {
    return {
      isCommercial: false,
      totalSuggestions: cleaned.length,
      nonCommercialCount,
      nonCommercialRatioPct,
      reason: `Amazon 联想词 ${nonCommercialRatioPct}%（${nonCommercialCount}/${cleaned.length}）为书籍/唱片/海报/球衣/国旗周边，判定非 1688 实体商品`,
    };
  }

  return {
    isCommercial: true,
    totalSuggestions: cleaned.length,
    nonCommercialCount,
    nonCommercialRatioPct,
    reason: `Amazon 商业意图校验通过（媒体/周边占比 ${nonCommercialRatioPct}%）`,
  };
}
