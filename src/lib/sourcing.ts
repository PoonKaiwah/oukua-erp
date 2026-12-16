/**
 * Clean a Chinese product title for crisp 1688 factory search matching:
 * - Strips parenthetical / bracketed spec notes like （2条装）、(防漏双盖升级款)、【升级款】
 * - Simplifies leading 2-char Chinese slash alternatives (e.g. "磁吸/自粘加厚..." -> "磁吸 加厚...")
 * - Normalizes punctuation and excess whitespace
 */
export function extractCoreProductName(rawName: string): string {
  const cleaned = (rawName || "")
    // Remove full-width / half-width parentheses and bracket spec remarks
    .replace(/[（(][^）)]*[）)]/g, " ")
    .replace(/[【\[][^】\]]*[】\]]/g, " ")
    // Simplify leading 2-char Chinese alternative modifiers (e.g. "磁吸/自粘加厚门缝..." -> "磁吸 加厚门缝...")
    .replace(
      /(^|\s)([\u4e00-\u9fa5]{2})\s*\/\s*([\u4e00-\u9fa5]{2})([\u4e00-\u9fa5]*)/g,
      (_match, lead: string, first: string, _alt: string, tail: string) =>
        tail ? `${lead}${first} ${tail}` : `${lead}${first}`
    )
    // Replace remaining separators with clean spaces
    .replace(/[\/|·•,+、；;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return (rawName || "").trim();
  return cleaned.length > 32 ? cleaned.slice(0, 32).trim() : cleaned;
}

/**
 * Build a UTF-8 declared 1688 offer search URL to prevent GBK garbling of Chinese keywords.
 */
export function build1688SearchUrl(productName: string): string {
  const cleanKeyword = extractCoreProductName(productName) || productName.trim();
  return `https://s.1688.com/selloffer/offer_search.htm?keywords=${encodeURIComponent(
    cleanKeyword
  )}&charset=utf8`;
}
