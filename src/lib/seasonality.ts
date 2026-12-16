export interface SeasonalityPoint {
  date: string;
  value: number;
  uk?: number | null;
  de?: number | null;
}

export interface DaysToPeakResult {
  daysToPeak: number | null;
  inPeakNow: boolean;
  isSteadyAllYear: boolean;
  startMonth: number | null;
  endMonth: number | null;
  activeMonths: number[];
  statusText: string;
}

export interface InferredSeasonality {
  peakMonths: string;
  daysToPeak: number | null;
  inPeakNow: boolean;
  isSteadyAllYear: boolean;
  source: "trend" | "keyword" | "default";
  reason: string;
  statusText: string;
}

function extractMonthNumber(dateStr: string): number | null {
  const iso = dateStr.match(/^(\d{4})[-/](\d{1,2})/);
  if (iso) {
    const m = Number(iso[2]);
    return m >= 1 && m <= 12 ? m : null;
  }
  const cn = dateStr.match(/(\d{1,2})月/);
  if (cn) {
    const m = Number(cn[1]);
    return m >= 1 && m <= 12 ? m : null;
  }
  const months = [
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "oct",
    "nov",
    "dec",
  ];
  const lower = dateStr.toLowerCase();
  for (let i = 0; i < months.length; i += 1) {
    if (lower.includes(months[i])) return i + 1;
  }
  return null;
}

/**
 * Priority 1: Infer peak months from Google Trends time-series data.
 * Handles BOTH broad multi-month seasons (monthly avg >= 75) AND sharp holiday spikes
 * (e.g. Easter / Halloween where 1–3 weeks hit 50–100 while the rest of the year is near 0),
 * as well as dual-series UK + DE peaks so staggered site peaks aren't diluted by averaging.
 */
