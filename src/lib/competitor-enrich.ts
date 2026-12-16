import { prisma } from "@/lib/prisma";
import { getAmazonSizeTier, resolveAmazonSizeTierLabel } from "@/lib/fba-size-tier";
import { serializeResearch } from "@/lib/research-serializer";
import { buildEvaluationSummaryDbFields } from "@/lib/seed-data";
import { normalizeCompetitorSite } from "@/lib/competitor-utils";
import { resolveLaunchDateAndDays } from "@/lib/listing-date-utils";
import { classifyMarketItemCycle } from "@/lib/market-analyzer";
import { translateBatchServer } from "@/lib/translate-server";
import { fetchLocalAmazonDetails } from "@/lib/local-scrapers";
import type { CompetitorInput } from "@/lib/evaluation";

interface SearchApiProductSpec {
  name?: string;
  value?: string;
}

interface SearchApiAmazonProductResponse {
  product?: {
    asin?: string;
    title?: string;
    brand?: string;
    brand_store?: { name?: string };
    rating?: number | string;
    reviews?: number | string;
    bought_past_month?: string | number;
    main_image?: { link?: string } | string;
    images?: Array<{ link?: string } | string>;
    buybox?: {
      price?: { value?: number; raw?: string };
      fulfillment?: { is_sold_by_amazon?: boolean };
    };
    specifications?: SearchApiProductSpec[];
    attributes?: SearchApiProductSpec[];
    categories?: Array<{ name?: string }>;
    bestsellers_rank?: Array<{ category?: string; rank?: number }>;
    feature_bullets?: string[];
    date_first_available?: string;
    other_sellers?: Array<unknown>;
  };
  error?: string;
}

export function extractAsinAndSite(
  rawInput: string,
  fallbackSite: "UK" | "DE"
): { asin: string | null; site: "UK" | "DE" } {
  const input = rawInput.trim();
  let site: "UK" | "DE" = fallbackSite;
  if (/amazon\.de/i.test(input)) site = "DE";
  else if (/amazon\.co\.uk/i.test(input)) site = "UK";

  const dpMatch = input.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
  if (dpMatch) {
    return { asin: dpMatch[1].toUpperCase(), site };
  }
  const exactMatch = input.match(/\b(B0[A-Z0-9]{8}|[A-Z0-9]{10})\b/i);
  if (exactMatch) {
    return { asin: exactMatch[1].toUpperCase(), site };
  }
  return { asin: null, site };
}

