import type { TrendStatus } from "./evaluation";
import { calculateDaysToPeak } from "./seasonality";

export type CardCycleType = "EVERGREEN" | "SEASONAL";

export interface ForwardWindowInfo {
  todayIso: string; // YYYY-MM-DD real runtime date
  currentYear: number;
  currentMonth: number;
  startMonth: number;
  endMonth: number;
  months: number[];
  crossesYear: boolean;
  isAutoDefault: boolean;
  windowKey: string; // e.g. "3-6月"
  windowLabel: string; // e.g. "明年 3月–6月"
  shortRangeLabel: string; // e.g. "3-6月"
  daysToWindowStart: number | null;
  isUrgentShipping: boolean;
  recommendedShipLabel: string; // e.g. "建议 1 月前海运发出" or "海运窗口紧迫 · 建议走卡航/空派测款"
  bannerSummary: string;
}

export interface ForwardWindowPreset {
  key: string;
  label: string;
  shortLabel: string;
  startMonth: number;
  endMonth: number;
}

export const FORWARD_WINDOW_PRESETS: ForwardWindowPreset[] = [
  {
    key: "3-6月",
    label: "3–6月 · 春夏园艺/复活节/BBQ",
    shortLabel: "3–6月 春夏",
    startMonth: 3,
    endMonth: 6,
  },
  {
    key: "6-9月",
    label: "6–9月 · 夏季降温/度假/返校",
    shortLabel: "6–9月 盛夏返校",
    startMonth: 6,
    endMonth: 9,
  },
  {
    key: "9-12月",
    label: "9–12月 · 万圣/黑五/圣诞大促",
    shortLabel: "9–12月 Q4大促",
    startMonth: 9,
    endMonth: 12,
  },
  {
    key: "12-3月",
    label: "12–3月 · 冬季防寒/室内节能",
    shortLabel: "12–3月 冬季防寒",
    startMonth: 12,
    endMonth: 3,
  },
];

export interface CardCycleMeta {
  cycleType: CardCycleType;
  cycleBadge: string;
  targetSalesMonths: string;
  latestShipMonth: string;
  daysUntilPeak: number | null;
  isUrgentShipping: boolean;
}

export const URGENT_SHIPPING_LABEL = "海运窗口紧迫 · 建议走卡航/空派测款";

function wrapMonth(m: number): number {
  return ((((m - 1) % 12) + 12) % 12) + 1;
}

function buildMonthList(startMonth: number, endMonth: number): number[] {
  const months: number[] = [];
  let cur = startMonth;
  for (let i = 0; i < 12; i += 1) {
    months.push(cur);
    if (cur === endMonth) break;
    cur = wrapMonth(cur + 1);
  }
  return months;
}