export function inferPeakMonthsFromTrend(
  points?: SeasonalityPoint[] | null
): { peakMonths: string; reason: string } | null {
  if (!points || points.length === 0) return null;

  const monthBuckets = new Map<
    number,
    { sum: number; count: number; max: number }
  >();
  let globalMax = -Infinity;
  let globalSum = 0;
  let globalCount = 0;

  for (const p of points) {
    const m = extractMonthNumber(p.date);
    if (!m) continue;
    // Use strongest active signal across combined / UK / DE so staggered holiday peaks are preserved
    const signal = Math.max(
      Number.isFinite(p.value) ? p.value : 0,
      typeof p.uk === "number" && Number.isFinite(p.uk) ? p.uk : 0,
      typeof p.de === "number" && Number.isFinite(p.de) ? p.de : 0
    );
    const prev = monthBuckets.get(m) ?? { sum: 0, count: 0, max: -Infinity };
    monthBuckets.set(m, {
      sum: prev.sum + signal,
      count: prev.count + 1,
      max: Math.max(prev.max, signal),
    });
    if (signal > globalMax) globalMax = signal;
    globalSum += signal;
    globalCount += 1;
  }

  if (monthBuckets.size < 3 || globalCount === 0) return null;

  const monthAvgs = new Map<number, number>();
  const monthMaxes = new Map<number, number>();
  let minAvg = Infinity;
  let maxAvg = -Infinity;
  let minPeak = Infinity;
  let maxPeak = -Infinity;

  for (const [m, agg] of monthBuckets.entries()) {
    const avg = agg.sum / agg.count;
    monthAvgs.set(m, avg);
    monthMaxes.set(m, agg.max);
    if (avg < minAvg) minAvg = avg;
    if (avg > maxAvg) maxAvg = avg;
    if (agg.max < minPeak) minPeak = agg.max;
    if (agg.max > maxPeak) maxPeak = agg.max;
  }

  const avgAmplitude = maxAvg - minAvg;
  const peakAmplitude = maxPeak - minPeak;
  const overallAvg = globalSum / globalCount;
  const spikeRatio = overallAvg > 0.5 ? globalMax / overallAvg : globalMax;

  // Truly flat demand all year: BOTH monthly averages AND monthly peaks have low spread
  const isTrulyFlat =
    globalMax < 25 ||
    (avgAmplitude < 18 && peakAmplitude < 28) ||
    (minAvg >= 55 && avgAmplitude < 24 && peakAmplitude < 30);

  if (isTrulyFlat) {
    return {
      peakMonths: "全年平稳",
      reason: `基于 Google Trends 月度曲线：全年热度波动平缓（月均极差 ${Math.round(
        avgAmplitude
      )} 分，月峰极差 ${Math.round(peakAmplitude)} 分），判定为「全年平稳」`,
    };
  }

  const peakSet = new Set<number>();

  // 1) Broad seasonal high months (monthly avg >= 75)
  for (const [m, avg] of monthAvgs.entries()) {
    if (avg >= 75) peakSet.add(m);
  }

  // 2) Sharp holiday / short-window spikes (e.g. Easter, Mother's Day, Halloween):
  //    monthly peak reaches >= 55% of global peak and >= 40 when curve has pronounced spikes
  const hasSharpSpike =
    peakAmplitude >= 28 && (spikeRatio >= 2.2 || maxPeak >= 50);
  if (hasSharpSpike) {
    const sharpThreshold = Math.max(40, globalMax * 0.55);
    for (const [m, pk] of monthMaxes.entries()) {
      if (pk >= sharpThreshold) peakSet.add(m);
    }
  }

  // 3) Moderate seasonal curves where avg doesn't hit 75 but clear seasonal swing exists
  if (peakSet.size === 0 && (avgAmplitude >= 20 || peakAmplitude >= 28)) {
    const relAvgThreshold = Math.max(25, maxAvg * 0.78);
    const relPeakThreshold = Math.max(35, globalMax * 0.65);
    for (const [m, avg] of monthAvgs.entries()) {
      const pk = monthMaxes.get(m) ?? 0;
      if (avg >= relAvgThreshold || pk >= relPeakThreshold) {
        peakSet.add(m);
      }
    }
  }

  if (peakSet.size === 0 || peakSet.size >= 8) {
    return {
      peakMonths: "全年平稳",
      reason: `基于 Google Trends 月度曲线：高热月份分布广泛且无单一集中季，判定为「全年平稳」`,
    };
  }

  // Find longest contiguous circular run across months 1..12 (e.g., 10,11,12,1,2 -> "10-2月", 2,3 -> "2-3月")
  const prevMonth = (m: number) => (m === 1 ? 12 : m - 1);
  const nextMonth = (m: number) => (m === 12 ? 1 : m + 1);

  let bestRun: number[] = [];
  let bestRunPeak = -1;

  for (let m = 1; m <= 12; m += 1) {
    if (!peakSet.has(m) || peakSet.has(prevMonth(m))) continue;
    const run: number[] = [];
    let cur = m;
    while (peakSet.has(cur) && run.length < 12) {
      run.push(cur);
      cur = nextMonth(cur);
    }
    const runPeak = Math.max(...run.map((mo) => monthMaxes.get(mo) ?? 0));
    if (
      run.length > bestRun.length ||
      (run.length === bestRun.length && runPeak > bestRunPeak)
    ) {
      bestRun = run;
      bestRunPeak = runPeak;
    }
  }

  if (bestRun.length === 0) {
    return {
      peakMonths: "全年平稳",
      reason: "基于 Google Trends 月度曲线，判定为「全年平稳」",
    };
  }

  const start = bestRun[0];
  const end = bestRun[bestRun.length - 1];
  const label = start === end ? `${start}月` : `${start}-${end}月`;
  return {
    peakMonths: label,
    reason: `基于 Google Trends 趋势曲线提取显著高峰月份：${label}（最高峰 ${Math.round(
      globalMax
    )} 分）`,
  };
}

