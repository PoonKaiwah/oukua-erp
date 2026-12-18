import crypto from "node:crypto";
import { prisma } from "./prisma";
import { fetchTextWithOptionalProxy } from "./proxy-fetch";
import { translateBatchServer } from "./translate-server";
import { invokeConfiguredAiJson } from "./ai-forecast";
import { decodeHtmlEntities } from "./html-entities";
import {
  evaluatePolicyDocument,
  type PolicyBulletinCard,
  type PolicyBulletinsResponse,
  type RawPolicyDocument,
} from "./policy-bulletins";

export const POLICY_BULLETINS_STORE_KEY = "POLICY_BULLETINS_STORE_V3";
export const POLICY_AUTO_FETCH_INTERVAL_MS = 12 * 60 * 60 * 1000; // Fixed 12h cycle
export const POLICY_RETENTION_WINDOW_MS = 30 * 24 * 60 * 60 * 1000; // 30 days policy memory

interface PersistedPolicyStore {
  lastFetchedAtMs: number;
  lastFetchedAt: string;
  documents: RawPolicyDocument[];
  aiSummarized?: boolean;
}

const globalForPolicy = globalThis as unknown as {
  __erpPolicyInFlight?: Promise<PersistedPolicyStore>;
};

function formatDateTime(ms = Date.now()): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function extractRawTag(block: string, tag: string): string {
  const escaped = tag.replace(/:/g, "\\:");
  const m = block.match(
    new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i")
  );
  return m ? m[1] : "";
}

function extractTag(
  block: string,
  tag: string,
  opts?: { preserveNewlines?: boolean }
): string {
  const raw = extractRawTag(block, tag);
  return raw ? decodeHtmlEntities(raw, opts) : "";
}

/**
 * 提取 RSS / Atom 最完整的正文内容：
 * 按优先级依次检查 <content:encoded> -> <content> -> <summary> -> <description>，
 * 选取信息量最完整的解码正文（保留最多 2000 字符，严禁 80/260 字暴力截断）。
 */
function extractBestRssBody(block: string): string {
  const candidates = [
    extractTag(block, "content:encoded", { preserveNewlines: true }),
    extractTag(block, "content", { preserveNewlines: true }),
    extractTag(block, "summary", { preserveNewlines: true }),
    extractTag(block, "description", { preserveNewlines: true }),
  ].filter(Boolean);

  if (candidates.length === 0) return "";
  // Prefer the richest decoded text among the standard content tags
  let best = candidates[0];
  for (const c of candidates.slice(1)) {
    if (c.length > best.length + 25) {
      best = c;
    }
  }
  return best.slice(0, 2000).trim();
}

/**
 * Lightweight on-demand article body extraction for RSS items whose summary is < 120 chars.
 * Strict 5s timeout with fault-tolerant degradation so main pipeline is never blocked.
 */
async function fetchArticleExcerpt(
  url: string,
  site: "UK" | "DE"
): Promise<string> {
  try {
    const res = await fetchTextWithOptionalProxy(
      url,
      {
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "Accept-Language":
          site === "DE" ? "de-DE,de;q=0.9,en;q=0.7" : "en-GB,en;q=0.9",
      },
      5000
    );
    if (!res.ok || !res.text) return "";

    let html = res.text;
    const articleMatch =
      html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) ||
      html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
    if (articleMatch && articleMatch[1]) {
      html = articleMatch[1];
    }

    // Strip non-body chrome blocks before decoding
    html = html
      .replace(/<(script|style|noscript|nav|header|footer|aside|form|svg)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");

    const cleaned = decodeHtmlEntities(html, { preserveNewlines: true });
    if (cleaned.length < 40) return "";
    return cleaned.slice(0, 2000).trim();
  } catch {
    return "";
  }
}

