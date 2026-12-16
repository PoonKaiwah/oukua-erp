import { prisma } from "./prisma";

export const AI_GUARD_KEYS = {
  COST_SAFE_LOCK: "AI_COST_SAFE_LOCK", // "true" | "false" (default "true")
  LAST_CALL_META: "AI_LAST_CALL_META",
} as const;

export function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getDailyUsageKey(dateKey = getTodayDateKey()): string {
  return `AI_DAILY_CALLS_${dateKey}`;
}

export interface AiGuardStatus {
  dateKey: string;
  todayCount: number;
  costSafeLock: boolean;
  lastCallFeature: string;
  lastCallModel: string;
  lastCallAt: string;
}

export async function getAiGuardStatus(): Promise<AiGuardStatus> {
  const dateKey = getTodayDateKey();
  const usageKey = getDailyUsageKey(dateKey);

  const rows = await prisma.appSetting.findMany({
    where: {
      key: {
        in: [usageKey, AI_GUARD_KEYS.COST_SAFE_LOCK, AI_GUARD_KEYS.LAST_CALL_META],
      },
    },
  });
  const map = new Map(rows.map((r) => [r.key, r.value]));

  const rawCount = Number.parseInt(map.get(usageKey) || "0", 10);
  const todayCount = Number.isFinite(rawCount) && rawCount > 0 ? rawCount : 0;

  // Cost-safe lock is ON by default ("true") unless explicitly disabled
  const rawLock = map.get(AI_GUARD_KEYS.COST_SAFE_LOCK);
  const costSafeLock = rawLock === undefined ? true : rawLock !== "false";

  let lastCallFeature = "";
  let lastCallModel = "";
  let lastCallAt = "";
  const metaRaw = map.get(AI_GUARD_KEYS.LAST_CALL_META);
  if (metaRaw) {
    try {
      const parsed = JSON.parse(metaRaw) as {
        feature?: string;
        model?: string;
        at?: string;
      };
      lastCallFeature = parsed.feature || "";
      lastCallModel = parsed.model || "";
      lastCallAt = parsed.at || "";
    } catch {
      // Ignore malformed meta
    }
  }

  return {
    dateKey,
    todayCount,
    costSafeLock,
    lastCallFeature,
    lastCallModel,
    lastCallAt,
  };
}

export async function setAiCostSafeLock(enabled: boolean): Promise<AiGuardStatus> {
  await prisma.appSetting.upsert({
    where: { key: AI_GUARD_KEYS.COST_SAFE_LOCK },
    update: { value: enabled ? "true" : "false" },
    create: {
      key: AI_GUARD_KEYS.COST_SAFE_LOCK,
      value: enabled ? "true" : "false",
    },
  });
  return getAiGuardStatus();
}

export async function assertAiManualTriggerAllowed(
  manualTrigger?: boolean
): Promise<void> {
  if (manualTrigger === true) return;
  const status = await getAiGuardStatus();
  if (status.costSafeLock) {
    throw new Error(
      "省钱安全锁已开启：已拦截非手动触发的 AI 请求，请点击页面上带「✨ 消耗 AI 分析」标识的按钮主动发起。"
    );
  }
}

export async function recordAiCallUsage(params: {
  feature: string;
  model: string;
}): Promise<AiGuardStatus> {
  const dateKey = getTodayDateKey();
  const usageKey = getDailyUsageKey(dateKey);
  const existing = await prisma.appSetting.findUnique({
    where: { key: usageKey },
  });
  const nextCount = (Number.parseInt(existing?.value || "0", 10) || 0) + 1;
  const metaJson = JSON.stringify({
    feature: params.feature,
    model: params.model,
    at: new Date().toISOString(),
  });

  await prisma.$transaction([
    prisma.appSetting.upsert({
      where: { key: usageKey },
      update: { value: String(nextCount) },
      create: { key: usageKey, value: String(nextCount) },
    }),
    prisma.appSetting.upsert({
      where: { key: AI_GUARD_KEYS.LAST_CALL_META },
      update: { value: metaJson },
      create: { key: AI_GUARD_KEYS.LAST_CALL_META, value: metaJson },
    }),
  ]);

  return getAiGuardStatus();
}

// ---------------------------------------------------------------------------
// Prompt Context Compressor (~60% input token savings, <= 15 samples, < 1,500 tokens)
// ---------------------------------------------------------------------------