/**
 * Priority 2: Semantic seasonality fallback based on product name + UK/DE core keywords.
 */
export function inferPeakMonthsFromKeywords(params: {
  name?: string;
  ukKeyword?: string;
  deKeyword?: string;
}): { peakMonths: string; source: "keyword" | "default"; reason: string } {
  const corpus = [params.name || "", params.ukKeyword || "", params.deKeyword || ""]
    .join(" ")
    .toLowerCase();

  // Spring holiday: Easter / Ostern / Mother's Day (2-4月)
  if (
    /\b(easter|ostern|oster\w*|bunny|egg\s*hunt|mother'?s?\s*day|muttertag|frühling\w*|fruehling\w*)\b|复活节|彩蛋|母亲节|春季装饰/i.test(
      corpus
    )
  ) {
    return {
      peakMonths: "2-4月",
      source: "keyword",
      reason: "关键词含复活节/春季节日特征（Easter / Ostern / Mother's Day），自动识别旺季为 2-4月",
    };
  }

  // Holiday / Q4 gifting (10-12月)
  if (
    /\b(christmas|xmas|halloween|advent|festive|gift\s*set|stocking|wreath|santa|weihnacht\w*|geschenk\w*|nikolaus|silvester)\b|圣诞|万圣|礼盒|礼品|送礼|节日装饰/i.test(
      corpus
    )
  ) {
    return {
      peakMonths: "10-12月",
      source: "keyword",
      reason: "关键词含节日/礼品特征（Christmas / gift / Halloween），自动识别旺季为 10-12月",
    };
  }

  // Winter / cold / heating / draught (10-2月)
  if (
    /\b(draught|draft|heating|heater|heated|warm|warmer|winter|cold|thermal|fleece|blanket|dehumidifier|condensation|heizkosten|heiz\w*|kälte|kaelte|zugluft\w*|wärm\w*|waerm\w*|türdichtung|tuerdichtung|frost|schnee)\b|门缝|隔冷|防风|防寒|保暖|取暖|电热|暖手|暖脚|冬季|除湿|结露|暖气|融蜡/i.test(
      corpus
    )
  ) {
    return {
      peakMonths: "10-2月",
      source: "keyword",
      reason: "关键词含冬季防寒/节能取暖特征（draught / heating / winter / Heizkosten），自动识别旺季为 10-2月",
    };
  }

  // Summer / outdoor / cooling / garden / BBQ (5-8月)
  if (
    /\b(cooling|cooler|fan|garden|outdoor|bbq|barbecue|grill|camping|picnic|summer|beach|pool|swim|sunshade|parasol|mosquito|insect|ventilator|kühl\w*|kuehl\w*|garten|sommer|strand|picknick)\b|降温|风扇|花园|庭院|户外|露营|烧烤|野餐|防晒|驱蚊|夏季|泳池|沙滩/i.test(
      corpus
    )
  ) {
    return {
      peakMonths: "5-8月",
      source: "keyword",
      reason: "关键词含夏季降温/户外花园特征（cooling / fan / garden / outdoor / BBQ），自动识别旺季为 5-8月",
    };
  }

  return {
    peakMonths: "全年平稳",
    source: "default",
    reason: "未检测到明显单季关键词，默认判定为「全年平稳」",
  };
}

/**
 * Parse a peakMonths string (e.g. "10-2月", "5-8月", "10-12月", "6月", "全年平稳")
 * and dynamically compute days until the next peak start month from today's real date.
 */
