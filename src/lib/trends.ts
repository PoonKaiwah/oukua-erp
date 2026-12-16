import Papa from "papaparse";
import type { TrendStatus } from "./evaluation";
import { inferPeakMonthsFromTrend } from "./seasonality";

export interface TrendPoint {
  date: string; // e.g. "2026-01-04" or "2026-01"
  uk?: number | null;
  de?: number | null;
  value: number; // primary combined/single series for trend analysis (0-100)
}

export type FiveYearCycleClass =
  | "CONFIRMED_SEASONAL"
  | "EVERGREEN_RESILIENT"
  | "SHORT_TERM_FAD"
  | "";

export interface TrendAnalysisSummary {
  detectedStatus: TrendStatus;
  slopePerStep: number;
  recentAvg: number;
  earlyAvg: number;
  overallAvg: number;
  peakValue: number;
  peakDate: string;
  inferredPeakMonths: string;
  explanation: string;
  fiveYearClass?: FiveYearCycleClass;
  fiveYearBadge?: string;
  fiveYearReason?: string;
  yearsCovered?: number;
}

export interface TrendDataset {
  source: "local_scraper" | "csv" | "serpapi";
  timeframe?: "today 5-y" | "today 12-m" | "csv";
  seriesLabels: {
    primary: string;
    secondary?: string;
  };
  fetchedAt: string;
  points: TrendPoint[];
  analysis: TrendAnalysisSummary;
}

