import { prisma } from "./prisma";
import { fetchTextWithOptionalProxy } from "./proxy-fetch";
import { translateBatchServer } from "./translate-server";
import {
  evaluatePolicyDocument,
  type PolicyBulletinCard,
  type PolicyBulletinsResponse,
  type RawPolicyDocument,
} from "./policy-bulletins";

export const POLICY_BULLETINS_STORE_KEY = "POLICY_BULLETINS_STORE_V2";
export const POLICY_AUTO_FETCH_INTERVAL_MS = 12 * 60 * 60 * 1000; // Fixed 12h cycle
export const POLICY_RETENTION_WINDOW_MS = 30 * 24 * 60 * 60 * 1000; // 30 days policy memory

interface PersistedPolicyStore {
  lastFetchedAtMs: number;
  lastFetchedAt: string;
  documents: RawPolicyDocument[];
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
    const summary =
      extractTag(block, "summary") ||
      extractTag(block, "description") ||
      extractTag(block, "content");
    const dateStr =
      extractTag(block, "updated") ||
      extractTag(block, "published") ||
      extractTag(block, "pubDate") ||
      extractTag(block, "dc:date");

    let link = extractTag(block, "link");
    if (!link) {
      const hrefM = block.match(/<link[^>]+href="([^"]+)"/i);
      if (hrefM) link = hrefM[1];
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
      summary: summary.slice(0, 260),
      zhSummary: "",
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
      const title = String(r.title || "").trim();
      const desc = String(r.description || "").trim();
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
        summary: desc.slice(0, 260),
        zhSummary: "",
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
  nowMs = Date.now()
): Promise<PersistedPolicyStore> {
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
    // b) UK OPSS Product Safety Alerts & Recalls Atom (requested URL + live canonical fallback)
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
    // Existing UK DEFRA & Open Consultations + German Tagesschau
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
    byUrl.set(prev.url, prev);
  }
  for (const doc of relevantIncoming) {
    const prev = byUrl.get(doc.url);
    if (!prev) {
      byUrl.set(doc.url, doc);
    } else {
      byUrl.set(doc.url, {
        ...prev,
        title: doc.title,
        summary: doc.summary || prev.summary,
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

  const toTranslate: Array<{ text: string; lang: "en" | "de" }> = [];
  for (const doc of mergedDocs) {
    const lang = doc.site === "DE" ? ("de" as const) : ("en" as const);
    if (!doc.zhTitle && doc.title) toTranslate.push({ text: doc.title, lang });
    if (!doc.zhSummary && doc.summary) {
      toTranslate.push({ text: doc.summary.slice(0, 160), lang });
    }
  }

  if (toTranslate.length > 0) {
    try {
      const tr = await translateBatchServer(toTranslate, { maxItems: 130 });
      for (const doc of mergedDocs) {
        if (!doc.zhTitle && doc.title) {
          doc.zhTitle = tr.translations[doc.title] || doc.title;
        }
        if (!doc.zhSummary && doc.summary) {
          const key = doc.summary.slice(0, 160);
          doc.zhSummary = tr.translations[key] || doc.summary;
        }
      }
    } catch {
      // Keep original text if translator unavailable
    }
  }

  const nextStore: PersistedPolicyStore = {
    lastFetchedAtMs: nowMs,
    lastFetchedAt: formatDateTime(nowMs),
    documents: mergedDocs,
  };

  if (mergedDocs.length > 0) {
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
        nowMs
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
    counts: {
      total: cards.length,
      ukCount: cards.filter((c) => c.site === "UK").length,
      deCount: cards.filter((c) => c.site === "DE").length,
      recallCount: cards.filter((c) => c.category === "RECALL_VACUUM").length,
      testCount: cards.filter((c) => c.category === "AUTHORITATIVE_TEST").length,
      consultationCount: cards.filter((c) => Boolean(c.isConsultation)).length,
      energyCount: cards.filter((c) => c.category === "ENERGY_HEATING").length,
      ecoCount: cards.filter((c) => c.category === "ECO_RECYCLING").length,
      homeCount: cards.filter((c) => c.category === "HOME_SAFETY").length,
      taxCount: cards.filter((c) => c.category === "TAX_SUBSIDY").length,
    },
    items: cards,
  };
}
