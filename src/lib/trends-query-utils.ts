/**
 * Google Trends 长尾词渐进式核心词根提炼器
 * 解决 Amazon 4–8 词长尾标题词（如 "foldable car sunshade umbrella suv hatchback"）
 * 在 Google Trends 中因修饰词过多返回 0 条时间序列的问题。
 */

const EN_MODIFIER_STOPWORDS = new Set([
  "foldable",
  "folding",
  "collapsible",
  "portable",
  "adjustable",
  "reusable",
  "washable",
  "waterproof",
  "weatherproof",
  "windproof",
  "dustproof",
  "heavy",
  "duty",
  "upgraded",
  "upgrade",
  "premium",
  "universal",
  "multifunctional",
  "multi",
  "large",
  "small",
  "medium",
  "mini",
  "compact",
  "extra",
  "xxl",
  "xl",
  "double",
  "dual",
  "single",
  "pack",
  "set",
  "pcs",
  "pieces",
  "piece",
  "pair",
  "kit",
  "for",
  "with",
  "without",
  "and",
  "or",
  "the",
  "in",
  "on",
  "to",
  "of",
  "no",
  "drill",
  "free",
  "easy",
  "fast",
  "quick",
  "new",
  "best",
  "pro",
  "plus",
  "max",
  "suv",
  "hatchback",
  "sedan",
  "saloon",
  "truck",
  "van",
  "most",
  "cars",
  "vehicles",
  "indoor",
  "outdoor",
  "home",
  "kitchen",
  "household",
]);

const DE_MODIFIER_STOPWORDS = new Set([
  "faltbar",
  "faltbare",
  "faltbarer",
  "faltbares",
  "klappbar",
  "tragbar",
  "tragbare",
  "verstellbar",
  "wiederverwendbar",
  "waschbar",
  "wasserdicht",
  "wetterfest",
  "winddicht",
  "universell",
  "universelle",
  "universal",
  "groß",
  "gross",
  "große",
  "grosse",
  "klein",
  "kleine",
  "mini",
  "kompakt",
  "doppelt",
  "doppel",
  "set",
  "stück",
  "stueck",
  "er",
  "pack",
  "paket",
  "für",
  "fuer",
  "mit",
  "ohne",
  "und",
  "oder",
  "der",
  "die",
  "das",
  "den",
  "dem",
  "des",
  "ein",
  "eine",
  "bohren",
  "selbstklebend",
  "einfach",
  "schnell",
  "neu",
  "neue",
  "premium",
  "profi",
  "plus",
  "meisten",
  "alle",
  "autos",
  "pkw",
  "suv",
  "lkw",
  "uv",
]);

function isSpecOrNumberToken(tok: string): boolean {
  return (
    /^\d+(?:[.,x×*]\d+)?(?:cm|mm|m|kg|g|ml|l|oz|lb|inch|in|w|v|mah|pcs|er)?$/i.test(
      tok
    ) || tok.length < 2
  );
}

/**
 * 从用户填写的长尾核心词生成按精准度从高到低排列的 Google Trends 查询候选词列表（最多 5 个）。
 * 例如：
 * - "foldable car sunshade umbrella suv hatchback"
 *   -> ["car sunshade umbrella", "car sunshade", "sunshade umbrella", "sunshade"]
 * - "Sonnenschutz Auto Frontscheibe UV Schutz Schirm"
 *   -> ["Sonnenschutz Auto Frontscheibe", "Sonnenschutz Auto", "Auto Schirm", "Sonnenschutz"]
 */
export function buildTrendsQueryCandidates(
  rawKeyword: string,
  lang: "en" | "de" = "en"
): string[] {
  const cleaned = String(rawKeyword || "")
    .replace(/[()[\]【】"'“”„”/+|,:;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return [];

  const allTokens = cleaned
    .split(" ")
    .map((t) => t.trim())
    .filter((t) => !isSpecOrNumberToken(t));

  if (allTokens.length === 0) return [cleaned];

  const seen = new Set<string>();
  const candidates: string[] = [];
  const push = (phrase: string) => {
    const p = phrase.replace(/\s+/g, " ").trim();
    if (!p || p.length < 2) return;
    const key = p.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(p);
  };

  // 1. If original keyword is already concise (1-3 words), try it first!
  if (allTokens.length <= 3) {
    push(allTokens.join(" "));
  }

  // 2. Strip modifier/compatibility stopwords to isolate core product nouns
  const stopSet = lang === "de" ? DE_MODIFIER_STOPWORDS : EN_MODIFIER_STOPWORDS;
  const coreTokens = allTokens.filter((t) => !stopSet.has(t.toLowerCase()));
  const effectiveCore = coreTokens.length >= 2 ? coreTokens : allTokens;

  // 3. 3-word core root
  if (effectiveCore.length >= 3) {
    push(effectiveCore.slice(0, 3).join(" "));
  }

  // 4. If original had <= 4 words and wasn't pushed yet, include it before 2-word fallback
  if (allTokens.length === 4) {
    push(allTokens.join(" "));
  }

  // 5. 2-word head core root (highest hit rate in Google Trends!)
  if (effectiveCore.length >= 2) {
    push(effectiveCore.slice(0, 2).join(" "));
  }

  // 6. 2-word tail/first+last core combination (e.g. "car umbrella" / "Auto Schirm" / "sunshade umbrella")
  if (effectiveCore.length >= 3) {
    push(`${effectiveCore[0]} ${effectiveCore[effectiveCore.length - 1]}`);
    push(effectiveCore.slice(1, 3).join(" "));
  }

  // 7. Single strongest product noun (>= 4 chars) as ultimate zero-miss anchor
  const longestNoun = [...effectiveCore]
    .filter((t) => t.length >= 4)
    .sort((a, b) => b.length - a.length)[0];
  if (longestNoun) {
    push(longestNoun);
  }

  return candidates.slice(0, 5);
}
