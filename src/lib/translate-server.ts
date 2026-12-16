import crypto from "node:crypto";
import { prisma } from "@/lib/prisma";
import { fetchTextWithOptionalProxy } from "@/lib/proxy-fetch";
import {
  lookupCrossBorderDictionary,
  needsChineseTranslation,
} from "@/lib/translation-dict";

export interface IncomingTranslateItem {
  text: string;
  lang?: "en" | "de" | "auto";
}

export interface TranslateBatchResult {
  translations: Record<string, string>;
  stats: {
    dictHits: number;
    cacheHits: number;
    liveTranslated: number;
    provider: string;
  };
}

/**
 * Canonical cross-module cache hash: strictly keyed on trimmed source text
 * so translations written by Market Data Analyzer, Chrome Extension, or Radar
 * are 100% shared across ALL modules regardless of lang hint ("en" vs "auto").
 */
export function canonicalTranslationHash(text: string): string {
  return crypto
    .createHash("sha256")
    .update(`v2:${text.trim()}`)
    .digest("hex");
}

function legacyTranslationHashes(text: string, lang: string): string[] {
  const clean = text.trim();
  const langs = Array.from(new Set([lang, "en", "de", "auto"]));
  return langs.map((l) =>
    crypto.createHash("sha256").update(`${l}:${clean}`).digest("hex")
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function translateViaGoogleClients5(
  text: string,
  lang: string
): Promise<string | null> {
  const sl = lang === "de" ? "de" : lang === "en" ? "en" : "auto";
  const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${sl}&tl=zh-CN&q=${encodeURIComponent(
    text.slice(0, 1400)
  )}`;
  const res = await fetchTextWithOptionalProxy(
    url,
    { Accept: "application/json,*/*" },
    4500
  );
  if (!res.ok || !res.text || res.text.trim().startsWith("<")) return null;
  try {
    const parsed = JSON.parse(res.text) as unknown;
    if (Array.isArray(parsed)) {
      if (typeof parsed[0] === "string") {
        return parsed[0].trim() || null;
      }
      if (Array.isArray(parsed[0])) {
        if (typeof parsed[0][0] === "string") {
          return parsed[0][0].trim() || null;
        }
        const joined = (parsed[0] as unknown[])
          .map((seg) => (Array.isArray(seg) ? String(seg[0] || "") : ""))
          .join("")
          .trim();
        return joined || null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function translateViaMyMemory(
  text: string,
  lang: string
): Promise<string | null> {
  if (text.includes("\n")) return null;
  // Detect German umlauts when lang === "auto"
  const inferred =
    lang === "de"
      ? "de"
      : lang === "en"
      ? "en"
      : /[äöüß]|(\bder\b|\bdie\b|\bdas\b|\bfür\b|\bmit\b|\bund\b)/i.test(text)
      ? "de"
      : "en";
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
    text.slice(0, 260)
  )}&langpair=${inferred}|zh-CN`;

  let raw = "";
  try {
    const direct = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (direct.ok) raw = await direct.text();
  } catch {
    // Fallback to proxy
  }
  if (!raw) {
    const res = await fetchTextWithOptionalProxy(
      url,
      { Accept: "application/json,*/*" },
      4500
    );
    if (res.ok && res.text) raw = res.text;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as {
      responseStatus?: number;
      responseData?: { translatedText?: string };
    };
    const out = String(parsed?.responseData?.translatedText || "").trim();
    if (
      parsed?.responseStatus === 200 &&
      out &&
      !/MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(out)
    ) {
      return out;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Free zero-key translation fallback chain (no Gemini / OpenAI quota consumption):
 * 1) Google gtx -> 2) Google clients5 dict-chrome-ex -> 3) MyMemory REST API
 */
async function translateSingleFreeGoogle(
  text: string,
  lang: string
): Promise<string | null> {
  const sl = lang === "de" ? "de" : lang === "en" ? "en" : "auto";
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sl}&tl=zh-CN&dt=t&q=${encodeURIComponent(
    text.slice(0, 1400)
  )}`;
  const res = await fetchTextWithOptionalProxy(
    url,
    { Accept: "application/json,*/*" },
    4500
  );
  if (res.ok && res.text && !res.text.trim().startsWith("<")) {
    try {
      const parsed = JSON.parse(res.text) as unknown[];
      if (Array.isArray(parsed) && Array.isArray(parsed[0])) {
        const segments = (parsed[0] as unknown[])
          .map((seg) => (Array.isArray(seg) ? String(seg[0] || "") : ""))
          .join("")
          .trim();
        if (segments) return segments;
      }
    } catch {
      // Fall through to secondary free translator
    }
  }

  const c5 = await translateViaGoogleClients5(text, lang);
  if (c5) return c5;

  return translateViaMyMemory(text, lang);
}

/**
 * Batched free translation with 200ms throttling between chunks to prevent rate limiting.
 */
async function translateChunkWithFreeApi(
  chunk: Array<{ text: string; lang: string }>
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (chunk.length === 0) return map;

  const subSize = 8;
  for (let i = 0; i < chunk.length; i += subSize) {
    if (i > 0) {
      await sleep(200);
    }
    const sub = chunk.slice(i, i + subSize);
    const joined = sub
      .map((x) => x.text.replace(/\n+/g, " ").slice(0, 180))
      .join("\n");
    const translatedBlock = await translateSingleFreeGoogle(
      joined,
      "auto"
    );
    if (translatedBlock) {
      const lines = translatedBlock.split(/\n+/).map((l) => l.trim());
      if (lines.length === sub.length) {
        sub.forEach((item, idx) => {
          if (lines[idx]) map.set(item.text, lines[idx]);
        });
        continue;
      }
    }

    // Fallback to controlled 3-at-a-time concurrency with 200ms pacing
    for (let j = 0; j < sub.length; j += 3) {
      if (j > 0) await sleep(200);
      const mini = sub.slice(j, j + 3);
      const settled = await Promise.all(
        mini.map(async (item) => ({
          text: item.text,
          zh: await translateSingleFreeGoogle(item.text, item.lang),
        }))
      );
      for (const s of settled) {
        if (s.zh) map.set(s.text, s.zh);
      }
    }
  }
  return map;
}

/**
 * Pure 3-Layer Zero-Cost Translation Pipeline (ZERO Gemini / OpenAI API calls):
 * 1. SQLite TranslationCache permanent cache (hit -> instant return)
 * 2. Built-in UK/DE cross-border e-commerce category & label dictionary
 * 3. Free keyless Google Translate gtx endpoint (batched + 200ms throttle -> persisted permanently to SQLite)
 */
export async function translateBatchServer(
  rawInput: IncomingTranslateItem[],
  opts?: { maxItems?: number }
): Promise<TranslateBatchResult> {
  const maxItems = opts?.maxItems ?? 180;
  const uniqueMap = new Map<
    string,
    {
      text: string;
      lang: "en" | "de" | "auto";
      hash: string;
      lookupHashes: string[];
    }
  >();

  for (const it of rawInput.slice(0, maxItems)) {
    const text = String(it?.text || "").trim();
    if (!text) continue;
    const lang: "en" | "de" | "auto" =
      it.lang === "en" || it.lang === "de" ? it.lang : "auto";
    if (!uniqueMap.has(text)) {
      const canonical = canonicalTranslationHash(text);
      uniqueMap.set(text, {
        text,
        lang,
        hash: canonical,
        lookupHashes: [canonical, ...legacyTranslationHashes(text, lang)],
      });
    }
  }

  const translations: Record<string, string> = {};
  let dictHits = 0;
  let cacheHits = 0;
  let liveTranslated = 0;
  let provider = "sqlite_cache";

  const allEntries = Array.from(uniqueMap.values());
  const afterCache: typeof allEntries = [];

  // Layer 1: SQLite TranslationCache permanent lookup
  if (allEntries.length > 0) {
    const allLookupHashes = Array.from(
      new Set(allEntries.flatMap((x) => x.lookupHashes))
    );
    const cachedRows = await prisma.translationCache.findMany({
      where: { hash: { in: allLookupHashes } },
    });
    const byHash = new Map(cachedRows.map((r) => [r.hash, r.zhText]));

    for (const item of allEntries) {
      let hit: string | undefined;
      for (const h of item.lookupHashes) {
        if (byHash.has(h)) {
          hit = byHash.get(h);
          break;
        }
      }
      if (hit) {
        translations[item.text] = hit;
        cacheHits += 1;
      } else {
        afterCache.push(item);
      }
    }
  }

  // Layer 2: Built-in UK/DE cross-border dictionary (0ms)
  const misses: Array<{
    text: string;
    lang: "en" | "de" | "auto";
    hash: string;
  }> = [];

  for (const item of afterCache) {
    const dictHit = lookupCrossBorderDictionary(item.text);
    if (dictHit) {
      translations[item.text] = dictHit;
      dictHits += 1;
      continue;
    }
    if (!needsChineseTranslation(item.text)) {
      translations[item.text] = item.text;
      continue;
    }
    misses.push({ text: item.text, lang: item.lang, hash: item.hash });
  }

  // Layer 3: Free keyless Google Translate gtx endpoint (batched + 200ms throttle -> save permanently)
  if (misses.length > 0) {
    provider = "free_google_gtx";
    const batchSize = 24;
    const toPersist: Array<{
      hash: string;
      sourceLang: string;
      sourceText: string;
      zhText: string;
    }> = [];

    for (let i = 0; i < misses.length; i += batchSize) {
      if (i > 0) await sleep(200);
      const chunk = misses.slice(i, i + batchSize);
      const translatedMap = await translateChunkWithFreeApi(chunk);

      for (const item of chunk) {
        const zh = translatedMap.get(item.text);
        if (zh) {
          translations[item.text] = zh;
          liveTranslated += 1;
          toPersist.push({
            hash: item.hash,
            sourceLang: item.lang,
            sourceText: item.text.slice(0, 400),
            zhText: zh.slice(0, 400),
          });
        }
      }
    }

    if (toPersist.length > 0) {
      await Promise.all(
        toPersist.map((row) =>
          prisma.translationCache
            .upsert({
              where: { hash: row.hash },
              update: { zhText: row.zhText },
              create: row,
            })
            .catch(() => {})
        )
      );
    }
  } else if (dictHits > 0 && cacheHits === 0) {
    provider = "builtin_dict";
  }

  return {
    translations,
    stats: {
      dictHits,
      cacheHits,
      liveTranslated,
      provider,
    },
  };
}