function decodeHtml(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseLocalizedNumber(raw: string, isGerman: boolean): number {
  const cleaned = raw.replace(/[£€\s]/g, "").trim();
  if (!cleaned) return 0;
  if (isGerman) {
    const normalized = cleaned.replace(/\./g, "").replace(",", ".");
    const n = Number(normalized);
    return Number.isFinite(n) ? n : 0;
  }
  const normalized = cleaned.replace(/,/g, "");
  const n = Number(normalized);
  return Number.isFinite(n) ? n : 0;
}

function parseMonthlySalesText(text: string): number {
  if (!text) return 0;
  const ukMatch = text.match(/(\d+(?:[.,]\d+)?)\s*([KM])?\+?\s*bought/i);
  if (ukMatch) {
    const base = Number(ukMatch[1].replace(",", "."));
    const unit = (ukMatch[2] || "").toUpperCase();
    if (unit === "K") return Math.round(base * 1000);
    if (unit === "M") return Math.round(base * 1_000_000);
    return Math.round(base);
  }
  const deMatch = text.match(
    /(\d+(?:[.,]\d+)?)\s*(Tsd\.?|K)?\+?\s*Mal im letzten Monat/i
  );
  if (deMatch) {
    const rawNum = deMatch[1];
    const hasUnit = Boolean(deMatch[2]);
    const base = hasUnit
      ? Number(rawNum.replace(",", "."))
      : Number(rawNum.replace(/\./g, "").replace(",", "."));
    return hasUnit ? Math.round(base * 1000) : Math.round(base);
  }
  const simpleK = text.match(/^(\d+(?:[.,]\d+)?)\s*k\+?$/i);
  if (simpleK) {
    return Math.round(Number(simpleK[1].replace(",", ".")) * 1000);
  }
  const simpleNum = text.match(/^(\d+)\+?$/);
  if (simpleNum) {
    return Number(simpleNum[1]);
  }
  return 0;
}

function parseWeightToGrams(raw: string): number {
  const s = String(raw || "").trim();
  if (!s) return 0;
  const m = s.match(
    /(\d+(?:[.,]\d+)?)\s*(kg|kilograms?|kilogramm|g|grams?|gramm|pounds?|lbs?|ounces?|oz)\b/i
  );
  if (!m) return 0;
  const val = Number.parseFloat(m[1].replace(",", "."));
  if (!Number.isFinite(val) || val <= 0) return 0;
  const unit = m[2].toLowerCase();
  if (unit.startsWith("kg") || unit.startsWith("kilo")) {
    return Math.round(val * 1000);
  }
  if (unit.startsWith("lb") || unit.startsWith("pound")) {
    return Math.round(val * 453.59);
  }
  if (unit.startsWith("oz") || unit.startsWith("ounce")) {
    return Math.round(val * 28.35);
  }
  return Math.round(val);
}

function parseDimensionsToCm(raw: string): {
  lengthCm: number;
  widthCm: number;
  heightCm: number;
} {
  const s = String(raw || "").trim();
  if (!s) return { lengthCm: 0, widthCm: 0, heightCm: 0 };

  const numUnit =
    /(\d+(?:[.,]\d+)?)\s*(?:[a-zA-Z]{0,3})\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(?:[a-zA-Z]{0,3})\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(?:[a-zA-Z]{0,3})?\s*(cm|centimetres?|centimeters?|zentimeter|mm|millimetres?|millimeters?|inches?|inch|in\b|zoll|m\b)?/i;
  const m = s.match(numUnit);
  if (!m) return { lengthCm: 0, widthCm: 0, heightCm: 0 };

  const a = Number.parseFloat(m[1].replace(",", "."));
  const b = Number.parseFloat(m[2].replace(",", "."));
  const c = Number.parseFloat(m[3].replace(",", "."));
  if (![a, b, c].every((n) => Number.isFinite(n) && n > 0)) {
    return { lengthCm: 0, widthCm: 0, heightCm: 0 };
  }

  const unit = (
    m[4] ||
    (/\b(inches?|in|zoll)\b/i.test(s)
      ? "in"
      : /\bmm\b/i.test(s)
      ? "mm"
      : "cm")
  ).toLowerCase();
  const factor =
    unit.startsWith("in") || unit === "zoll"
      ? 2.54
      : unit.startsWith("mm") || unit.startsWith("milli")
      ? 0.1
      : unit === "m"
      ? 100
      : 1;

  return {
    lengthCm: Math.round(a * factor * 10) / 10,
    widthCm: Math.round(b * factor * 10) / 10,
    heightCm: Math.round(c * factor * 10) / 10,
  };
}

function parseDateFirstAvailable(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";

  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  const monthMap: Record<string, number> = {
    jan: 1, january: 1, januar: 1,
    feb: 2, february: 2, februar: 2,
    mar: 3, march: 3, märz: 3, maerz: 3, mär: 3,
    apr: 4, april: 4,
    may: 5, mai: 5,
    jun: 6, june: 6, juni: 6,
    jul: 7, july: 7, juli: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10, okt: 10, oktober: 10,
    nov: 11, november: 11,
    dec: 12, december: 12, dez: 12, dezember: 12,
  };

  const dmy = s.match(/(\d{1,2})\.?\s+([A-Za-zÄÖÜäöüß]+)\.?,?\s+(\d{4})/);
  if (dmy) {
    const day = Number(dmy[1]);
    const mon = monthMap[dmy[2].toLowerCase()];
    const year = Number(dmy[3]);
    if (mon && day >= 1 && day <= 31 && year >= 2000 && year <= 2035) {
      return `${year}-${String(mon).padStart(2, "0")}-${String(day).padStart(
        2,
        "0"
      )}`;
    }
  }

  const mdy = s.match(/([A-Za-zÄÖÜäöüß]+)\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (mdy) {
    const mon = monthMap[mdy[1].toLowerCase()];
    const day = Number(mdy[2]);
    const year = Number(mdy[3]);
    if (mon && day >= 1 && day <= 31 && year >= 2000 && year <= 2035) {
      return `${year}-${String(mon).padStart(2, "0")}-${String(day).padStart(
        2,
        "0"
      )}`;
    }
  }

  const numDate = s.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (numDate) {
    const day = Number(numDate[1]);
    const mon = Number(numDate[2]);
    const year = Number(numDate[3]);
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(mon).padStart(2, "0")}-${String(day).padStart(
        2,
        "0"
      )}`;
    }
  }

  const parsedMs = Date.parse(s);
  if (!Number.isNaN(parsedMs)) {
    return new Date(parsedMs).toISOString().slice(0, 10);
  }
  return "";
}

function parseSearchApiProduct(
  data: SearchApiAmazonProductResponse,
  site: "UK" | "DE",
  asin: string
): CompetitorInput | null {
  const prod = data.product;
  if (!prod) return null;

  const isDe = site === "DE";
  const currency = isDe ? "EUR" : "GBP";
  const specs: SearchApiProductSpec[] = [
    ...(Array.isArray(prod.specifications) ? prod.specifications : []),
    ...(Array.isArray(prod.attributes) ? prod.attributes : []),
  ];

  const findSpec = (pattern: RegExp): string => {
    for (const sp of specs) {
      if (sp.name && pattern.test(sp.name) && sp.value) {
        return String(sp.value).trim();
      }
    }
    return "";
  };

  const title = String(prod.title || "").trim();
  let brand =
    findSpec(/^(brand|brand name|marke|hersteller|manufacturer)$/i) ||
    String(prod.brand || prod.brand_store?.name || "").trim();
  brand = brand
    .replace(/^(Visit the|Brand:|Marke:|Besuche den)\s*/i, "")
    .replace(/(\s*Store|-Store)$/i, "")
    .trim();
  if (!brand && title) {
    brand = title.split(/[\s\-|,]+/)[0] || "未知品牌";
  }

  const price =
    typeof prod.buybox?.price?.value === "number" && prod.buybox.price.value > 0
      ? Math.round(prod.buybox.price.value * 100) / 100
      : prod.buybox?.price?.raw
      ? parseLocalizedNumber(prod.buybox.price.raw, isDe)
      : 0;

  const rating = Math.min(
    5,
    Math.max(0, Number(String(prod.rating ?? "0").replace(",", ".")) || 0)
  );
  const reviewsCount = Math.max(
    0,
    Math.round(Number(String(prod.reviews ?? "0").replace(/[^\d]/g, "")) || 0)
  );

  let monthlySales = parseMonthlySalesText(String(prod.bought_past_month ?? ""));
  if (monthlySales === 0 && reviewsCount > 0) {
    monthlySales = Math.max(30, Math.min(1200, Math.round(reviewsCount * 0.45)));
  }

  const mainImgObj = prod.main_image;
  const imageUrl =
    typeof mainImgObj === "string"
      ? mainImgObj
      : mainImgObj?.link ||
        (typeof prod.images?.[0] === "string"
          ? prod.images[0]
          : prod.images?.[0]?.link) ||
        "";

  const pkgWeightRaw = findSpec(/package\s*weight|paketgewicht|versandgewicht/i);
  const itemWeightRaw = findSpec(
    /item\s*weight|product\s*weight|artikelgewicht|gewicht|weight/i
  );
  const weightG =
    parseWeightToGrams(pkgWeightRaw) || parseWeightToGrams(itemWeightRaw);

  const pkgDimRaw = findSpec(/package\s*dimensions|verpackungsabmessungen/i);
  const itemDimRaw = findSpec(
    /product\s*dimensions|item\s*dimensions|produktabmessungen|abmessungen|dimensions/i
  );
  const dims =
    parseDimensionsToCm(pkgDimRaw).lengthCm > 0
      ? parseDimensionsToCm(pkgDimRaw)
      : parseDimensionsToCm(itemDimRaw);

  const dateRaw =
    prod.date_first_available ||
    findSpec(
      /date\s*first\s*available|im\s*angebot\s*von\s*amazon|erscheinungsdatum|first\s*available/i
    );
  const listingDate = parseDateFirstAvailable(dateRaw);
  const dateInfo = resolveLaunchDateAndDays({ listingDate });

  const sellersCount = Array.isArray(prod.other_sellers)
    ? Math.max(1, prod.other_sellers.length + 1)
    : 1;

  // Subcategory & BSR rank
  const bsrList = Array.isArray(prod.bestsellers_rank)
    ? prod.bestsellers_rank
    : [];
  const leafBsr = bsrList[bsrList.length - 1] || bsrList[0];
  const catList = Array.isArray(prod.categories) ? prod.categories : [];
  const subCategory = String(
    leafBsr?.category || catList[catList.length - 1]?.name || ""
  )
    .trim()
    .slice(0, 160);
  const bsrRank =
    leafBsr?.rank && Number(leafBsr.rank) > 0 ? Math.round(Number(leafBsr.rank)) : null;

  const bulletPoints = Array.isArray(prod.feature_bullets)
    ? prod.feature_bullets.filter(Boolean).join("\n").slice(0, 2800)
    : "";

  const techSpecs = specs
    .slice(0, 24)
    .filter((s) => s.name && s.value)
    .map((s) => `${s.name}: ${s.value}`)
    .join(" | ")
    .slice(0, 2800);

  // Unified UK/DE Amazon size tier & estimated FBA fee
  const tierInfo = getAmazonSizeTier(
    site,
    dims.lengthCm,
    dims.widthCm,
    dims.heightCm,
    weightG
  );
  const fbaFee = tierInfo?.estimatedFbaFee ?? 0;
  const sizeTier = tierInfo?.tierLabel ?? "";

  const cycle = classifyMarketItemCycle(title, "", subCategory);

  return {
    site,
    asin,
    brand: brand || "未知品牌",
    title: title || `${brand || site} ${asin}`,
    imageUrl,
    price,
    currency,
    monthlySales,
    reviewsCount,
    rating,
    sellersCount,
    fbaFee,
    weightG,
    lengthCm: dims.lengthCm,
    widthCm: dims.widthCm,
    heightCm: dims.heightCm,
    sizeTier,
    listingDate: dateInfo.listingDate,
    daysSinceLaunch: dateInfo.daysSinceLaunch,
    subCategory,
    bsrRank,
    cycleType: cycle.cycleType,
    cycleBadge: cycle.cycleBadge,
    bulletPoints,
    techSpecs,
  };
}

/**
 * Non-destructive smart merge & persistence by composite key (researchId + site + asin).
 * - Dynamic metrics (price, rating, reviewsCount, sellersCount, monthlySales): update with latest valid value
 * - Static archive fields (listingDate, daysSinceLaunch, weightG, dims, fbaFee, sizeTier, subCategory, bsrRank, bulletPoints, techSpecs):
 *   ONLY overwrite when incoming has valid non-empty/positive value; never wipe existing values with blanks!
 * - Always recomputes `sizeTier` via `getAmazonSizeTier` and `daysSinceLaunch` via `resolveLaunchDateAndDays` on merged fields.
 */
export async function persistEnrichedCompetitor(
  researchId: string,
  comp: CompetitorInput,
  options?: { competitorId?: string }
): Promise<{ competitor: CompetitorInput; competitors: CompetitorInput[] } | null> {
  const research = await prisma.productResearch.findUnique({
    where: { id: researchId },
    include: { competitors: true, product: true },
  });
  if (!research) return null;

  const now = new Date();
  const site: "UK" | "DE" = normalizeCompetitorSite(comp.site, comp.currency);
  const currency = site === "DE" ? "EUR" : "GBP";
  const asin = comp.asin.toUpperCase();

  const existing =
    (options?.competitorId
      ? research.competitors.find((c) => c.id === options.competitorId)
      : null) ||
    research.competitors.find(
      (c) =>
        normalizeCompetitorSite(c.site, c.currency) === site &&
        c.asin.toUpperCase() === asin
    );

  // Merge static physical dims/weight non-destructively
  const mergedWeightG =
    comp.weightG > 0 ? comp.weightG : existing?.weightG ?? 0;
  const mergedLengthCm =
    comp.lengthCm > 0 ? comp.lengthCm : existing?.lengthCm ?? 0;
  const mergedWidthCm =
    comp.widthCm > 0 ? comp.widthCm : existing?.widthCm ?? 0;
  const mergedHeightCm =
    comp.heightCm > 0 ? comp.heightCm : existing?.heightCm ?? 0;

  // Auto-calculate UK/DE sizeTier & FBA fee from merged physical parameters!
  const tierInfo = getAmazonSizeTier(
    site,
    mergedLengthCm,
    mergedWidthCm,
    mergedHeightCm,
    mergedWeightG
  );
  const mergedSizeTier =
    tierInfo?.tierLabel ||
    resolveAmazonSizeTierLabel({
      site,
      sizeTier: comp.sizeTier || existing?.sizeTier,
      lengthCm: mergedLengthCm,
      widthCm: mergedWidthCm,
      heightCm: mergedHeightCm,
      weightG: mergedWeightG,
    });

  const mergedFbaFee =
    comp.fbaFee > 0
      ? comp.fbaFee
      : (existing?.fbaFee ?? 0) > 0
      ? existing!.fbaFee
      : tierInfo?.estimatedFbaFee ?? 0;

  // Non-destructive bidirectional launch date / days merge
  const incomingDate = resolveLaunchDateAndDays({
    listingDate: comp.listingDate,
    daysSinceLaunch: comp.daysSinceLaunch,
    now,
  });
  const mergedDate =
    incomingDate.listingDate || incomingDate.daysSinceLaunch !== null
      ? incomingDate
      : resolveLaunchDateAndDays({
          listingDate: existing?.listingDate,
          daysSinceLaunch: existing?.daysSinceLaunch,
          now,
        });

  const mergedSubCategory =
    (comp.subCategory || "").trim() || existing?.subCategory || "";
  const mergedTitle = (comp.title || "").trim() || existing?.title || `${site} ${asin}`;
  const mergedCycle =
    comp.cycleType || existing?.cycleType
      ? {
          cycleType: comp.cycleType || existing?.cycleType || "",
          cycleBadge: comp.cycleBadge || existing?.cycleBadge || "",
        }
      : classifyMarketItemCycle(mergedTitle, "", mergedSubCategory, now);

  if (existing) {
    await prisma.competitor.update({
      where: { id: existing.id },
      data: {
        site,
        currency,
        brand: comp.brand && comp.brand !== "未知品牌" ? comp.brand : existing.brand,
        title: mergedTitle,
        imageUrl: comp.imageUrl || existing.imageUrl,
        // Dynamic metrics: latest valid value
        price: comp.price > 0 ? comp.price : existing.price,
        monthlySales:
          comp.monthlySales > 0 ? comp.monthlySales : existing.monthlySales,
        reviewsCount:
          comp.reviewsCount > 0 ? comp.reviewsCount : existing.reviewsCount,
        rating: comp.rating > 0 ? comp.rating : existing.rating,
        sellersCount:
          (comp.sellersCount ?? 1) > 1
            ? comp.sellersCount!
            : Math.max(1, existing.sellersCount),
        // Static archive fields: strictly non-destructive
        fbaFee: mergedFbaFee,
        weightG: mergedWeightG,
        lengthCm: mergedLengthCm,
        widthCm: mergedWidthCm,
        heightCm: mergedHeightCm,
        sizeTier: mergedSizeTier,
        listingDate: mergedDate.listingDate,
        daysSinceLaunch: mergedDate.daysSinceLaunch,
        subCategory: mergedSubCategory,
        bsrRank: comp.bsrRank ?? existing.bsrRank,
        cycleType: mergedCycle.cycleType,
        cycleBadge: mergedCycle.cycleBadge,
        bulletPoints: (comp.bulletPoints || "").trim() || existing.bulletPoints,
        techSpecs: (comp.techSpecs || "").trim() || existing.techSpecs,
      },
    });
  } else {
    await prisma.competitor.create({
      data: {
        researchId: research.id,
        site,
        asin,
        brand: comp.brand || "未知品牌",
        title: mergedTitle,
        imageUrl: comp.imageUrl || "",
        price: comp.price,
        currency,
        monthlySales: comp.monthlySales,
        reviewsCount: comp.reviewsCount,
        rating: comp.rating,
        sellersCount: comp.sellersCount ?? 1,
        fbaFee: mergedFbaFee,
        weightG: mergedWeightG,
        lengthCm: mergedLengthCm,
        widthCm: mergedWidthCm,
        heightCm: mergedHeightCm,
        sizeTier: mergedSizeTier,
        listingDate: mergedDate.listingDate,
        daysSinceLaunch: mergedDate.daysSinceLaunch,
        subCategory: mergedSubCategory,
        bsrRank: comp.bsrRank ?? null,
        cycleType: mergedCycle.cycleType,
        cycleBadge: mergedCycle.cycleBadge,
        bulletPoints: (comp.bulletPoints || "").trim(),
        techSpecs: (comp.techSpecs || "").trim(),
      },
    });
  }

  // Warm TranslationCache so bilingual display updates immediately
  const lang: "en" | "de" = site === "DE" ? "de" : "en";
  const toTranslate = [
    ...(mergedTitle ? [{ text: mergedTitle, lang }] : []),
    ...(mergedSubCategory ? [{ text: mergedSubCategory, lang }] : []),
  ];
  if (toTranslate.length > 0) {
    await Promise.race([
      translateBatchServer(toTranslate, { maxItems: 10 }).catch(() => {}),
      new Promise((r) => setTimeout(r, 4500)),
    ]);
  }

  const refreshed = await prisma.productResearch.findUniqueOrThrow({
    where: { id: research.id },
    include: {
      competitors: { orderBy: { monthlySales: "desc" } },
      product: true,
    },
  });
  const serialized = serializeResearch(refreshed);
  await prisma.productResearch.update({
    where: { id: research.id },
    data: buildEvaluationSummaryDbFields(serialized.evaluation),
  });

  const updatedRow =
    serialized.competitors.find(
      (c) =>
        normalizeCompetitorSite(c.site, c.currency) === site &&
        c.asin.toUpperCase() === asin
    ) || {
      ...comp,
      sizeTier: mergedSizeTier,
      fbaFee: mergedFbaFee,
      weightG: mergedWeightG,
      lengthCm: mergedLengthCm,
      widthCm: mergedWidthCm,
      heightCm: mergedHeightCm,
      listingDate: mergedDate.listingDate,
      daysSinceLaunch: mergedDate.daysSinceLaunch,
    };

  return {
    competitor: updatedRow,
    competitors: serialized.competitors,
  };
}

export interface FetchAndEnrichResult {
  blocked: boolean;
  paused?: boolean;
  source?: "local_scraper" | "direct";
  fromCache?: boolean;
  persisted?: boolean;
  asin: string;
  site: "UK" | "DE";
  amazonUrl: string;
  competitor?: CompetitorInput;
  competitors?: CompetitorInput[];
  notice?: string;
  message?: string;
}

/**
 * Shared single-ASIN detail enrichment pipeline used by:
 * - `POST /api/competitors/[id]/enrich`
 * - `POST /api/competitors/fetch-asin`
 */
export async function fetchAndEnrichSingleAsin(params: {
  asin: string;
  site: "UK" | "DE";
  researchId?: string;
  competitorId?: string;
  forceRefresh?: boolean;
}): Promise<FetchAndEnrichResult> {
  const asin = params.asin.trim().toUpperCase();
  const site: "UK" | "DE" = params.site === "DE" ? "DE" : "UK";
  const isDe = site === "DE";
  const currency = isDe ? "EUR" : "GBP";
  const domain = isDe ? "amazon.de" : "amazon.co.uk";
  const amazonUrl = `https://www.${domain}/dp/${asin}`;

  // Channel 0 (Priority): Zero-cost Local Amazon Scraper (`omkarcloud/amazon-scraper`, 5s timeout)
  const localRes = await fetchLocalAmazonDetails({ site, asin });
  if (localRes.ok && localRes.product) {
    const p = localRes.product;
    const rawTitle = String(p.title || p.name || "").trim();
    const rawBrand = String(p.brand || p.manufacturer || "").trim();
    const rawImg = String(
      p.main_image ||
        p.image ||
        p.image_url ||
        (Array.isArray(p.images) ? p.images[0] : "") ||
        ""
    ).trim();
    const rawPrice = Number(
      typeof p.price === "object" && p.price
        ? (p.price as Record<string, unknown>).value
        : p.price ?? p.current_price ?? 0
    );
    const price = Number.isFinite(rawPrice) && rawPrice > 0 ? Math.round(rawPrice * 100) / 100 : 0;
    const rating = Math.min(5, Math.max(0, Number(p.rating ?? p.stars ?? 0) || 0));
    const reviewsCount = Math.max(
      0,
      Math.round(Number(p.reviews_count ?? p.reviews ?? p.ratings_total ?? 0) || 0)
    );
    const monthlySales =
      parseMonthlySalesText(String(p.bought_past_month ?? p.monthly_sales ?? "")) ||
      (reviewsCount > 0 ? Math.max(30, Math.min(1200, Math.round(reviewsCount * 0.45))) : 0);
    const weightG =
      parseWeightToGrams(String(p.package_weight ?? p.weight ?? p.item_weight ?? "")) ||
      Math.max(0, Math.round(Number(p.weight_g ?? 0) || 0));
    const dimsParsed = parseDimensionsToCm(
      String(p.package_dimensions ?? p.dimensions ?? p.item_dimensions ?? "")
    );
    const lengthCm = dimsParsed.lengthCm || Math.max(0, Number(p.length_cm ?? 0) || 0);
    const widthCm = dimsParsed.widthCm || Math.max(0, Number(p.width_cm ?? 0) || 0);
    const heightCm = dimsParsed.heightCm || Math.max(0, Number(p.height_cm ?? 0) || 0);
    const listingDate = parseDateFirstAvailable(
      String(p.date_first_available ?? p.listing_date ?? "")
    );
    const dateInfo = resolveLaunchDateAndDays({ listingDate });
    const tierInfo = getAmazonSizeTier(site, lengthCm, widthCm, heightCm, weightG);
    const subCategory = String(p.sub_category ?? p.category ?? "").trim().slice(0, 160);
    const comp: CompetitorInput = {
      site,
      asin,
      brand: rawBrand || (rawTitle ? rawTitle.split(/[\s\-|,]+/)[0] : "未知品牌"),
      title: rawTitle || `${site} ${asin}`,
      imageUrl: rawImg,
      price,
      currency,
      monthlySales,
      reviewsCount,
      rating,
      sellersCount: Math.max(1, Math.round(Number(p.sellers_count ?? 1) || 1)),
      fbaFee: tierInfo?.estimatedFbaFee ?? 0,
      weightG,
      lengthCm,
      widthCm,
      heightCm,
      sizeTier: tierInfo?.tierLabel ?? "",
      listingDate: dateInfo.listingDate,
      daysSinceLaunch: dateInfo.daysSinceLaunch,
      subCategory,
      cycleType: classifyMarketItemCycle(rawTitle, "", subCategory).cycleType,
      cycleBadge: classifyMarketItemCycle(rawTitle, "", subCategory).cycleBadge,
    };
    const persisted = params.researchId
      ? await persistEnrichedCompetitor(params.researchId, comp, {
          competitorId: params.competitorId,
        })
      : null;
    return {
      blocked: false,
      source: "local_scraper",
      fromCache: false,
      persisted: Boolean(persisted),
      asin,
      site,
      amazonUrl,
      competitor: persisted?.competitor ?? comp,
      competitors: persisted?.competitors,
      notice: "本地零成本开源采集服务（localhost:8001）单品详情补采成功（0 额度消耗）",
    };
  }

  // Channel 2: Direct HTML fetch fallback
  let html = "";
  try {
    const res = await fetch(amazonUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        "Accept-Language": isDe ? "de-DE,de;q=0.9,en;q=0.8" : "en-GB,en;q=0.9",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return {
        blocked: true,
        asin,
        site,
        amazonUrl,
        message: `本地 Amazon 开源采集服务（localhost:8001）未启动且直连被拦截（HTTP ${res.status}）。请启动 omkarcloud/amazon-scraper 或点击右侧链接使用 Chrome 插件一键同步。`,
      };
    }
    html = await res.text();
  } catch {
    return {
      blocked: true,
      asin,
      site,
      amazonUrl,
      message:
        "本地 Amazon 开源采集服务（localhost:8001）未启动且网络直连超时。建议启动本地 8001 服务，或在 Chrome 中打开该商品页使用「欧跨 ERP 采集插件」一键同步。",
    };
  }

  if (
    /captcha|validateCaptcha|Type the characters you see|Geben Sie die Zeichen/i.test(
      html
    ) ||
    !html.includes("productTitle")
  ) {
    return {
      blocked: true,
      asin,
      site,
      amazonUrl,
      message:
        "亚马逊对服务端直连触发了人机验证，系统已停止自动访问。请启动本地 8001 免费开源采集服务，或在 Chrome 浏览器中使用「欧跨 ERP 采集插件」一键采集推送。",
    };
  }

  const titleMatch = html.match(/id="productTitle"[^>]*>([\s\S]*?)<\/span>/i);
  const title = titleMatch ? decodeHtml(titleMatch[1]) : "";
  const brandMatch = html.match(/id="bylineInfo"[^>]*>([\s\S]*?)<\/a>/i);
  let brand = brandMatch ? decodeHtml(brandMatch[1]) : "";
  brand = brand
    .replace(/^(Visit the|Brand:|Marke:|Besuche den)\s*/i, "")
    .replace(/(\s*Store|-Store)$/i, "")
    .trim();
  if (!brand && title) {
    brand = title.split(/[\s\-|,]+/)[0] || "未知品牌";
  }

  let price = 0;
  const priceOffscreen = html.match(
    /class="a-price[^"]*"[^>]*>[\s\S]*?class="a-offscreen"[^>]*>([^<]+)<\/span>/i
  );
  if (priceOffscreen) {
    price = parseLocalizedNumber(priceOffscreen[1], isDe);
  }

  let rating = 0;
  const ratingMatch = html.match(/(\d[.,]\d)\s*(?:out of 5|von 5)/i);
  if (ratingMatch) {
    rating = Number(ratingMatch[1].replace(",", ".")) || 0;
  }

  let reviewsCount = 0;
  const reviewMatch = html.match(
    /id="acrCustomerReviewText"[^>]*>([\s\S]*?)<\/span>/i
  );
  if (reviewMatch) {
    reviewsCount = Number(reviewMatch[1].replace(/[^\d]/g, "")) || 0;
  }

  let imageUrl = "";
  const imgMatch =
    html.match(/id="landingImage"[^>]*data-old-hires="([^"]+)"/i) ||
    html.match(/id="landingImage"[^>]*src="([^"]+)"/i);
  if (imgMatch && imgMatch[1].startsWith("http")) {
    imageUrl = imgMatch[1];
  }

  let monthlySales = parseMonthlySalesText(html);
  if (monthlySales === 0 && reviewsCount > 0) {
    monthlySales = Math.max(30, Math.round(reviewsCount * 0.4));
  }

  let sellersCount = 1;
  const sellersMatch =
    html.match(
      /(\d+)\s+(?:used\s*(?:&amp;|&)\s*new|new)?\s*offers?\s*(?:from|\))/i
    ) ||
    html.match(/(?:New|Neu)\s*\((\d+)\)\s*(?:from|ab)/i) ||
    html.match(
      /(\d+)\s+(?:gebrauchte\s*(?:&amp;|&|und)\s*neue\s+|neue\s+)?Angebote?\s*(?:ab|\))/i
    );
  if (sellersMatch) {
    const parsedSellers = Number.parseInt(sellersMatch[1], 10);
    if (Number.isFinite(parsedSellers) && parsedSellers >= 1 && parsedSellers <= 200) {
      sellersCount = parsedSellers;
    }
  }

  const dims = parseDimensionsToCm(html);
  const weightG = parseWeightToGrams(
    html.match(/(?:Weight|Gewicht)[\s\S]{0,120}/i)?.[0] || ""
  );

  const tierInfo = getAmazonSizeTier(
    site,
    dims.lengthCm,
    dims.widthCm,
    dims.heightCm,
    weightG
  );

  const comp: CompetitorInput = {
    site,
    asin,
    brand: brand || "未知品牌",
    title: title || `${brand} ${asin}`,
    imageUrl,
    price,
    currency,
    monthlySales,
    reviewsCount,
    rating,
    sellersCount,
    fbaFee: tierInfo?.estimatedFbaFee ?? 0,
    weightG,
    lengthCm: dims.lengthCm,
    widthCm: dims.widthCm,
    heightCm: dims.heightCm,
    sizeTier: tierInfo?.tierLabel ?? "",
    listingDate: "",
  };

  const persisted = params.researchId
    ? await persistEnrichedCompetitor(params.researchId, comp, {
        competitorId: params.competitorId,
      })
    : null;

  return {
    blocked: false,
    source: "direct",
    persisted: Boolean(persisted),
    asin,
    site,
    amazonUrl,
    competitor: persisted?.competitor ?? comp,
    competitors: persisted?.competitors,
  };
}
