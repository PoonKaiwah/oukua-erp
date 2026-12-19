/**
 * 统一竞品品牌清洗与反误判工具（客户端/服务端共用）
 * 彻底杜绝将德语/英语长复合品类词（如 Frontscheibenabdeckung、Sonnenschutz、Windscreen）
 * 误判为品牌而导致 Top 3 品牌垄断度虚高。
 */

const PLACEHOLDER_BRANDS = new Set([
  "",
  "unknown",
  "generic",
  "unbranded",
  "n/a",
  "na",
  "none",
  "null",
  "undefined",
  "未知品牌",
  "未知",
  "无品牌",
  "通用",
  "markenlos",
  "ohne marke",
  "no brand",
  "noname",
  "no-name",
]);

const GENERIC_CATEGORY_WORDS = new Set([
  // German automotive / home / common product nouns
  "auto",
  "autos",
  "pkw",
  "suv",
  "lkw",
  "kfz",
  "sonnenschutz",
  "sonnenschirm",
  "autosonnenschutz",
  "frontscheibe",
  "frontscheiben",
  "frontscheibenabdeckung",
  "windschutzscheibe",
  "windschutzscheiben",
  "abdeckung",
  "schutzhülle",
  "schutzhuelle",
  "schutz",
  "schirm",
  "faltbar",
  "faltbare",
  "faltbarer",
  "universal",
  "universell",
  "universelle",
  "wasserdicht",
  "wetterfest",
  "isoliermatte",
  "thermo",
  "thermomatte",
  "matte",
  "halterung",
  "aufbewahrung",
  "organizer",
  "küche",
  "kueche",
  "garten",
  "camping",
  "outdoor",
  "haushalt",
  "zubehör",
  "zubehoer",
  "ersatzteil",
  "ersatzteile",
  "set",
  "paket",
  "stück",
  "stueck",
  "premium",
  "neu",
  "neue",
  "neuer",
  "upgrade",
  "profi",
  "groß",
  "gross",
  "klein",
  "tragbar",
  "elektrisch",
  "heizdecke",
  "entfeuchter",
  "luftentfeuchter",
  "staubsauger",
  "dichtung",
  "zugluftstopper",
  "lampe",
  "tasche",
  "box",
  "korb",
  "regal",
  // English generic product/adjective words
  "car",
  "cars",
  "vehicle",
  "sunshade",
  "sunshades",
  "sun",
  "shade",
  "umbrella",
  "windscreen",
  "windshield",
  "front",
  "window",
  "cover",
  "covers",
  "protector",
  "shield",
  "foldable",
  "folding",
  "collapsible",
  "portable",
  "waterproof",
  "heavy",
  "duty",
  "upgraded",
  "new",
  "best",
  "pack",
  "pcs",
  "piece",
  "pieces",
  "kit",
  "kitchen",
  "home",
  "garden",
  "pet",
  "dog",
  "cat",
  "travel",
  "storage",
  "holder",
  "mount",
  "stand",
  "rack",
  "shelf",
  "bag",
  "mat",
  "pad",
  "cushion",
  "pillow",
  "blanket",
  "heater",
  "fan",
  "lamp",
  "light",
  "charger",
  "cable",
  "adapter",
  "brush",
  "cleaner",
  "filter",
  "seal",
  "strip",
  "tape",
  "hook",
  "clip",
  "strap",
]);

const GERMAN_COMPOUND_NOUN_SUFFIX_RE =
  /(abdeckung|schutz|schirm|scheibe|halterung|aufbewahrung|hülle|huelle|tasche|matte|decke|zubehör|zubehoer|dichtung|leiste|folie|filter|lampe|gerät|geraet|ständer|staender|regal|korb|spiegel|kissen|bürste|buerste|reiniger|wärmer|waermer|kühler|kuehler)$/i;

function extractKeywordTokens(coreKeywords?: string[]): string[] {
  if (!coreKeywords || coreKeywords.length === 0) return [];
  const tokens = new Set<string>();
  for (const kw of coreKeywords) {
    const parts = String(kw || "")
      .toLowerCase()
      .split(/[\s\-|,.;:/()[\]{}+&]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 4);
    for (const p of parts) {
      tokens.add(p);
    }
  }
  return Array.from(tokens);
}

/**
 * 清洗并校验竞品品牌名。
 * - 自动剥离 `Besuchen Sie den ...-Store` / `Visit the ... Store` / `Marke:` / `Brand:` 等亚马逊店铺前缀；
 * - 若候选值为空、占位符、纯数字/规格、常见德/英通用商品词、长度 > 14 的德语长复合词、或命中当前调研核心词根，
 *   统一返回空字符串 `""`（代表未识别品牌），严禁把标题首词强行当成品牌。
 */
export function sanitizeCompetitorBrand(
  rawBrand: unknown,
  options?: { coreKeywords?: string[] }
): string {
  let cleaned = String(rawBrand ?? "")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "";

  // Strip Amazon store / brand label prefixes & suffixes
  cleaned = cleaned
    .replace(
      /^(?:Besuchen\s+Sie\s+den|Besuche\s+den|Visit\s+the|Shop\s+the)\s+/i,
      ""
    )
    .replace(/^(?:Marke|Brand|Hersteller|Manufacturer|Von|By)\s*[:：]\s*/i, "")
    .replace(/[\s\-–—]*(?:Official\s+)?(?:Store|Shop)$/i, "")
    .replace(/^["'“”„”‘’]+|["'“”„”‘’]+$/g, "")
    .trim();

  if (!cleaned || cleaned.length < 2) return "";

  const lower = cleaned.toLowerCase();
  if (PLACEHOLDER_BRANDS.has(lower)) return "";

  // Reject pure numbers, dimensions, pack counts, years (e.g. "150", "2025", "2er", "150x80")
  if (
    /^[\d.,×x*\s]+(?:cm|mm|m|kg|g|ml|l|pcs|er|pack|set|stück|stueck)?$/i.test(
      cleaned
    )
  ) {
    return "";
  }

  // Reject generic category / product words
  if (GENERIC_CATEGORY_WORDS.has(lower)) return "";

  // Reject single-token German long compound nouns (> 14 chars without spaces, e.g. Frontscheibenabdeckung)
  if (!cleaned.includes(" ") && cleaned.length > 14) {
    return "";
  }

  // Reject words ending with clear German generic product-category compound suffixes
  if (GERMAN_COMPOUND_NOUN_SUFFIX_RE.test(lower)) {
    return "";
  }

  // Reject candidates overlapping current research keyword stems
  const kwTokens = extractKeywordTokens(options?.coreKeywords);
  if (kwTokens.length > 0) {
    const candidateWords = lower.split(/[\s\-/]+/).filter(Boolean);
    for (const kw of kwTokens) {
      if (
        lower === kw ||
        (kw.length >= 5 && lower.includes(kw)) ||
        candidateWords.some((w) => w.length >= 5 && kw.includes(w))
      ) {
        return "";
      }
    }
  }

  return cleaned.slice(0, 40);
}

export function isRecognizedBrand(
  rawBrand: unknown,
  options?: { coreKeywords?: string[] }
): boolean {
  return sanitizeCompetitorBrand(rawBrand, options).length > 0;
}