function formatLocalIsoDate(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Automatically compute the +3 to +6 months ocean-freight forward sales window from live system time.
 * Example: In December (month 12) -> next year's 3月–6月; in April (month 4) -> 7月–10月.
 */
export function computeForwardWindow(now: Date = new Date()): ForwardWindowInfo {
  const todayIso = formatLocalIsoDate(now);
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  const months: number[] = [];
  for (let offset = 3; offset <= 6; offset += 1) {
    months.push(wrapMonth(currentMonth + offset));
  }

  const startMonth = months[0];
  const endMonth = months[months.length - 1];
  const startIsNextYear = currentMonth + 3 > 12;
  const endIsNextYear = currentMonth + 6 > 12;
  const crossesYear = startIsNextYear || endIsNextYear;

  let windowLabel: string;
  if (startIsNextYear && endIsNextYear) {
    windowLabel = `明年 ${startMonth}月–${endMonth}月`;
  } else if (!startIsNextYear && endIsNextYear) {
    windowLabel = `${startMonth}月–次年${endMonth}月`;
  } else {
    windowLabel = `${startMonth}月–${endMonth}月`;
  }

  const shortRangeLabel = `${startMonth}-${endMonth}月`;
  const peakCalc = calculateDaysToPeak(shortRangeLabel, now);
  const daysToWindowStart = peakCalc.daysToPeak;
  const isUrgentShipping =
    daysToWindowStart !== null && daysToWindowStart < 45;
  const latestShipMonthNum = wrapMonth(startMonth - 2);
  const recommendedShipLabel = isUrgentShipping
    ? URGENT_SHIPPING_LABEL
    : `建议 ${latestShipMonthNum} 月前海运发出`;

  return {
    todayIso,
    currentYear,
    currentMonth,
    startMonth,
    endMonth,
    months,
    crossesYear,
    isAutoDefault: true,
    windowKey: shortRangeLabel,
    windowLabel,
    shortRangeLabel,
    daysToWindowStart,
    isUrgentShipping,
    recommendedShipLabel,
    bannerSummary: `当前 ${currentMonth}月 · 自动锁定${windowLabel}销售窗口（适合现在采购并走海运备货）`,
  };
}

/**
 * Resolve either the automatic +3..+6 month window or an explicitly chosen target sales window (e.g. "6-9月")
 * dynamically against the real current system date.
 */
export function resolveForwardWindow(
  targetWindow?: string | null,
  now: Date = new Date()
): ForwardWindowInfo {
  const autoWin = computeForwardWindow(now);
  const raw = String(targetWindow || "").trim();
  if (!raw || raw.toLowerCase() === "auto") {
    return autoWin;
  }

  const match = raw.match(/(\d{1,2})\s*[-–—~～至]\s*(\d{1,2})/);
  if (!match) return autoWin;

  const startMonth = Number(match[1]);
  const endMonth = Number(match[2]);
  if (
    !Number.isFinite(startMonth) ||
    !Number.isFinite(endMonth) ||
    startMonth < 1 ||
    startMonth > 12 ||
    endMonth < 1 ||
    endMonth > 12
  ) {
    return autoWin;
  }

  const shortRangeLabel = `${startMonth}-${endMonth}月`;
  if (shortRangeLabel === autoWin.shortRangeLabel) {
    return autoWin;
  }

  const todayIso = formatLocalIsoDate(now);
  const months = buildMonthList(startMonth, endMonth);
  const crossesYear = startMonth > endMonth;
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  const peakCalc = calculateDaysToPeak(shortRangeLabel, now);
  const daysToWindowStart = peakCalc.daysToPeak;
  const isUrgentShipping =
    daysToWindowStart !== null && daysToWindowStart < 45;
  const latestShipMonthNum = wrapMonth(startMonth - 2);
  const recommendedShipLabel = isUrgentShipping
    ? URGENT_SHIPPING_LABEL
    : `建议 ${latestShipMonthNum} 月前海运发出`;

  const windowLabel = crossesYear
    ? `${startMonth}月–次年${endMonth}月`
    : startMonth < currentMonth
    ? `明年 ${startMonth}月–${endMonth}月`
    : `${startMonth}月–${endMonth}月`;

  return {
    todayIso,
    currentYear,
    currentMonth,
    startMonth,
    endMonth,
    months,
    crossesYear,
    isAutoDefault: false,
    windowKey: shortRangeLabel,
    windowLabel,
    shortRangeLabel,
    daysToWindowStart,
    isUrgentShipping,
    recommendedShipLabel,
    bannerSummary: `当前 ${currentMonth}月 · 已切换查看「${windowLabel}」销售窗口（${recommendedShipLabel}）`,
  };
}

/**
 * Dynamically derive latest ocean-freight ship-out month by counting back 2 months (60-day buffer)
 * from the target peak start month. Switches to urgent alert when < 45 days remain.
 */
export function computeLatestShipMonth(
  peakMonthsText: string,
  now: Date = new Date()
): {
  label: string;
  daysUntilPeak: number | null;
  isUrgentShipping: boolean;
} {
  const raw = String(peakMonthsText || "").trim();
  if (!raw || /全年|平稳|常青|四季/.test(raw)) {
    return {
      label: "随时可发海运",
      daysUntilPeak: null,
      isUrgentShipping: false,
    };
  }

  const peakCalc = calculateDaysToPeak(raw, now);
  const daysUntilPeak = peakCalc.daysToPeak;
  const isUrgentShipping = daysUntilPeak !== null && daysUntilPeak < 45;

  if (isUrgentShipping) {
    return {
      label: URGENT_SHIPPING_LABEL,
      daysUntilPeak,
      isUrgentShipping: true,
    };
  }

  const startM =
    peakCalc.startMonth ??
    (() => {
      const m = raw.match(/(\d{1,2})/);
      return m ? Number(m[1]) : null;
    })();

  if (!startM || !Number.isFinite(startM) || startM < 1 || startM > 12) {
    return {
      label: "建议旺季前 2 个月海运发出",
      daysUntilPeak,
      isUrgentShipping: false,
    };
  }

  const shipM = wrapMonth(startM - 2);
  return {
    label: `建议 ${shipM} 月前海运发出`,
    daysUntilPeak,
    isUrgentShipping: false,
  };
}

/**
 * Build standardized lifecycle badge & dynamic shipping cutoff for any radar card
 * based on the live runtime Date (never trusting stale/frozen ship month text).
 */
export function buildCardCycleMeta(
  params: {
    peakMonths?: string;
    trendStatus?: TrendStatus;
    cycleType?: CardCycleType;
    targetSalesMonths?: string;
    latestShipMonth?: string;
  },
  now: Date = new Date()
): CardCycleMeta {
  const peakRaw = String(params.targetSalesMonths || params.peakMonths || "").trim();
  const isEvergreen =
    params.cycleType === "EVERGREEN" ||
    (!params.cycleType &&
      (!peakRaw ||
        /全年|平稳|常青|四季/.test(peakRaw) ||
        (params.trendStatus === "STEADY" && !/\d/.test(peakRaw))));

  if (isEvergreen) {
    return {
      cycleType: "EVERGREEN",
      cycleBadge: "全年常青（随时可发海运）",
      targetSalesMonths: "全年平稳",
      latestShipMonth: "随时可发海运",
      daysUntilPeak: null,
      isUrgentShipping: false,
    };
  }

  const formattedRange = peakRaw
    .replace(/[-~～至]/g, "–")
    .replace(/月$/, "")
    .trim();
  const displayRange = formattedRange ? `${formattedRange} 月` : peakRaw;

  const dynamicShip = computeLatestShipMonth(peakRaw, now);
  const shipLabel = dynamicShip.label;

  return {
    cycleType: "SEASONAL",
    cycleBadge: dynamicShip.isUrgentShipping
      ? `目标 ${displayRange} · ${shipLabel}`
      : `季节节点 · 目标 ${displayRange}（${shipLabel}）`,
    targetSalesMonths: peakRaw || "季节旺季",
    latestShipMonth: shipLabel,
    daysUntilPeak: dynamicShip.daysUntilPeak,
    isUrgentShipping: dynamicShip.isUrgentShipping,
  };
}
