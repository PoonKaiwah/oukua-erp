/**
 * Bidirectional launch date <-> days-since-launch utilities supporting
 * Amazon UK (en-GB), Amazon DE (de-DE), SellerSprite Excel, and ISO formats.
 */

const MONTH_MAP: Record<string, string> = {
  jan: "01",
  january: "01",
  januar: "01",
  feb: "02",
  february: "02",
  februar: "02",
  mar: "03",
  march: "03",
  märz: "03",
  maerz: "03",
  mär: "03",
  apr: "04",
  april: "04",
  may: "05",
  mai: "05",
  jun: "06",
  june: "06",
  juni: "06",
  jul: "07",
  july: "07",
  juli: "07",
  aug: "08",
  august: "08",
  sep: "09",
  sept: "09",
  september: "09",
  oct: "10",
  october: "10",
  okt: "10",
  oktober: "10",
  nov: "11",
  november: "11",
  dec: "12",
  december: "12",
  dez: "12",
  dezember: "12",
};

function formatUtcYmd(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function todayStartUtcMs(now: Date): number {
  return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
}

/**
 * Normalize UK/DE/Excel/ISO date strings into strict `YYYY-MM-DD` (or `""` if unparseable).
 * Examples handled:
 * - "2026-10-20", "2026/10/20"
 * - "20 Oct. 2026", "20 October 2026", "20. Oktober 2026", "20. Okt. 2026", "15. März 2025"
 * - "October 20, 2026", "Oct. 20, 2026"
 * - "20.10.2026", "20/10/2026"
 * - Excel serial date e.g. "46315"
 */
export function normalizeFlexibleListingDate(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const text = String(raw)
    .replace(/\u200e|\u200f|\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || /^(-+|n\/a|null|undefined|无)$/i.test(text)) return "";

  // 1. ISO / YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD
  const ymd = text.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (ymd) {
    const year = Number(ymd[1]);
    const month = Number(ymd[2]);
    const day = Number(ymd[3]);
    if (year >= 1995 && year <= 2099 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  // 2. Day Month Year: "20 Oct. 2026", "20. Oktober 2026", "15. März 2025"
  const dmyWord = text.match(/(\d{1,2})\.?\s+([A-Za-zÄÖÜäöüß]+)\.?\s+(\d{4})/);
  if (dmyWord) {
    const m = MONTH_MAP[dmyWord[2].toLowerCase()];
    const day = Number(dmyWord[1]);
    const year = Number(dmyWord[3]);
    if (m && day >= 1 && day <= 31 && year >= 1995 && year <= 2099) {
      return `${year}-${m}-${String(day).padStart(2, "0")}`;
    }
  }

  // 3. Month Day, Year: "October 20, 2026", "Oct. 20, 2026"
  const mdyWord = text.match(/([A-Za-zÄÖÜäöüß]+)\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (mdyWord) {
    const m = MONTH_MAP[mdyWord[1].toLowerCase()];
    const day = Number(mdyWord[2]);
    const year = Number(mdyWord[3]);
    if (m && day >= 1 && day <= 31 && year >= 1995 && year <= 2099) {
      return `${year}-${m}-${String(day).padStart(2, "0")}`;
    }
  }

  // 4. European DD.MM.YYYY or DD/MM/YYYY
  const dmyNum = text.match(/\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/);
  if (dmyNum) {
    const day = Number(dmyNum[1]);
    const month = Number(dmyNum[2]);
    const year = Number(dmyNum[3]);
    if (year >= 1995 && year <= 2099 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  // 5. Excel serial date
  if (/^\d{5}(\.\d+)?$/.test(text)) {
    const serial = Number(text);
    if (serial > 30000 && serial < 70000) {
      const utcMs = Math.round((serial - 25569) * 86_400_000);
      const d = new Date(utcMs);
      if (!Number.isNaN(d.getTime())) return formatUtcYmd(d);
    }
  }

  const fallback = new Date(text);
  if (!Number.isNaN(fallback.getTime()) && fallback.getFullYear() >= 1995) {
    return formatUtcYmd(fallback);
  }
  return "";
}

/**
 * Given EITHER `listingDate` OR `daysSinceLaunch` (or both), deterministically reconcile BOTH
 * against the live runtime system date (`new Date()`):
 * - Has valid date -> compute live `daysSinceLaunch` from `now`.
 * - Only has `daysSinceLaunch` (>= 0) -> back-calculate exact `listingDate` (`YYYY-MM-DD`).
 */
export function resolveLaunchDateAndDays(params: {
  listingDate?: string | null;
  daysSinceLaunch?: number | null;
  now?: Date;
}): {
  listingDate: string;
  daysSinceLaunch: number | null;
} {
  const now = params.now ?? new Date();
  const todayMs = todayStartUtcMs(now);

  const normalizedDate = normalizeFlexibleListingDate(params.listingDate);
  if (normalizedDate) {
    const parts = normalizedDate.split("-").map(Number);
    const parsedMs = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    if (Number.isFinite(parsedMs)) {
      const diffDays = Math.max(0, Math.floor((todayMs - parsedMs) / 86_400_000));
      return {
        listingDate: normalizedDate,
        daysSinceLaunch: diffDays,
      };
    }
  }

  const rawDays = params.daysSinceLaunch;
  if (
    rawDays !== null &&
    rawDays !== undefined &&
    Number.isFinite(Number(rawDays)) &&
    Number(rawDays) >= 0
  ) {
    const days = Math.max(0, Math.round(Number(rawDays)));
    const launchMs = todayMs - days * 86_400_000;
    const launchDate = formatUtcYmd(new Date(launchMs));
    return {
      listingDate: launchDate,
      daysSinceLaunch: days,
    };
  }

  return {
    listingDate: "",
    daysSinceLaunch: null,
  };
}
