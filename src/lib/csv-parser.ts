import Papa from "papaparse";
import type { CompetitorInput } from "./evaluation";

export const COMPETITOR_CSV_HEADERS = [
  "site",
  "asin",
  "brand",
  "title",
  "price",
  "currency",
  "monthly_sales",
  "reviews_count",
  "rating",
  "fba_fee",
  "weight_g",
  "length_cm",
  "width_cm",
  "height_cm",
  "listing_date",
] as const;

export interface CsvParseOutcome {
  competitors: CompetitorInput[];
  errors: string[];
  skippedRows: number;
}

function toNum(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const cleaned = String(value ?? "")
    .replace(/[£€¥$,%\s]/g, "")
    .trim();
  if (!cleaned) return fallback;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeDate(raw: unknown): string {
  const str = String(raw ?? "").trim();
  if (!str) return "";
  // Support YYYY/MM/DD or YYYY-MM-DD
  const normalized = str.replace(/\//g, "-");
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return str;
  return d.toISOString().slice(0, 10);
}

export function parseCompetitorsCsv(csvText: string): CsvParseOutcome {
  const cleanedText = csvText.replace(/^\uFEFF/, "").trim();
  if (!cleanedText) {
    return { competitors: [], errors: ["CSV 文件内容为空"], skippedRows: 0 };
  }

  const parsed = Papa.parse<Record<string, string>>(cleanedText, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (header) => header.trim().toLowerCase(),
  });

  const errors: string[] = [];
  if (parsed.errors.length > 0) {
    for (const err of parsed.errors.slice(0, 5)) {
      errors.push(`第 ${(err.row ?? 0) + 2} 行解析异常：${err.message}`);
    }
  }

  const fields = parsed.meta.fields ?? [];
  const requiredMinimum = ["asin", "brand", "price", "monthly_sales"];
  const missingCols = requiredMinimum.filter((col) => !fields.includes(col));
  if (missingCols.length > 0) {
    return {
      competitors: [],
      errors: [
        `CSV 缺少必要表头列：${missingCols.join(", ")}。请使用标准表头：${COMPETITOR_CSV_HEADERS.join(",")}`,
      ],
      skippedRows: parsed.data.length,
    };
  }

  const competitors: CompetitorInput[] = [];
  let skippedRows = 0;

  parsed.data.forEach((row, index) => {
    const asin = String(row.asin ?? "").trim().toUpperCase();
    const title = String(row.title ?? "").trim();
    const brand = String(row.brand ?? "").trim();
    if (!asin && !title) {
      skippedRows += 1;
      return;
    }

    const rawSite = String(row.site ?? "").trim().toUpperCase();
    const site = rawSite === "DE" || rawSite === "UK" ? rawSite : rawSite.includes("DE") ? "DE" : "UK";
    const rawCurrency = String(row.currency ?? "").trim().toUpperCase();
    const currency =
      rawCurrency === "EUR" || rawCurrency === "GBP"
        ? rawCurrency
        : site === "DE"
        ? "EUR"
        : "GBP";

    competitors.push({
      site,
      asin: asin || `UNKNOWN-${index + 1}`,
      brand: brand || "未知品牌",
      title: title || `${brand || "竞品"} ${asin}`,
      price: toNum(row.price, 0),
      currency,
      monthlySales: Math.max(0, Math.round(toNum(row.monthly_sales, 0))),
      reviewsCount: Math.max(0, Math.round(toNum(row.reviews_count, 0))),
      rating: Math.min(5, Math.max(0, toNum(row.rating, 0))),
      sellersCount: Math.max(
        1,
        Math.round(toNum(row.sellers_count ?? row.sellers, 1))
      ),
      fbaFee: Math.max(0, toNum(row.fba_fee, 0)),
      weightG: Math.max(0, toNum(row.weight_g, 0)),
      lengthCm: Math.max(0, toNum(row.length_cm, 0)),
      widthCm: Math.max(0, toNum(row.width_cm, 0)),
      heightCm: Math.max(0, toNum(row.height_cm, 0)),
      listingDate: normalizeDate(row.listing_date),
    });
  });

  return { competitors, errors, skippedRows };
}

export function generateSampleCompetitorsCsv(referenceDate = new Date()): string {
  const daysAgo = (days: number) => {
    const d = new Date(referenceDate.getTime() - days * 86400000);
    return d.toISOString().slice(0, 10);
  };

  const rows = [
    COMPETITOR_CSV_HEADERS.join(","),
    `UK,B0DN91UK01,HydroPeak,"HydroPeak 750ml Insulated Stainless Steel Sports Bottle Leakproof Dual Lid",21.99,GBP,1380,642,4.3,3.32,370,27.0,8.2,8.2,${daysAgo(520)}`,
    `UK,B0DP44UK02,ApexTrail,"ApexTrail 750ml Vacuum Thermal Gym Bottle BPA-Free Straw & Chug Cap",19.99,GBP,920,215,4.1,3.28,355,26.5,8.0,8.0,${daysAgo(95)}`,
    `UK,B0DK88UK03,NordicSip,"NordicSip Double Wall Metal Water Bottle 750ml Silicone Base",23.50,GBP,780,418,4.2,3.45,380,27.2,8.3,8.3,${daysAgo(410)}`,
    `DE,B0DM12DE01,BergQuell,"BergQuell Edelstahl Trinkflasche 750ml Isolierflasche Auslaufsicher Sport",24.99,EUR,1490,820,4.3,3.89,375,27.0,8.2,8.2,${daysAgo(610)}`,
    `DE,B0DQ77DE02,KaltWarm,"KaltWarm Isolierflasche 750ml Sportflasche mit Strohhalm & Schraubdeckel",22.90,EUR,680,148,4.0,3.92,360,26.8,8.1,8.1,${daysAgo(120)}`,
    `DE,B0DJ55DE03,AlpenFit,"AlpenFit Doppelwandige Edelstahl Wasserflasche 750ml Outdoor BPA-Frei",26.90,EUR,850,365,4.2,4.05,385,27.5,8.4,8.4,${daysAgo(330)}`,
  ];

  return rows.join("\n");
}