export function calculateDaysToPeak(
  peakMonthsText: string,
  now: Date = new Date()
): DaysToPeakResult {
  const raw = String(peakMonthsText || "").trim();
  if (!raw || /全年|平稳|无明显|四季/.test(raw)) {
    return {
      daysToPeak: null,
      inPeakNow: false,
      isSteadyAllYear: true,
      startMonth: null,
      endMonth: null,
      activeMonths: [],
      statusText: "全年平稳，无单季备货红线",
    };
  }

  let activeMonths: number[] = [];
  let startMonth: number | null = null;
  let endMonth: number | null = null;

  // Match range patterns like "10-2月", "5~8月", "10至12月", "10 - 2"
  const rangeMatch = raw.match(/(\d{1,2})\s*[-~～至到–—]\s*(\d{1,2})/);
  if (rangeMatch) {
    const s = Number(rangeMatch[1]);
    const e = Number(rangeMatch[2]);
    if (s >= 1 && s <= 12 && e >= 1 && e <= 12) {
      startMonth = s;
      endMonth = e;
      if (s <= e) {
        for (let m = s; m <= e; m += 1) activeMonths.push(m);
      } else {
        for (let m = s; m <= 12; m += 1) activeMonths.push(m);
        for (let m = 1; m <= e; m += 1) activeMonths.push(m);
      }
    }
  } else {
    // Match comma/dunhao separated or single month like "11、12、1月" or "6月"
    const nums = Array.from(raw.matchAll(/\d{1,2}/g))
      .map((m) => Number(m[0]))
      .filter((n) => n >= 1 && n <= 12);
    if (nums.length > 0) {
      activeMonths = Array.from(new Set(nums));
      startMonth = nums[0];
      endMonth = nums[nums.length - 1];
    }
  }

  if (activeMonths.length === 0 || startMonth === null) {
    return {
      daysToPeak: null,
      inPeakNow: false,
      isSteadyAllYear: false,
      startMonth: null,
      endMonth: null,
      activeMonths: [],
      statusText: "未识别到有效旺季月份格式（示例：10-2月）",
    };
  }

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const currentMonth = today.getMonth() + 1;

  if (activeMonths.includes(currentMonth)) {
    return {
      daysToPeak: 0,
      inPeakNow: true,
      isSteadyAllYear: false,
      startMonth,
      endMonth,
      activeMonths,
      statusText: "当前正值旺季",
    };
  }

  // Compute exact calendar days to the 1st of the next peak start month
  const targetYear =
    startMonth > currentMonth ? today.getFullYear() : today.getFullYear() + 1;
  const targetDate = new Date(targetYear, startMonth - 1, 1);
  const diffDays = Math.max(
    0,
    Math.round((targetDate.getTime() - today.getTime()) / 86_400_000)
  );

  return {
    daysToPeak: diffDays,
    inPeakNow: false,
    isSteadyAllYear: false,
    startMonth,
    endMonth,
    activeMonths,
    statusText: `距下个旺季（${targetYear}年${startMonth}月1日）约 ${diffDays} 天`,
  };
}

/**
 * Unified seasonality auto-inference:
 * Priority 1: Google Trends points -> Priority 2: Product/keyword semantics -> Dynamic daysToPeak.
 */
export function inferSeasonality(params: {
  trendPoints?: SeasonalityPoint[] | null;
  name?: string;
  ukKeyword?: string;
  deKeyword?: string;
  now?: Date;
}): InferredSeasonality {
  const fromTrend = inferPeakMonthsFromTrend(params.trendPoints);
  const peakInfo = fromTrend
    ? { peakMonths: fromTrend.peakMonths, source: "trend" as const, reason: fromTrend.reason }
    : inferPeakMonthsFromKeywords({
        name: params.name,
        ukKeyword: params.ukKeyword,
        deKeyword: params.deKeyword,
      });

  const daysCalc = calculateDaysToPeak(peakInfo.peakMonths, params.now);

  return {
    peakMonths: peakInfo.peakMonths,
    daysToPeak: daysCalc.daysToPeak,
    inPeakNow: daysCalc.inPeakNow,
    isSteadyAllYear: daysCalc.isSteadyAllYear,
    source: peakInfo.source,
    reason: peakInfo.reason,
    statusText: daysCalc.statusText,
  };
}
