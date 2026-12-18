/**
 * 通用 HTML / XML 实体解码与标签清洗工具（客户端/服务端共用）
 * 完整解码数字实体（&#8211;、&#8217;、&#x2013; 等）与常用命名实体（&amp;、&nbsp;、&ndash;、德语变音符等），
 * 支持二次实体解码、剥离 HTML 标签并规整空白字符。
 */

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ensp: " ",
  emsp: " ",
  thinsp: " ",
  shy: "",
  ndash: "–",
  mdash: "—",
  minus: "−",
  lsquo: "‘",
  rsquo: "’",
  sbquo: "‚",
  ldquo: "“",
  rdquo: "”",
  bdquo: "„",
  laquo: "«",
  raquo: "»",
  lsaquo: "‹",
  rsaquo: "›",
  hellip: "…",
  middot: "·",
  bull: "•",
  euro: "€",
  pound: "£",
  yen: "¥",
  cent: "¢",
  copy: "©",
  reg: "®",
  trade: "™",
  deg: "°",
  times: "×",
  divide: "÷",
  plusmn: "±",
  sect: "§",
  para: "¶",
  auml: "ä",
  ouml: "ö",
  uuml: "ü",
  szlig: "ß",
  Auml: "Ä",
  Ouml: "Ö",
  Uuml: "Ü",
  aacute: "á",
  agrave: "à",
  acirc: "â",
  eacute: "é",
  egrave: "è",
  ecirc: "ê",
  iacute: "í",
  igrave: "ì",
  icirc: "î",
  oacute: "ó",
  ograve: "ò",
  ocirc: "ô",
  uacute: "ú",
  ugrave: "ù",
  ucirc: "û",
  ccedil: "ç",
  Ccedil: "Ç",
  ntilde: "ñ",
  Ntilde: "Ñ",
  Aacute: "Á",
  Agrave: "À",
  Eacute: "É",
  Egrave: "È",
  Oacute: "Ó",
  Uacute: "Ú",
  oelig: "œ",
  OElig: "Œ",
};

function decodeEntitiesOnce(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]{1,6});/g, (full, hex: string) => {
      const code = Number.parseInt(hex, 16);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return full;
      if (code === 0xa0) return " ";
      if (code === 0xad) return "";
      try {
        return String.fromCodePoint(code);
      } catch {
        return full;
      }
    })
    .replace(/&#(\d{1,7});/g, (full, dec: string) => {
      const code = Number.parseInt(dec, 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return full;
      if (code === 0xa0) return " ";
      if (code === 0xad) return "";
      try {
        return String.fromCodePoint(code);
      } catch {
        return full;
      }
    })
    .replace(/&([a-zA-Z][a-zA-Z0-9]{1,12});/g, (full, name: string) => {
      if (Object.prototype.hasOwnProperty.call(NAMED_HTML_ENTITIES, name)) {
        return NAMED_HTML_ENTITIES[name];
      }
      const lower = name.toLowerCase();
      if (Object.prototype.hasOwnProperty.call(NAMED_HTML_ENTITIES, lower)) {
        return NAMED_HTML_ENTITIES[lower];
      }
      return full;
    });
}

/**
 * 完整解码 HTML/XML 实体，剥离残留标签与 script/style，规整多余空白。
 * @param text 原始 RSS/HTML/文本字符串
 * @param opts.preserveNewlines 为 true 时保留段落换行（用于正文提取），默认折叠为单行干净文本
 */
export function decodeHtmlEntities(
  text: string | null | undefined,
  opts?: { preserveNewlines?: boolean }
): string {
  if (!text) return "";
  let s = String(text);

  // 1. Unwrap CDATA sections
  s = s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");

  // 2. First entity pass (handles escaped HTML tags like &lt;p&gt; or double-encoded &amp;#8211;)
  s = decodeEntitiesOnce(s);

  // 3. Remove script/style/noscript blocks completely
  s = s.replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, " ");

  // 4. Convert block breaks to spaces or newlines before stripping tags
  if (opts?.preserveNewlines) {
    s = s.replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, "\n");
  } else {
    s = s.replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr)\b[^>]*>/gi, " ");
  }

  // 5. Strip residual HTML tags
  s = s.replace(/<[^>]+>/g, " ");

  // 6. Second entity pass (handles doubly-encoded entities like &amp;#8211; -> &#8211; -> –)
  s = decodeEntitiesOnce(s);

  // 7. Normalize non-breaking spaces and whitespace
  s = s.replace(/\u00a0/g, " ").replace(/\r\n?/g, "\n");

  if (opts?.preserveNewlines) {
    s = s
      .split("\n")
      .map((line) => line.replace(/[ \t\f\v]+/g, " ").trim())
      .filter(Boolean)
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  } else {
    s = s.replace(/\s+/g, " ").trim();
  }

  return s;
}