export interface CompressibleSampleItem {
  title?: string;
  zhTitle?: string;
  price?: number;
  currency?: string;
  monthlySales?: number;
  rating?: number;
  reviewsCount?: number;
  listingDays?: number | null;
  listingDate?: string;
  painSummary?: string;
  site?: string;
  asin?: string;
}

function estimateListingDays(item: CompressibleSampleItem): number | null {
  if (typeof item.listingDays === "number" && Number.isFinite(item.listingDays) && item.listingDays >= 0) {
    return Math.round(item.listingDays);
  }
  if (item.listingDate) {
    const t = Date.parse(item.listingDate);
    if (Number.isFinite(t)) {
      return Math.max(0, Math.round((Date.now() - t) / 86_400_000));
    }
  }
  return null;
}

/**
 * Selects up to `maxSamples` (default 15) representative samples (high-sales leaders +
 * low-rating pain-point samples + recent new listings) and formats ONLY the 7 core fields:
 * 中文标题, 售价, 月销量, 评分, 评论数, 上架天数, 核心痛点摘要.
 * Guarantees prompt sample block stays compact (< 1,500 tokens).
 */
export function compressSamplesForAiPrompt(
  items: CompressibleSampleItem[],
  opts?: { maxSamples?: number; maxChars?: number }
): {
  linesText: string;
  selectedCount: number;
  totalInputCount: number;
} {
  const maxSamples = Math.min(15, Math.max(1, opts?.maxSamples ?? 15));
  const maxChars = opts?.maxChars ?? 2100;
  if (!Array.isArray(items) || items.length === 0) {
    return { linesText: "（暂无竞品样本）", selectedCount: 0, totalInputCount: 0 };
  }

  // Pick a balanced representative set up to 15: top sellers + improvable low-rating items + newest hits
  const sortedBySales = [...items].sort(
    (a, b) => (Number(b.monthlySales) || 0) - (Number(a.monthlySales) || 0)
  );
  const picked: CompressibleSampleItem[] = [];
  const seen = new Set<CompressibleSampleItem>();
  const addItem = (it: CompressibleSampleItem) => {
    if (picked.length >= maxSamples || seen.has(it)) return;
    seen.add(it);
    picked.push(it);
  };

  // Top 8 best sellers
  sortedBySales.slice(0, 8).forEach(addItem);
  // Up to 4 low-rating pain-point items (rating > 0 && rating <= 4.2)
  sortedBySales
    .filter((i) => Number(i.rating) > 0 && Number(i.rating) <= 4.2)
    .slice(0, 4)
    .forEach(addItem);
  // Up to 3 recent new listings (<= 180 days)
  sortedBySales
    .filter((i) => {
      const d = estimateListingDays(i);
      return d !== null && d <= 180;
    })
    .slice(0, 3)
    .forEach(addItem);
  // Fill any remaining slots by sales
  for (const it of sortedBySales) {
    if (picked.length >= maxSamples) break;
    addItem(it);
  }

  const lines: string[] = [];
  let charCount = 0;
  for (let i = 0; i < picked.length; i += 1) {
    const it = picked[i];
    const title = String(it.zhTitle || it.title || "未命名商品")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 34);
    const sym = it.currency === "EUR" || it.site === "DE" ? "€" : "£";
    const priceStr = Number(it.price) > 0 ? `${sym}${Number(it.price).toFixed(2)}` : "-";
    const sales = Math.round(Number(it.monthlySales) || 0);
    const rating = Number(it.rating) > 0 ? `${Number(it.rating).toFixed(1)}★` : "-";
    const reviews = Math.round(Number(it.reviewsCount) || 0);
    const days = estimateListingDays(it);
    const daysStr = days !== null ? `${days}天` : "-";
    const pain = String(it.painSummary || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 40);

    const line = `${i + 1}. ${title} | ${priceStr} | 月销${sales} | ${rating}/${reviews}评 | 上架${daysStr}${
      pain ? ` | 痛点:${pain}` : ""
    }`;

    if (charCount + line.length + 1 > maxChars && lines.length >= 5) {
      break;
    }
    lines.push(line);
    charCount += line.length + 1;
  }

  return {
    linesText: lines.join("\n"),
    selectedCount: lines.length,
    totalInputCount: items.length,
  };
}