async function enrichShortPolicyBodies(
  docs: RawPolicyDocument[]
): Promise<void> {
  const targets = docs
    .filter((d) => (d.summary || "").trim().length < 120 && !d.articleExcerpt && d.url)
    .slice(0, 20);

  if (targets.length === 0) return;

  const BATCH_SIZE = 5;
  for (let i = 0; i < targets.length; i += BATCH_SIZE) {
    const batch = targets.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map(async (doc) => {
        const excerpt = await fetchArticleExcerpt(doc.url, doc.site);
        if (excerpt) {
          doc.articleExcerpt = excerpt;
          if (!doc.summary || doc.summary.length < 120) {
            doc.summary = excerpt.slice(0, 1200);
          }
        }
      })
    );
  }
}

/**
 * Free zero-key German -> English title translation with permanent SQLite cache reuse.
 * Ensures DE items ALWAYS get a complete English title for `（德文原文 ｜ EN: 完整英文翻译）`.
 */
async function translateDeToEnBatch(
  titles: string[]
): Promise<Record<string, string>> {
  const unique = Array.from(
    new Set(titles.map((t) => decodeHtmlEntities(t).trim()).filter(Boolean))
  );
  if (unique.length === 0) return {};

  const out: Record<string, string> = {};
  const hashOf = (t: string) =>
    crypto.createHash("sha256").update(`de2en:${t}`).digest("hex");

  const hashes = unique.map(hashOf);
  try {
    const cached = await prisma.translationCache.findMany({
      where: { hash: { in: hashes } },
    });
    const byHash = new Map(cached.map((c) => [c.hash, c.zhText]));
    for (const t of unique) {
      const hit = byHash.get(hashOf(t));
      if (hit) out[t] = decodeHtmlEntities(hit);
    }
  } catch {
    // Non-fatal cache miss
  }

  const missing = unique.filter((t) => !out[t]).slice(0, 45);
  const toPersist: Array<{ hash: string; sourceText: string; enText: string }> = [];

  const BATCH_SIZE = 5;
  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    const chunk = missing.slice(i, i + BATCH_SIZE);
    await Promise.all(
      chunk.map(async (text) => {
        try {
          const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=de&tl=en&dt=t&q=${encodeURIComponent(
            text.slice(0, 600)
          )}`;
          const res = await fetchTextWithOptionalProxy(
            url,
            { Accept: "application/json,*/*" },
            4500
          );
          if (!res.ok || !res.text || res.text.trim().startsWith("<")) return;
          const parsed = JSON.parse(res.text) as unknown[];
          if (Array.isArray(parsed) && Array.isArray(parsed[0])) {
            const en = (parsed[0] as unknown[])
              .map((seg) => (Array.isArray(seg) ? String(seg[0] || "") : ""))
              .join("")
              .trim();
            if (en) {
              const cleanEn = decodeHtmlEntities(en);
              out[text] = cleanEn;
              toPersist.push({
                hash: hashOf(text),
                sourceText: text,
                enText: cleanEn,
              });
            }
          }
        } catch {
          // Graceful fallback if translator temporarily unavailable
        }
      })
    );
  }

  if (toPersist.length > 0) {
    await Promise.allSettled(
      toPersist.map((item) =>
        prisma.translationCache.upsert({
          where: { hash: item.hash },
          update: { zhText: item.enText },
          create: {
            hash: item.hash,
            sourceText: item.sourceText,
            sourceLang: "de->en",
            zhText: item.enText,
          },
        })
      )
    );
  }

  return out;
}

/**
 * Batch Gemini summarization & English title translation:
 * Produces `zhTitle`, `titleEn`, and `fullSummaryZh` (100-220 chars complete Chinese summary)
 * in batched JSON calls. Gracefully degrades to full decoded text + free translation when AI is unavailable.
 */
async function enrichPoliciesWithAiBatch(
  docs: RawPolicyDocument[],
  allowManualAi: boolean
): Promise<boolean> {
  const candidates = docs
    .filter((d) => !d.fullSummaryZh || (d.site === "DE" && !d.titleEn))
    .slice(0, 28);

  if (candidates.length === 0) return false;

  let anyAiSucceeded = false;
  const CHUNK_SIZE = 14;

  for (let start = 0; start < candidates.length; start += CHUNK_SIZE) {
    const chunk = candidates.slice(start, start + CHUNK_SIZE);
    const listText = chunk
      .map((doc, idx) => {
        const body = (doc.articleExcerpt || doc.summary || "").slice(0, 1200);
        return `[${idx}] (${doc.site} | ${doc.sourceName})
标题原文: ${doc.title}
正文/摘要原文: ${body || "(仅标题)"}`;
      })
      .join("\n\n");

    const prompt = `你是欧洲（英国 UK & 德国 DE）跨境电商产品合规与消费政策分析专家。
以下是官方政策公报、产品安全召回通报与德国权威测评原文列表：

${listText}

请为每一条同时生成以下 3 个字段：
1. "zhTitle"：准确、凝练、无乱码的中文标题；
2. "titleEn"：完整、准确的英文标题翻译（若原文是德文，请翻译为地道完整的英文，严禁截断；若原文已是英文，保留完整干净的英文标题）；
3. "fullSummaryZh"：完整的中文原文核心总结（100–220 字均可，不要强行压缩字数，严禁说到一半截断的残句）。请基于原文真实信息完整交代：① 涉及的具体品牌/产品/法规名称；② 核心安全缺陷、召回原因或政策新规要求；③ 原文提及的批次/保质期/生效时间与地区范围（原文未提及则不编造）；④ 官方处置建议或对消费者/卖家的直接影响。

严格返回纯 JSON 对象（不要任何 markdown 代码块或额外说明）：
{
  "items": [
    {
      "index": 0,
      "zhTitle": "中文标题",
      "titleEn": "Full accurate English title",
      "fullSummaryZh": "完整流畅的中文原文核心总结（100-220字，语句完整）"
    }
  ]
}`;

    const aiRes = await invokeConfiguredAiJson<{
      items?: Array<{
        index?: number;
        zhTitle?: string;
        titleEn?: string;
        fullSummaryZh?: string;
      }>;
    }>(prompt, {
      timeoutMs: 42000,
      taskProfile: "fast",
      featureName: "政策公报全文中文总结与英译",
      manualTrigger: allowManualAi,
    });

    if (!aiRes.ok || !Array.isArray(aiRes.data?.items)) {
      // Stop trying further chunks if AI is unconfigured / locked / rate-limited
      break;
    }

    anyAiSucceeded = true;
    for (const row of aiRes.data.items) {
      const idx = Number(row?.index);
      if (!Number.isInteger(idx) || idx < 0 || idx >= chunk.length) continue;
      const doc = chunk[idx];
      const zhTitle = decodeHtmlEntities(row?.zhTitle || "").trim();
      const titleEn = decodeHtmlEntities(row?.titleEn || "").trim();
      const fullSummaryZh = decodeHtmlEntities(row?.fullSummaryZh || "", {
        preserveNewlines: true,
      }).trim();

      if (zhTitle) doc.zhTitle = zhTitle;
      if (titleEn) {
        doc.titleEn = doc.site === "UK" ? doc.title : titleEn;
      } else if (doc.site === "UK") {
        doc.titleEn = doc.title;
      }
      if (fullSummaryZh) {
        doc.fullSummaryZh = fullSummaryZh;
        doc.zhSummary = fullSummaryZh;
      }
    }
  }

  return anyAiSucceeded;
}

/**
 * Generic resilient Atom / RSS parser supporting all UK & DE policy, recall, and test feeds.
 */
async function fetchXmlPolicyFeed(opts: {
  urls: string[];
  site: "UK" | "DE";
  sourceName: string;
  idPrefix: string;
  maxItems?: number;
  timeoutMs?: number;
  isOfficialRecallFeed?: boolean;
  isAuthoritativeTestFeed?: boolean;
  isConsumerCenterFeed?: boolean;
}): Promise<RawPolicyDocument[]> {
  let xmlText = "";
  for (const url of opts.urls) {
    try {
      const res = await fetchTextWithOptionalProxy(
        url,
        {
          Accept:
            "application/atom+xml, application/rss+xml, application/xml, text/xml, */*",
          "Accept-Language":
            opts.site === "DE" ? "de-DE,de;q=0.9" : "en-GB,en;q=0.9",
        },
        opts.timeoutMs ?? 12000
      );
      if (
        res.ok &&
        res.text &&
        (res.text.includes("<entry>") || res.text.includes("<item>"))
      ) {
        xmlText = res.text;
        break;
      }
    } catch {
      // Fault-tolerant degradation to next fallback URL or empty
    }
  }
  if (!xmlText) return [];

  const isAtom = xmlText.includes("<entry>") && !xmlText.includes("<item>");
  const blocks = isAtom
    ? xmlText.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || []
    : xmlText.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];

  const out: RawPolicyDocument[] = [];
  const limit = opts.maxItems ?? 12;

  for (const block of blocks.slice(0, limit)) {
    const title = extractTag(block, "title");
    const summary = extractBestRssBody(block);
    const dateStr =
      extractTag(block, "updated") ||
      extractTag(block, "published") ||
      extractTag(block, "pubDate") ||
      extractTag(block, "dc:date");

    let link = extractTag(block, "link");
    if (!link) {
      const hrefM = block.match(/<link[^>]+href="([^"]+)"/i);
      if (hrefM) link = decodeHtmlEntities(hrefM[1]);
    }
    if (!title || !link) continue;

    const fullUrl = link.startsWith("http")
      ? link
      : opts.site === "UK"
      ? `https://www.gov.uk${link}`
      : link;

    const ts = dateStr ? Date.parse(dateStr) : Date.now();
    const publishedAtMs = Number.isFinite(ts) ? ts : Date.now();

    out.push({
      id: `${opts.idPrefix}-${fullUrl}`,
      site: opts.site,
      sourceName: opts.sourceName,
      title,
      zhTitle: "",
      titleEn: opts.site === "UK" ? title : "",
      summary,
      zhSummary: "",
      fullSummaryZh: "",
      url: fullUrl,
      publishedAtMs,
      publishedAtLabel: formatDateTime(publishedAtMs),
      isOfficialRecallFeed: opts.isOfficialRecallFeed,
      isAuthoritativeTestFeed: opts.isAuthoritativeTestFeed,
      isConsumerCenterFeed: opts.isConsumerCenterFeed,
    });
  }

  return out;
}

/**
 * UK Government Search API (for DEFRA, DESNZ, and Open Consultations)
 */
async function fetchGovUkSearchPolicies(
  orgSlug: string,
  sourceLabel: string,
  opts?: { docType?: string; isConsultation?: boolean }
): Promise<RawPolicyDocument[]> {
  try {
    const params = new URLSearchParams({
      count: "14",
      order: "-public_timestamp",
    });
    if (orgSlug) params.set("filter_organisations", orgSlug);
    if (opts?.docType) {
      params.set("filter_content_store_document_type", opts.docType);
    }
    const url = `https://www.gov.uk/api/search.json?${params.toString()}`;
    const res = await fetchTextWithOptionalProxy(
      url,
      { Accept: "application/json" },
      12000
    );
    if (!res.ok || !res.text) return [];

    const parsed = JSON.parse(res.text) as {
      results?: Array<{
        title?: string;
        description?: string;
        link?: string;
        public_timestamp?: string;
      }>;
    };
    const out: RawPolicyDocument[] = [];
    for (const r of parsed.results || []) {
      const title = decodeHtmlEntities(r.title || "");
      const desc = decodeHtmlEntities(r.description || "", {
        preserveNewlines: true,
      });
      const link = String(r.link || "").trim();
      if (!title || !link) continue;
      const fullUrl = link.startsWith("http")
        ? link
        : `https://www.gov.uk${link}`;
      const ts = r.public_timestamp ? Date.parse(r.public_timestamp) : Date.now();
      const publishedAtMs = Number.isFinite(ts) ? ts : Date.now();

      out.push({
        id: `uk-gov-${opts?.isConsultation ? "cons-" : ""}${fullUrl}`,
        site: "UK",
        sourceName: sourceLabel,
        title,
        zhTitle: "",
        titleEn: title,
        summary: desc.slice(0, 2000),
        zhSummary: "",
        fullSummaryZh: "",
        url: fullUrl,
        publishedAtMs,
        publishedAtLabel: formatDateTime(publishedAtMs),
        isOfficialRecallFeed: false,
        isConsultation: Boolean(opts?.isConsultation),
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function readPolicyStore(): Promise<PersistedPolicyStore | null> {
  try {
    const row = await prisma.appSetting.findUnique({
      where: { key: POLICY_BULLETINS_STORE_KEY },
    });
    if (!row?.value) return null;
    const parsed = JSON.parse(row.value) as PersistedPolicyStore;
    if (
      typeof parsed.lastFetchedAtMs === "number" &&
      Array.isArray(parsed.documents)
    ) {
      return parsed;
    }
  } catch {
    // Ignore parse error
  }
  return null;
}

async function writePolicyStore(store: PersistedPolicyStore): Promise<void> {
  try {
    await prisma.appSetting.upsert({
      where: { key: POLICY_BULLETINS_STORE_KEY },
      update: { value: JSON.stringify(store) },
      create: {
        key: POLICY_BULLETINS_STORE_KEY,
        value: JSON.stringify(store),
      },
    });
  } catch {
    // Ignore DB write error
  }
}

async function performLivePolicyFetchAndMerge(
  existing: PersistedPolicyStore | null,
  nowMs = Date.now(),
  opts?: { forceRefresh?: boolean }
): Promise<PersistedPolicyStore> {
  const forceRefresh = Boolean(opts?.forceRefresh);

  const settled = await Promise.allSettled([
    // a) UK DESNZ Atom (Energy & Heating regulations/subsidies)
    fetchXmlPolicyFeed({
      urls: [
        "https://www.gov.uk/government/organisations/department-for-energy-security-and-net-zero.atom",
      ],
      site: "UK",
      sourceName: "英国能源与净零部官方 Atom (DESNZ)",
      idPrefix: "uk-desnz-atom",
      maxItems: 12,
    }),
    // b) UK OPSS Product Safety Alerts & Recalls Atom
    fetchXmlPolicyFeed({
      urls: [
        "https://www.gov.uk/product-safety-alerts-reports-and-recalls.atom",
        "https://www.gov.uk/product-safety-alerts-reports-recalls.atom",
      ],
      site: "UK",
      sourceName: "英国 OPSS 官方产品安全与召回公报",
      idPrefix: "uk-opss",
      maxItems: 12,
      isOfficialRecallFeed: true,
    }),
    // c) Germany Produktwarnung Official / Consumer Product Recall Feed
    fetchXmlPolicyFeed({
      urls: ["https://www.produktwarnung.eu/feed"],
      site: "DE",
      sourceName: "德国产品安全召回门户 (produktwarnung.eu)",
      idPrefix: "de-pw",
      maxItems: 10,
      isOfficialRecallFeed: true,
    }),
    // d) Germany Stiftung Warentest (test.de) Authoritative Consumer Tests
    fetchXmlPolicyFeed({
      urls: ["https://www.test.de/rss/alles/"],
      site: "DE",
      sourceName: "德国权威测评 Stiftung Warentest (test.de)",
      idPrefix: "de-testde",
      maxItems: 20,
      timeoutMs: 16000,
      isAuthoritativeTestFeed: true,
    }),
    // e) Germany vzbv Federal Consumer Centre (Energy / Digital / Health / Mobility)
    fetchXmlPolicyFeed({
      urls: ["https://www.vzbv.de/taxonomy/term/11/rss.xml"],
      site: "DE",
      sourceName: "德国联邦消费者中心 vzbv · 能源环保",
      idPrefix: "de-vzbv-11",
      maxItems: 6,
      isConsumerCenterFeed: true,
    }),
    fetchXmlPolicyFeed({
      urls: ["https://www.vzbv.de/taxonomy/term/24/rss.xml"],
      site: "DE",
      sourceName: "德国联邦消费者中心 vzbv · 数字生活",
      idPrefix: "de-vzbv-24",
      maxItems: 6,
      isConsumerCenterFeed: true,
    }),
    fetchXmlPolicyFeed({
      urls: ["https://www.vzbv.de/taxonomy/term/5/rss.xml"],
      site: "DE",
      sourceName: "德国联邦消费者中心 vzbv · 健康消费",
      idPrefix: "de-vzbv-5",
      maxItems: 6,
      isConsumerCenterFeed: true,
    }),
    fetchXmlPolicyFeed({
      urls: ["https://www.vzbv.de/taxonomy/term/8/rss.xml"],
      site: "DE",
      sourceName: "德国联邦消费者中心 vzbv · 出行交通",
      idPrefix: "de-vzbv-8",
      maxItems: 6,
      isConsumerCenterFeed: true,
    }),
    // UK DEFRA & Open Consultations + German Tagesschau
    fetchGovUkSearchPolicies(
      "department-for-environment-food-rural-affairs",
      "英国环境与农村事务部 (DEFRA)"
    ),
    fetchGovUkSearchPolicies(
      "department-for-environment-food-rural-affairs",
      "英国环境/包装征求意见稿 · 超前 3-12 月",
      { docType: "open_consultation", isConsultation: true }
    ),
    fetchGovUkSearchPolicies(
      "department-for-business-and-trade",
      "英国商业贸易部商品标准征求意见 · 超前 3-12 月",
      { docType: "open_consultation", isConsultation: true }
    ),
    fetchXmlPolicyFeed({
      urls: ["https://www.tagesschau.de/wirtschaft/verbraucher/index~rss2.xml"],
      site: "DE",
      sourceName: "德国消费权益与经济政策 (Tagesschau)",
      idPrefix: "de-tag-cons",
      maxItems: 10,
    }),
  ]);

  const rawIncoming: RawPolicyDocument[] = [];
  for (const r of settled) {
    if (r.status === "fulfilled" && Array.isArray(r.value)) {
      rawIncoming.push(...r.value);
    }
  }

  const relevantIncoming = rawIncoming.filter(
    (doc) => evaluatePolicyDocument(doc) !== null
  );

  if (relevantIncoming.length === 0 && existing && existing.documents.length > 0) {
    return {
      ...existing,
      documents: existing.documents.filter(
        (d) => nowMs - d.publishedAtMs <= POLICY_RETENTION_WINDOW_MS
      ),
    };
  }

  const byUrl = new Map<string, RawPolicyDocument>();
  for (const prev of existing?.documents ?? []) {
    if (nowMs - prev.publishedAtMs > POLICY_RETENTION_WINDOW_MS) continue;
    if (evaluatePolicyDocument(prev) === null) continue;
    const cleanedPrev: RawPolicyDocument = {
      ...prev,
      title: decodeHtmlEntities(prev.title),
      zhTitle: forceRefresh ? "" : decodeHtmlEntities(prev.zhTitle || ""),
      titleEn: forceRefresh
        ? prev.site === "UK"
          ? decodeHtmlEntities(prev.title)
          : ""
        : decodeHtmlEntities(prev.titleEn || ""),
      summary: decodeHtmlEntities(prev.summary || "", { preserveNewlines: true }),
      zhSummary: forceRefresh
        ? ""
        : decodeHtmlEntities(prev.zhSummary || "", { preserveNewlines: true }),
      fullSummaryZh: forceRefresh
        ? ""
        : decodeHtmlEntities(prev.fullSummaryZh || "", { preserveNewlines: true }),
    };
    byUrl.set(cleanedPrev.url, cleanedPrev);
  }

  for (const doc of relevantIncoming) {
    const prev = byUrl.get(doc.url);
    if (!prev || forceRefresh) {
      byUrl.set(doc.url, {
        ...doc,
        publishedAtMs: prev
          ? Math.max(prev.publishedAtMs, doc.publishedAtMs)
          : doc.publishedAtMs,
        publishedAtLabel: formatDateTime(
          prev ? Math.max(prev.publishedAtMs, doc.publishedAtMs) : doc.publishedAtMs
        ),
        isOfficialRecallFeed: doc.isOfficialRecallFeed || prev?.isOfficialRecallFeed,
        isAuthoritativeTestFeed:
          doc.isAuthoritativeTestFeed || prev?.isAuthoritativeTestFeed,
        isConsumerCenterFeed: doc.isConsumerCenterFeed || prev?.isConsumerCenterFeed,
      });
    } else {
      const richerSummary =
        doc.summary.length > (prev.summary || "").length
          ? doc.summary
          : prev.summary;
      byUrl.set(doc.url, {
        ...prev,
        title: doc.title,
        titleEn:
          doc.site === "UK"
            ? doc.title
            : prev.titleEn || doc.titleEn || "",
        summary: richerSummary,
        isOfficialRecallFeed: doc.isOfficialRecallFeed || prev.isOfficialRecallFeed,
        isAuthoritativeTestFeed:
          doc.isAuthoritativeTestFeed || prev.isAuthoritativeTestFeed,
        isConsumerCenterFeed: doc.isConsumerCenterFeed || prev.isConsumerCenterFeed,
        publishedAtMs: Math.max(prev.publishedAtMs, doc.publishedAtMs),
        publishedAtLabel: formatDateTime(
          Math.max(prev.publishedAtMs, doc.publishedAtMs)
        ),
      });
    }
  }

  const mergedDocs = Array.from(byUrl.values())
    .sort((a, b) => b.publishedAtMs - a.publishedAtMs)
    .slice(0, 75);

  // Step 1: Lightweight on-demand full article excerpt for short RSS summaries (< 120 chars)
  await enrichShortPolicyBodies(mergedDocs);

  // Step 2: Batch Gemini summarization + English title translation (gracefully skips if unconfigured or locked)
  const aiSummarized = await enrichPoliciesWithAiBatch(mergedDocs, forceRefresh);

  // Step 3: Free zero-key fallback translation for any remaining untranslated titles & FULL summaries (no 160-char slice!)
  const toTranslateZh: Array<{ text: string; lang: "en" | "de" }> = [];
  const deTitlesNeedingEn: string[] = [];

  for (const doc of mergedDocs) {
    const lang = doc.site === "DE" ? ("de" as const) : ("en" as const);
    if (doc.site === "UK" && !doc.titleEn) {
      doc.titleEn = doc.title;
    }
    if (doc.site === "DE" && !doc.titleEn && doc.title) {
      deTitlesNeedingEn.push(doc.title);
    }
    if (!doc.zhTitle && doc.title) {
      toTranslateZh.push({ text: doc.title, lang });
    }
    const fullSrcSummary = (doc.summary || "").slice(0, 1200).trim();
    if (!doc.fullSummaryZh && !doc.zhSummary && fullSrcSummary) {
      toTranslateZh.push({ text: fullSrcSummary, lang });
    }
  }

  const [zhRes, deToEnMap] = await Promise.all([
    toTranslateZh.length > 0
      ? translateBatchServer(toTranslateZh, { maxItems: 140 }).catch(() => null)
      : Promise.resolve(null),
    deTitlesNeedingEn.length > 0
      ? translateDeToEnBatch(deTitlesNeedingEn).catch(
          (): Record<string, string> => ({})
        )
      : Promise.resolve({} as Record<string, string>),
  ]);

  for (const doc of mergedDocs) {
    if (doc.site === "DE" && !doc.titleEn && deToEnMap[doc.title]) {
      doc.titleEn = decodeHtmlEntities(deToEnMap[doc.title]);
    }
    if (zhRes) {
      if (!doc.zhTitle && doc.title) {
        doc.zhTitle = decodeHtmlEntities(zhRes.translations[doc.title] || doc.title);
      }
      const fullSrcSummary = (doc.summary || "").slice(0, 1200).trim();
      if (!doc.fullSummaryZh && !doc.zhSummary && fullSrcSummary) {
        const translatedFull = decodeHtmlEntities(
          zhRes.translations[fullSrcSummary] || fullSrcSummary,
          { preserveNewlines: true }
        );
        doc.zhSummary = translatedFull;
        doc.fullSummaryZh = translatedFull;
      }
    }
    if (!doc.fullSummaryZh && doc.zhSummary) {
      doc.fullSummaryZh = doc.zhSummary;
    }
  }

  // Strip temporary raw articleExcerpt before saving to keep SQLite payload compact
  const docsToPersist: RawPolicyDocument[] = mergedDocs.map(
    ({ articleExcerpt: _ae, ...rest }) => {
      void _ae;
      return rest;
    }
  );

  const nextStore: PersistedPolicyStore = {
    lastFetchedAtMs: nowMs,
    lastFetchedAt: formatDateTime(nowMs),
    documents: docsToPersist,
    aiSummarized,
  };

  if (docsToPersist.length > 0) {
    await writePolicyStore(nextStore);
  }

  return nextStore;
}

export async function getPolicyBulletinsFeed(opts?: {
  forceRefresh?: boolean;
  nowMs?: number;
}): Promise<PolicyBulletinsResponse> {
  const nowMs = opts?.nowMs ?? Date.now();
  const forceRefresh = Boolean(opts?.forceRefresh);

  let store = await readPolicyStore();
  const isFirstEmpty = !store || store.documents.length === 0;
  const isDue12h =
    !store || nowMs - store.lastFetchedAtMs >= POLICY_AUTO_FETCH_INTERVAL_MS;

  let autoRefreshedNow = false;
  let freshness: "live" | "cache" | "empty" = "cache";

  if (forceRefresh || isFirstEmpty || isDue12h) {
    if (!globalForPolicy.__erpPolicyInFlight) {
      globalForPolicy.__erpPolicyInFlight = performLivePolicyFetchAndMerge(
        store,
        nowMs,
        { forceRefresh }
      ).finally(() => {
        globalForPolicy.__erpPolicyInFlight = undefined;
      });
    }
    store = await globalForPolicy.__erpPolicyInFlight;
    if (store.documents.length > 0 && store.lastFetchedAtMs === nowMs) {
      freshness = "live";
      autoRefreshedNow = true;
    } else if (store.documents.length === 0) {
      freshness = "empty";
    }
  }

  const cards: PolicyBulletinCard[] = [];
  for (const doc of store?.documents ?? []) {
    if (nowMs - doc.publishedAtMs > POLICY_RETENTION_WINDOW_MS) continue;
    const evaluated = evaluatePolicyDocument(doc);
    if (evaluated) cards.push(evaluated);
  }

  cards.sort((a, b) => {
    const scoreDiff = b.relevanceScore - a.relevanceScore;
    if (Math.abs(scoreDiff) >= 5) return scoreDiff;
    return b.publishedAtMs - a.publishedAtMs;
  });

  if (cards.length === 0) {
    freshness = "empty";
  }

  const lastFetchedAtMs = store?.lastFetchedAtMs || nowMs;
  const nextAutoFetchAtMs = lastFetchedAtMs + POLICY_AUTO_FETCH_INTERVAL_MS;

  return {
    lastFetchedAtMs,
    lastFetchedAt: store?.lastFetchedAt || formatDateTime(lastFetchedAtMs),
    nextAutoFetchAtMs,
    nextAutoFetchAt: formatDateTime(nextAutoFetchAtMs),
    msUntilNextAutoFetch: Math.max(0, nextAutoFetchAtMs - nowMs),
    dataFreshness: freshness,
    autoRefreshedNow,
    aiSummarized: Boolean(store?.aiSummarized),
    counts: {
      total: cards.length,
      ukCount: cards.filter((c) => c.site === "UK").length,
      deCount: cards.filter((c) => c.site === "DE").length,
      recallCount: cards.filter((c) => c.category === "RECALL_VACUUM").length,
      testCount: cards.filter((c) => c.category === "AUTHORITATIVE_TEST").length,
      consultationCount: cards.filter((c) => c.isConsultation).length,
      energyCount: cards.filter((c) => c.category === "ENERGY_HEATING").length,
      ecoCount: cards.filter((c) => c.category === "ECO_RECYCLING").length,
      homeCount: cards.filter((c) => c.category === "HOME_SAFETY").length,
      taxCount: cards.filter((c) => c.category === "TAX_SUBSIDY").length,
    },
    items: cards,
  };
}