function parseTrendNumber(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  const s = String(raw ?? "").trim();
  if (!s || s === "-" || s.toLowerCase() === "n/a") return null;
  if (s === "<1" || s === "< 1") return 0.5;
  const cleaned = s.replace(/[^0-9.\-]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function looksLikeDateCell(cell: string): boolean {
  const s = cell.trim();
  // Match YYYY-MM-DD, YYYY-MM, YYYY/MM/DD, "Jan 2026", "Dec 14 – 20, 2025", etc.
  if (/^\d{4}[-/]\d{1,2}([-/]\d{1,2})?$/.test(s)) return true;
  if (/^[A-Za-z]{3,9}\s+\d{1,2}/.test(s)) return true;
  if (/^\d{4}年\d{1,2}月/.test(s)) return true;
  return false;
}

function inferPeakMonths(points: TrendPoint[]): string {
  return inferPeakMonthsFromTrend(points)?.peakMonths ?? "";
}

export function analyzeFiveYearCycle(points: TrendPoint[]): {
  fiveYearClass: FiveYearCycleClass;
  fiveYearBadge: string;
  fiveYearReason: string;
  yearsCovered: number;
} {
  const dated: Array<{ year: number; month: number; value: number }> = [];
  for (const p of points) {
    const m = String(p.date || "").match(/^(\d{4})[-/](\d{1,2})/);
    if (m) {
      const year = Number(m[1]);
      const month = Number(m[2]);
      if (year >= 2004 && month >= 1 && month <= 12) {
        dated.push({ year, month, value: p.value });
      }
    }
  }
  if (dated.length < 10) {
    return {
      fiveYearClass: "",
      fiveYearBadge: "",
      fiveYearReason: "",
      yearsCovered: 0,
    };
  }

  const years = Array.from(new Set(dated.map((d) => d.year))).sort((a, b) => a - b);
  const yearsCovered = years.length;
  const allVals = dated.map((d) => d.value);
  const overallAvg = allVals.reduce((a, b) => a + b, 0) / allVals.length;
  const stdDev = Math.sqrt(
    allVals.reduce((acc, v) => acc + (v - overallAvg) ** 2, 0) / allVals.length
  );
  const cv = overallAvg > 0 ? stdDev / overallAvg : 0;

  // Check short-term fad: prior history very quiet, only recent ~3 months spiked
  const recentCount = Math.max(3, Math.min(13, Math.round(dated.length * 0.12)));
  const priorSlice = dated.slice(0, Math.max(1, dated.length - recentCount));
  const recentSlice = dated.slice(-recentCount);
  const priorAvg =
    priorSlice.reduce((s, d) => s + d.value, 0) / Math.max(1, priorSlice.length);
  const recent3mAvg =
    recentSlice.reduce((s, d) => s + d.value, 0) / Math.max(1, recentSlice.length);
  const priorPeak = Math.max(...priorSlice.map((d) => d.value), 0);

  if (
    recent3mAvg >= 42 &&
    priorAvg < 16 &&
    priorPeak < 48 &&
    recent3mAvg / Math.max(1, priorAvg) >= 2.8
  ) {
    return {
      fiveYearClass: "SHORT_TERM_FAD",
      fiveYearBadge: "⚠️ 短周期网红预警（慎发海运）",
      fiveYearReason: `往年同期均值仅 ${priorAvg.toFixed(
        1
      )}（历史峰值 ${Math.round(priorPeak)}），仅近 3 个月突增至 ${recent3mAvg.toFixed(
        1
      )}，极易在中欧海运 45–65 天在途期间过气滞销。`,
      yearsCovered,
    };
  }

  // Multi-year recurring same-month peak overlap analysis (3–5 years)
  if (yearsCovered >= 2) {
    const peakMonthsByYear = new Map<number, Set<number>>();
    for (const yr of years) {
      const yrRows = dated.filter((d) => d.year === yr);
      if (yrRows.length < 4) continue;
      const monthAvgs = new Map<number, number[]>();
      for (const r of yrRows) {
        const list = monthAvgs.get(r.month) ?? [];
        list.push(r.value);
        monthAvgs.set(r.month, list);
      }
      const monthly = Array.from(monthAvgs.entries()).map(([month, arr]) => ({
        month,
        avg: arr.reduce((a, b) => a + b, 0) / arr.length,
      }));
      const yrMax = Math.max(...monthly.map((x) => x.avg), 0);
      const yrMin = Math.min(...monthly.map((x) => x.avg), yrMax);
      if (yrMax >= 45 && yrMax - yrMin >= 28) {
        const topSet = new Set(
          monthly.filter((x) => x.avg >= yrMax * 0.72).map((x) => x.month)
        );
        if (topSet.size > 0 && topSet.size <= 5) {
          peakMonthsByYear.set(yr, topSet);
        }
      }
    }

    // Count how many years share peak overlap on any calendar month (allowing ±1 adjacent month)
    const activeYears = Array.from(peakMonthsByYear.keys());
    if (activeYears.length >= 2) {
      let bestMonth = 1;
      let bestOverlapYears = 0;
      for (let m = 1; m <= 12; m += 1) {
        const prevM = m === 1 ? 12 : m - 1;
        const nextM = m === 12 ? 1 : m + 1;
        let overlap = 0;
        for (const yr of activeYears) {
          const set = peakMonthsByYear.get(yr)!;
          if (set.has(m) || set.has(prevM) || set.has(nextM)) overlap += 1;
        }
        if (overlap > bestOverlapYears) {
          bestOverlapYears = overlap;
          bestMonth = m;
        }
      }

      if (bestOverlapYears >= 2 && cv >= 0.28) {
        return {
          fiveYearClass: "CONFIRMED_SEASONAL",
          fiveYearBadge: "高确定性季节品",
          fiveYearReason: `跨越 ${yearsCovered} 年趋势校验：有 ${bestOverlapYears} 年均在 ${bestMonth} 月前后规律爆发，适合按提前 3–4 个月海运窗口精准卡位备货。`,
          yearsCovered,
        };
      }
    }
  }

  // Steady resilient evergreen check over multi-year data
  if (yearsCovered >= 2 && overallAvg >= 22 && cv < 0.38 && recent3mAvg >= priorAvg * 0.72) {
    return {
      fiveYearClass: "EVERGREEN_RESILIENT",
      fiveYearBadge: "长青抗周期刚需",
      fiveYearReason: `近 ${yearsCovered} 年热度持续平稳（均值 ${overallAvg.toFixed(
        1
      )}，波动系数 ${cv.toFixed(2)}），无明显衰退或断崖风险，非常适合中欧海运常态化备货。`,
      yearsCovered,
    };
  }

  return {
    fiveYearClass: "",
    fiveYearBadge: "",
    fiveYearReason: "",
    yearsCovered,
  };
}

export function analyzeTrendSeries(points: TrendPoint[]): TrendAnalysisSummary {
  if (points.length === 0) {
    return {
      detectedStatus: "STEADY",
      slopePerStep: 0,
      recentAvg: 0,
      earlyAvg: 0,
      overallAvg: 0,
      peakValue: 0,
      peakDate: "",
      inferredPeakMonths: "",
      explanation: "暂无有效趋势时间序列数据。",
    };
  }

  const values = points.map((p) => p.value);
  const n = values.length;
  const overallAvg = values.reduce((a, b) => a + b, 0) / n;

  let peakValue = -Infinity;
  let peakDate = points[0].date;
  let minValue = Infinity;
  for (const p of points) {
    if (p.value > peakValue) {
      peakValue = p.value;
      peakDate = p.date;
    }
    if (p.value < minValue) {
      minValue = p.value;
    }
  }

  // Linear regression slope (y = a + b*x) and Pearson r
  const xMean = (n - 1) / 2;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = i - xMean;
    const dy = values[i] - overallAvg;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const slopePerStep = denX > 0 ? num / denX : 0;
  const totalLinearDelta = slopePerStep * (n - 1);
  const pearsonR =
    denX > 0 && denY > 0 ? num / Math.sqrt(denX * denY) : 0;

  // Compare recent 35% vs early 35%
  const sliceLen = Math.max(1, Math.floor(n * 0.35));
  const earlySlice = values.slice(0, sliceLen);
  const recentSlice = values.slice(n - sliceLen);
  const earlyAvg = earlySlice.reduce((a, b) => a + b, 0) / earlySlice.length;
  const recentAvg = recentSlice.reduce((a, b) => a + b, 0) / recentSlice.length;
  const relativeChange =
    earlyAvg > 1 ? (recentAvg - earlyAvg) / earlyAvg : (recentAvg - earlyAvg) / 10;

  // Dispersion & seasonality check
  const variance =
    values.reduce((acc, v) => acc + (v - overallAvg) ** 2, 0) / n;
  const stdDev = Math.sqrt(variance);
  const cv = overallAvg > 0 ? stdDev / overallAvg : 0;

  const sortedVals = [...values].sort((a, b) => a - b);
  const qLen = Math.max(1, Math.floor(n * 0.25));
  const lowQAvg = sortedVals.slice(0, qLen).reduce((a, b) => a + b, 0) / qLen;
  const highQAvg =
    sortedVals.slice(n - qLen).reduce((a, b) => a + b, 0) / qLen;
  const peakTroughRatio = lowQAvg > 1 ? highQAvg / lowQAvg : highQAvg;

  const amplitude = peakValue - minValue;
  let inferredPeakMonths = inferPeakMonths(points);

  let detectedStatus: TrendStatus = "STEADY";
  let explanation = "";

  if (
    n >= 8 &&
    amplitude >= 45 &&
    cv >= 0.3 &&
    peakTroughRatio >= 2.0 &&
    Math.abs(pearsonR) < 0.65
  ) {
    detectedStatus = "SEASONAL";
    // Never contradict a SEASONAL detection with "全年平稳": fall back to peakDate's month if needed
    if (!inferredPeakMonths || inferredPeakMonths === "全年平稳") {
      const mMatch = peakDate.match(/^\d{4}[-/](\d{1,2})/);
      if (mMatch) {
        inferredPeakMonths = `${Number(mMatch[1])}月`;
      }
    }
    explanation = `基于 ${n} 个周期数据：峰谷差 ${Math.round(
      amplitude
    )}（高谷比 ${peakTroughRatio.toFixed(
      1
    )}x，离散系数 ${cv.toFixed(2)}），呈显著波峰波谷特征${
      inferredPeakMonths && inferredPeakMonths !== "全年平稳"
        ? `（高热集中在 ${inferredPeakMonths}）`
        : ""
    }，自动判定为「季节性波动」。`;
  } else if (
    (totalLinearDelta >= 12 && relativeChange >= 0.14) ||
    (totalLinearDelta >= 18 && pearsonR >= 0.45)
  ) {
    detectedStatus = "RISING";
    explanation = `基于 ${n} 个周期数据：近期均值 ${recentAvg.toFixed(
      1
    )} 较前期 ${earlyAvg.toFixed(1)} 上涨 ${(relativeChange * 100).toFixed(
      0
    )}%（整体回归斜率 +${totalLinearDelta.toFixed(
      1
    )}），自动判定为「持续上升」。`;
  } else if (
    (totalLinearDelta <= -12 && relativeChange <= -0.14) ||
    (totalLinearDelta <= -18 && pearsonR <= -0.45)
  ) {
    detectedStatus = "DECLINING";
    explanation = `基于 ${n} 个周期数据：近期均值 ${recentAvg.toFixed(
      1
    )} 较前期 ${earlyAvg.toFixed(1)} 回落 ${Math.abs(
      relativeChange * 100
    ).toFixed(0)}%（整体回归斜率 ${totalLinearDelta.toFixed(
      1
    )}），自动判定为「下滑」。`;
  } else {
    detectedStatus = "STEADY";
    explanation = `基于 ${n} 个周期数据：均值为 ${overallAvg.toFixed(
      1
    )}（前期 ${earlyAvg.toFixed(1)} → 近期 ${recentAvg.toFixed(
      1
    )}），需求曲线平稳无大幅衰退或极端单季依赖，自动判定为「平稳刚需」。`;
  }

  const fiveYear = analyzeFiveYearCycle(points);

  return {
    detectedStatus,
    slopePerStep: Math.round(slopePerStep * 100) / 100,
    recentAvg: Math.round(recentAvg * 10) / 10,
    earlyAvg: Math.round(earlyAvg * 10) / 10,
    overallAvg: Math.round(overallAvg * 10) / 10,
    peakValue: Math.round(peakValue * 10) / 10,
    peakDate,
    inferredPeakMonths,
    explanation: fiveYear.fiveYearReason
      ? `${explanation} 【5年周期校验：${fiveYear.fiveYearBadge}】${fiveYear.fiveYearReason}`
      : explanation,
    fiveYearClass: fiveYear.fiveYearClass,
    fiveYearBadge: fiveYear.fiveYearBadge,
    fiveYearReason: fiveYear.fiveYearReason,
    yearsCovered: fiveYear.yearsCovered,
  };
}

export function parseGoogleTrendsCsv(csvText: string): {
  dataset: TrendDataset | null;
  error: string | null;
} {
  const cleaned = csvText.replace(/^\uFEFF/, "").trim();
  if (!cleaned) {
    return { dataset: null, error: "CSV 文件内容为空" };
  }

  const parsed = Papa.parse<string[]>(cleaned, {
    header: false,
    skipEmptyLines: true,
  });

  const rows = parsed.data.filter((r) => r.some((c) => String(c ?? "").trim() !== ""));
  if (rows.length < 3) {
    return {
      dataset: null,
      error: "CSV 行数过少，请确认上传的是 Google Trends 导出的 multiTimeline.csv 文件。",
    };
  }

  // Locate header row: the row immediately preceding the first date row,
  // or a row whose first column matches known Google Trends time column labels.
  let headerIdx = -1;
  const timeHeaderPattern = /^(week|month|day|date|time|周|月|日|天|日期|时间|woche|monat|tag)$/i;

  for (let i = 0; i < rows.length - 1; i += 1) {
    const firstCell = String(rows[i][0] ?? "").trim();
    const nextFirstCell = String(rows[i + 1]?.[0] ?? "").trim();
    if (
      (timeHeaderPattern.test(firstCell) && rows[i].length >= 2) ||
      (rows[i].length >= 2 && !looksLikeDateCell(firstCell) && looksLikeDateCell(nextFirstCell))
    ) {
      headerIdx = i;
      break;
    }
  }

  // Fallback: maybe no header row, data starts directly with date
  let dataStartIdx = headerIdx + 1;
  let primaryLabel = "Google Trends 热度";
  let secondaryLabel: string | undefined;

  if (headerIdx >= 0) {
    primaryLabel = String(rows[headerIdx][1] ?? "").trim() || primaryLabel;
    if (rows[headerIdx].length >= 3 && String(rows[headerIdx][2] ?? "").trim()) {
      secondaryLabel = String(rows[headerIdx][2]).trim();
    }
  } else {
    // Find first row that looks like a date
    const firstDateRow = rows.findIndex(
      (r) => r.length >= 2 && looksLikeDateCell(String(r[0] ?? ""))
    );
    if (firstDateRow === -1) {
      return {
        dataset: null,
        error:
          "无法识别时间序列列，请确认上传的是 Google Trends 官方导出的 multiTimeline.csv 文件。",
      };
    }
    dataStartIdx = firstDateRow;
  }

  const primaryLower = primaryLabel.toLowerCase();
  const secondaryLower = (secondaryLabel ?? "").toLowerCase();
  const primaryIsDe =
    primaryLower.includes("germany") ||
    primaryLower.includes("deutschland") ||
    primaryLower.includes("德国") ||
    primaryLower.includes("(de)");

  const points: TrendPoint[] = [];
  for (let i = dataStartIdx; i < rows.length; i += 1) {
    const row = rows[i];
    const date = String(row[0] ?? "").trim();
    if (!date) continue;
    const v1 = parseTrendNumber(row[1]);
    const v2 = row.length >= 3 ? parseTrendNumber(row[2]) : null;
    if (v1 === null && v2 === null) continue;

    if (v2 !== null) {
      const avg = Math.round((((v1 ?? 0) + v2) / 2) * 10) / 10;
      const secondIsDe =
        secondaryLower.includes("germany") ||
        secondaryLower.includes("deutschland") ||
        secondaryLower.includes("德国") ||
        secondaryLower.includes("(de)");

      points.push({
        date,
        uk: primaryIsDe && !secondIsDe ? v2 : v1,
        de: primaryIsDe && !secondIsDe ? v1 : v2,
        value: avg,
      });
    } else if (v1 !== null) {
      points.push({
        date,
        uk: primaryIsDe ? null : v1,
        de: primaryIsDe ? v1 : null,
        value: v1,
      });
    }
  }

  if (points.length < 3) {
    return {
      dataset: null,
      error: "解析出的有效时间点不足 3 个，请检查 CSV 数据格式。",
    };
  }

  const analysis = analyzeTrendSeries(points);

  return {
    dataset: {
      source: "csv",
      seriesLabels: {
        primary: primaryLabel,
        ...(secondaryLabel ? { secondary: secondaryLabel } : {}),
      },
      fetchedAt: new Date().toISOString(),
      points,
      analysis,
    },
    error: null,
  };
}

export function safeParseTrendDataset(raw: string | null | undefined): TrendDataset | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as TrendDataset;
    if (parsed && Array.isArray(parsed.points) && parsed.points.length > 0) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function generateSampleGoogleTrendsCsv(
  ukKeyword = "insulated water bottle 750ml",
  deKeyword = "Edelstahl Trinkflasche 750ml",
  referenceDate = new Date()
): string {
  const lines = [
    "Category: All categories",
    "",
    `Week,${ukKeyword}: (United Kingdom),${deKeyword}: (Germany)`,
  ];

  // Generate 24 bi-weekly points over the past 12 months showing healthy upward demand
  const totalPoints = 26;
  for (let i = totalPoints - 1; i >= 0; i -= 1) {
    const d = new Date(referenceDate.getTime() - i * 14 * 86400000);
    const dateStr = d.toISOString().slice(0, 10);
    const step = totalPoints - 1 - i;
    const wave = Math.sin((step / totalPoints) * Math.PI * 2) * 6;
    const ukVal = Math.min(100, Math.max(15, Math.round(48 + step * 1.45 + wave)));
    const deVal = Math.min(100, Math.max(15, Math.round(44 + step * 1.35 - wave * 0.6)));
    lines.push(`${dateStr},${ukVal},${deVal}`);
  }
  return lines.join("\n");
}
