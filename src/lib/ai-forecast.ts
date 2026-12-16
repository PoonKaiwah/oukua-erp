import type { InspirationIdea } from "@prisma/client";
import { prisma } from "./prisma";
import {
  AI_PROVIDER_PRESETS,
  GEMINI_4_ROLE_MODELS,
  getAiConnectedLabel,
  getThinkingLevelForProfile,
  normalizeAiProvider,
  resolveGeminiModelForProfile,
  sanitizeModelId,
  type AiConfigSummary,
  type AiProviderId,
  type AiTaskProfile,
} from "./ai-config";
import {
  postJsonWithOptionalProxy,
  resolveEffectiveProxyUrl,
} from "./proxy-fetch";
import {
  buildCardCycleMeta,
  resolveForwardWindow,
  type ForwardWindowInfo,
} from "./cycle-meta";
import { calculateDaysToPeak } from "./seasonality";
import {
  assertAiManualTriggerAllowed,
  recordAiCallUsage,
} from "./ai-guard";
import type {
  RadarDomainCategory,
  RadarMarket,
  RecommendedProductIdea,
  TermIntent,
  TrendingIdeaCard,
} from "./trending-engine";
import type { KeywordExpandResponse } from "./keyword-expand";

export const AI_SETTING_KEYS = {
  PROVIDER: "AI_PROVIDER",
  API_KEY: "AI_API_KEY",
  BASE_URL: "AI_BASE_URL",
  MODEL: "AI_MODEL",
} as const;

export interface ResolvedAiCredentials {
  configured: boolean;
  provider: AiProviderId;
  providerLabel: string;
  apiKey: string;
  baseUrl: string;
  model: string;
  source: "db" | "env" | "none";
}

function maskSecret(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
  }
  return `${trimmed.slice(0, 4)}••••••${trimmed.slice(-4)}`;
}

export function normalizeUkTermKey(rawTerm: string): string {
  return String(rawTerm || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeTargetMonthsKey(rawMonths: string): string {
  const s = String(rawMonths || "").trim();
  if (!s || /全年|平稳|常青/.test(s)) return "全年平稳";
  const range = s.match(/(\d{1,2})\s*[-–—~～至到]\s*(\d{1,2})/);
  if (range) {
    return `${Number(range[1])}-${Number(range[2])}月`;
  }
  const single = s.match(/(\d{1,2})/);
  if (single) return `${Number(single[1])}月`;
  return s;
}

export function buildOriginBadge(
  provider: AiProviderId,
  model?: string,
  baseUrl?: string
): string {
  if (provider === "gemini") return "✨ Gemini AI 推演";
  if (provider === "openai") return "✨ ChatGPT 推演";
  const hint = `${model || ""} ${baseUrl || ""}`.toLowerCase();
  if (hint.includes("deepseek")) return "✨ DeepSeek AI 推演";
  if (hint.includes("qwen")) return "✨ 通义千问 AI 推演";
  if (hint.includes("claude")) return "✨ Claude AI 推演";
  return "✨ 自定义 AI 推演";
}

export async function resolveAiCredentials(): Promise<ResolvedAiCredentials> {
  const rows = await prisma.appSetting.findMany({
    where: { key: { in: Object.values(AI_SETTING_KEYS) } },
  });
  const map = new Map(rows.map((r) => [r.key, r.value.trim()]));

  const dbProviderRaw = map.get(AI_SETTING_KEYS.PROVIDER);
  const dbKey = map.get(AI_SETTING_KEYS.API_KEY) || "";
  const dbBaseUrl = map.get(AI_SETTING_KEYS.BASE_URL) || "";
  const dbModel = map.get(AI_SETTING_KEYS.MODEL) || "";

  let provider: AiProviderId = normalizeAiProvider(dbProviderRaw);
  let apiKey = dbKey;
  let source: "db" | "env" | "none" = dbKey ? "db" : "none";

  if (!apiKey) {
    if (process.env.GEMINI_API_KEY?.trim()) {
      provider = "gemini";
      apiKey = process.env.GEMINI_API_KEY.trim();
      source = "env";
    } else if (process.env.OPENAI_API_KEY?.trim()) {
      provider = "openai";
      apiKey = process.env.OPENAI_API_KEY.trim();
      source = "env";
    }
  }

  const preset = AI_PROVIDER_PRESETS[provider];
  const baseUrl = dbBaseUrl || preset.defaultBaseUrl;
  const model = sanitizeModelId(dbModel || preset.defaultModel, provider);

  return {
    configured: Boolean(apiKey),
    provider,
    providerLabel: apiKey ? getAiConnectedLabel(provider) : "未配置 AI 引擎",
    apiKey,
    baseUrl,
    model,
    source,
  };
}

export async function getAiConfigSummary(): Promise<AiConfigSummary> {
  const resolved = await resolveAiCredentials();
  return {
    configured: resolved.configured,
    provider: resolved.provider,
    providerLabel: resolved.providerLabel,
    model: resolved.model,
    baseUrl: resolved.baseUrl,
    maskedApiKey: resolved.apiKey ? maskSecret(resolved.apiKey) : "",
    source: resolved.source,
  };
}

export interface AiForecastResponse {
  mode: "ai_live" | "sqlite_pool" | "builtin_kb";
  provider: AiProviderId | "builtin";
  providerLabel: string;
  model: string;
  proxyUsed: boolean;
  windowInfo: ForwardWindowInfo;
  summary: string;
  notice?: string;
  aiPoolCount: number; // Persisted AI ideas in current window
  builtinCount: number; // Built-in seasonal KB ideas merged in current window
  totalStoredCount: number; // Total AI ideas persisted across all windows in SQLite
  addedCount?: number; // Newly inserted into SQLite on POST
  updatedCount?: number; // Deduplicated & updated in SQLite on POST
  updatedAt: string;
  items: TrendingIdeaCard[];
}

function extractJsonObject(rawText: string): unknown {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error("AI 返回内容非合法 JSON 结构");
  }
}

function normalizeCategory(raw: unknown): RadarDomainCategory {
  const s = String(raw || "").toUpperCase();
  if (
    s === "HOME_LIVING" ||
    s === "HEALTH_CARE" ||
    s === "OUTDOOR_TRAVEL" ||
    s === "FESTIVAL_SOCIAL" ||
    s === "ENERGY_TECH"
  ) {
    return s;
  }
  return "HOME_LIVING";
}

function normalizeIntent(raw: unknown): TermIntent {
  const s = String(raw || "").toUpperCase();
  if (s === "PAIN_SCENE" || s === "TREND_TOPIC" || s === "DIRECT_PRODUCT") {
    return s;
  }
  return "PAIN_SCENE";
}

function parsePriceNumber(val: unknown, fallback: number): number {
  const n = Number(val);
  if (Number.isFinite(n) && n >= 4 && n <= 500) {
    return Math.round(n * 100) / 100;
  }
  return fallback;
}

function safeParseRecommendedProducts(rawJson: string): RecommendedProductIdea[] {
  try {
    const arr = JSON.parse(rawJson);
    return Array.isArray(arr) ? (arr as RecommendedProductIdea[]) : [];
  } catch {
    return [];
  }
}

function rowMatchesTargetWindow(
  row: InspirationIdea,
  windowInfo: ForwardWindowInfo
): boolean {
  const targetMonthsSet = new Set(windowInfo.months);
  if (row.targetSalesMonthsKey === normalizeTargetMonthsKey(windowInfo.shortRangeLabel)) {
    return true;
  }
  const parsed = calculateDaysToPeak(row.targetSalesMonths || row.peakMonths);
  if (parsed.activeMonths.length > 0) {
    return parsed.activeMonths.some((m) => targetMonthsSet.has(m));
  }
  return false;
}

function mapDbRowToCard(
  row: InspirationIdea,
  requestedMarket: RadarMarket
): TrendingIdeaCard {
  const heatIndex =
    requestedMarket === "UK"
      ? row.ukHeatIndex
      : requestedMarket === "DE"
      ? row.deHeatIndex
      : Math.round((row.ukHeatIndex + row.deHeatIndex) / 2);

  const displayTerm =
    requestedMarket === "UK"
      ? row.ukTerm
      : requestedMarket === "DE"
      ? row.deTerm || row.ukTerm
      : row.deTerm
      ? `${row.ukTerm} / ${row.deTerm}`
      : row.ukTerm;

  const cycleMeta = buildCardCycleMeta(
    {
      cycleType: row.cycleType === "EVERGREEN" ? "EVERGREEN" : "SEASONAL",
      targetSalesMonths: row.targetSalesMonths,
      peakMonths: row.peakMonths,
      trendStatus:
        (row.trendStatus as TrendingIdeaCard["trendStatus"]) || "SEASONAL",
    },
    new Date()
  );

  const originType =
    row.originType === "gemini" ||
    row.originType === "openai" ||
    row.originType === "custom"
      ? row.originType
      : "builtin";

  return {
    id: `pool-${row.id}`,
    term: displayTerm,
    ukTerm: row.ukTerm,
    deTerm: row.deTerm || row.ukTerm,
    zhTitle: row.zhTitle,
    termIntent: normalizeIntent(row.termIntent),
    market: requestedMarket,
    category: normalizeCategory(row.category),
    heatIndex,
    ukHeatIndex: row.ukHeatIndex,
    deHeatIndex: row.deHeatIndex,
    surgePct: row.surgePct,
    volumeLabel: row.volumeLabel,
    surgeLabel: `+${row.surgePct}%`,
    growthBadge: `${row.volumeLabel} · +${row.surgePct}%`,
    sourceLabel: row.originModel
      ? `${row.originBadge} · ${row.originModel}`
      : row.originBadge,
    trendStatus:
      (row.trendStatus as TrendingIdeaCard["trendStatus"]) || "SEASONAL",
    peakMonths: row.peakMonths || row.targetSalesMonths,
    ...cycleMeta,
    originType,
    originBadge: row.originBadge || "✨ AI 推演",
    originModel: row.originModel || undefined,
    savedAt: row.updatedAt.toISOString(),
    historicalRiseLogic: row.historicalRiseLogic,
    contextNote: row.contextNote,
    recommendedProducts: safeParseRecommendedProducts(
      row.recommendedProductsJson
    ),
  };
}

/**
 * Persist AI-forecasted cards into local SQLite `inspiration_ideas`, deduplicating by
 * `(ukTermKey + targetSalesMonthsKey)` — updates existing entries and inserts brand-new ones.
 */
export async function upsertForecastIdeasToPool(params: {
  items: TrendingIdeaCard[];
  originType: "gemini" | "openai" | "custom" | "builtin";
  originBadge: string;
  originModel: string;
  defaultTargetMonths: string;
}): Promise<{ addedCount: number; updatedCount: number }> {
  const { items, originType, originBadge, originModel, defaultTargetMonths } =
    params;
  let addedCount = 0;
  let updatedCount = 0;

  for (const item of items) {
    const ukTerm = (item.ukTerm || item.term || "").trim();
    if (!ukTerm) continue;
    const ukTermKey = normalizeUkTermKey(ukTerm);
    const targetSalesMonths = (
      item.targetSalesMonths ||
      item.peakMonths ||
      defaultTargetMonths
    ).trim();
    const targetSalesMonthsKey = normalizeTargetMonthsKey(targetSalesMonths);
    if (!ukTermKey) continue;

    const existing = await prisma.inspirationIdea.findUnique({
      where: {
        ukTermKey_targetSalesMonthsKey: {
          ukTermKey,
          targetSalesMonthsKey,
        },
      },
      select: { id: true },
    });

    const dataPayload = {
      ukTerm,
      deTerm: (item.deTerm || ukTerm).trim(),
      zhTitle: item.zhTitle,
      termIntent: item.termIntent,
      market: item.market,
      category: item.category,
      heatIndex: item.heatIndex,
      ukHeatIndex: item.ukHeatIndex,
      deHeatIndex: item.deHeatIndex,
      surgePct: item.surgePct,
      volumeLabel: item.volumeLabel,
      trendStatus: item.trendStatus,
      peakMonths: item.peakMonths || targetSalesMonths,
      targetSalesMonths,
      latestShipMonth: item.latestShipMonth || "",
      cycleType: item.cycleType || "SEASONAL",
      cycleBadge: item.cycleBadge || "",
      historicalRiseLogic: item.historicalRiseLogic || "",
      contextNote: item.contextNote || "",
      recommendedProductsJson: JSON.stringify(item.recommendedProducts ?? []),
      originType,
      originBadge,
      originModel,
    };

    if (existing) {
      await prisma.inspirationIdea.update({
        where: { id: existing.id },
        data: dataPayload,
      });
      updatedCount += 1;
    } else {
      await prisma.inspirationIdea.create({
        data: {
          ukTermKey,
          targetSalesMonthsKey,
          ...dataPayload,
        },
      });
      addedCount += 1;
    }
  }

  return { addedCount, updatedCount };
}

function rowMatchesMarket(
  row: InspirationIdea,
  requestedMarket: RadarMarket
): boolean {
  if (requestedMarket === "UK") {
    if (row.market === "DE") return false;
    if (row.market === "UK") return true;
    return row.deHeatIndex - row.ukHeatIndex < 6;
  }
  if (requestedMarket === "DE") {
    if (row.market === "UK") return false;
    if (row.market === "DE") return true;
    return row.ukHeatIndex - row.deHeatIndex < 6;
  }
  // UK_DE dual-site resonance: prefer UK_DE records or balanced entries
  if (row.market === "UK_DE") return true;
  return Math.abs(row.ukHeatIndex - row.deHeatIndex) <= 6;
}

/**
 * Load persisted SQLite AI ideas for the target sales window & selected market first,
 * then merge non-duplicate built-in seasonal KB cards so switching UK / DE / UK_DE visibly updates results.
 */
async function loadMergedInspirationPool(params: {
  market: RadarMarket;
  windowInfo: ForwardWindowInfo;
  now?: Date;
}): Promise<{
  items: TrendingIdeaCard[];
  aiPoolCount: number;
  builtinCount: number;
  totalStoredCount: number;
  existingUkTerms: string[];
}> {
  const { market, windowInfo, now = new Date() } = params;

  const allDbRows = await prisma.inspirationIdea.findMany({
    orderBy: [{ updatedAt: "desc" }, { heatIndex: "desc" }],
  });

  const matchingRows = allDbRows
    .filter((row) => rowMatchesTargetWindow(row, windowInfo))
    .filter((row) => rowMatchesMarket(row, market))
    .sort((a, b) => {
      const aExact = a.market === market ? 1 : 0;
      const bExact = b.market === market ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      const aHeat =
        market === "UK"
          ? a.ukHeatIndex
          : market === "DE"
          ? a.deHeatIndex
          : Math.round((a.ukHeatIndex + a.deHeatIndex) / 2);
      const bHeat =
        market === "UK"
          ? b.ukHeatIndex
          : market === "DE"
          ? b.deHeatIndex
          : Math.round((b.ukHeatIndex + b.deHeatIndex) / 2);
      if (aHeat !== bHeat) return bHeat - aHeat;
      return b.updatedAt.getTime() - a.updatedAt.getTime();
    });

  const aiCards = matchingRows.map((row) => mapDbRowToCard(row, market));

  // Pure real SQLite data only: never inject hardcoded/mock built-in cards
  return {
    items: aiCards,
    aiPoolCount: aiCards.length,
    builtinCount: 0,
    totalStoredCount: allDbRows.length,
    existingUkTerms: matchingRows.map((r) => r.ukTerm),
  };
}

function buildForecastPrompt(
  market: RadarMarket,
  windowInfo: ForwardWindowInfo,
  existingUkTerms: string[]
): string {
  const marketGuidance =
    market === "UK"
      ? "亚马逊英国站（UK，纯英式英语 en-GB 拼写与英国本地消费习惯，如 Bank Holiday、英国母亲节 3月、花园庭院、老式房屋痛点，定价以英镑 £ 为主，ukHeatIndex 应显著高于 deHeatIndex）"
      : market === "DE"
      ? "亚马逊德国站（DE，地道德语复合词 de-DE 与德国本地消费习惯，如 Balkon/Garten、Grillsaison、Stoßlüften、Ostern、Schulanfang、高品质耐用环保诉求，定价以欧元 € 为主，deHeatIndex 应显著高于 ukHeatIndex）"
      : "亚马逊英国站（UK）与德国站（DE）双站共振（要求同时在英德两站均具备高需求、英德双语核心词齐全、ukHeatIndex 与 deHeatIndex 均衡偏高）";

  const avoidBlock =
    existingUkTerms.length > 0
      ? `\n\n【去重探索要求】本地灵感池中已沉淀以下词条，请尽量避开重复，优先探索尚未覆盖的细分生活痛点、小众高频场景或新趋势品类：\n- ${existingUkTerms
          .slice(0, 25)
          .join("\n- ")}`
      : "";

  const todayIso = new Date().toISOString().slice(0, 10);
  return `你是一名深耕亚马逊英国站（UK）和德国站（DE）10年的跨境电商选品专家，精通海运备货周期（提前 3-6 个月选品与备货）、欧洲气候规律与英德节日消费图谱。

当前真实系统日期：${todayIso}（${windowInfo.currentYear}年${windowInfo.currentMonth}月）。
目标销售窗口：${windowInfo.windowLabel}（对应月份：${windowInfo.shortRangeLabel}，${windowInfo.recommendedShipLabel}）。
目标站点重点：${marketGuidance}。${avoidBlock}

请推演 6-8 个在【${windowInfo.windowLabel}】需求将显著攀升的英德细分选品方向，优先选择适合中小卖家、轻小/海运友好、客单价 £14-£35 / €16-£39、可微创新的高潜力品类，覆盖家居生活(HOME_LIVING)、健康与个护(HEALTH_CARE)、户外与出行(OUTDOOR_TRAVEL)、节日与社交(FESTIVAL_SOCIAL)、能源与数码(ENERGY_TECH)多个领域。

严格返回如下纯 JSON 对象（不要任何多余说明文字）：
{
  "summary": "一句简明扼要的本季海运选品总览（30-60字）",
  "items": [
    {
      "ukTerm": "地道英国核心搜索词(en-GB)",
      "deTerm": "地道德国核心复合词(de-DE)",
      "zhTitle": "简短中文场景/品类名（10-18字）",
      "termIntent": "PAIN_SCENE | TREND_TOPIC | DIRECT_PRODUCT",
      "category": "HOME_LIVING | HEALTH_CARE | OUTDOOR_TRAVEL | FESTIVAL_SOCIAL | ENERGY_TECH",
      "ukHeatIndex": 92,
      "deHeatIndex": 90,
      "surgePct": 360,
      "volumeLabel": "180K+ 季搜",
      "targetSalesMonths": "${windowInfo.shortRangeLabel}",
      "latestShipMonth": "${windowInfo.recommendedShipLabel}",
      "historicalRiseLogic": "结合英德历年气候/节日节点，说明为什么在目标月份需求必然拉升（35-70字）",
      "contextNote": "合规提醒、竞争门槛或海运装箱建议（25-55字）",
      "recommendedProducts": [
        {
          "name": "具体实体商品中文名",
          "buyingReason": "为什么搜该词的买家会买这款商品（25-45字）",
          "sellingPoint": "针对老款差评的具体微创新卖点（25-45字）",
          "ukPriceRange": "£16.99 - £24.99",
          "dePriceRange": "€18.99 - €27.99",
          "ukSuggestedPrice": 19.99,
          "deSuggestedPrice": 22.99,
          "ukKeyword": "具体英国商品长尾词",
          "deKeyword": "具体德国商品长尾词"
        }
      ]
    }
  ]
}`;
}

class RemoteAiHttpError extends Error {
  httpStatus: number;
  rawDetail: string;
  constructor(message: string, httpStatus: number, rawDetail = "") {
    super(message);
    this.httpStatus = httpStatus;
    this.rawDetail = rawDetail;
  }
}

// Short-lived per-(key, model) quota cooldown to avoid repeatedly burning 429 latency on 0-quota models
const geminiQuotaCooldown = new Map<
  string,
  { until: number; summary: string }
>();

function parseGoogleQuota429Info(rawText: string, fallbackModel?: string): {
  model?: string;
  quotaValue?: string;
  retrySeconds?: number;
  friendlyMessage: string;
} | null {
  try {
    const parsed = JSON.parse(rawText) as {
      error?: {
        message?: string;
        details?: Array<{
          "@type"?: string;
          retryDelay?: string;
          violations?: Array<{
            quotaValue?: string;
            quotaDimensions?: { model?: string };
          }>;
        }>;
      };
    };
    const errMsg = parsed?.error?.message || "";
    const details = Array.isArray(parsed?.error?.details)
      ? parsed.error.details
      : [];
    let quotaValue: string | undefined;
    let model = fallbackModel;
    let retrySeconds: number | undefined;

    for (const d of details) {
      if (Array.isArray(d.violations) && d.violations.length > 0) {
        const v = d.violations[0];
        if (v.quotaValue !== undefined) quotaValue = String(v.quotaValue);
        if (v.quotaDimensions?.model) model = v.quotaDimensions.model;
      }
      if (typeof d.retryDelay === "string") {
        const m = d.retryDelay.match(/(\d+(?:\.\d+)?)s/i);
        if (m) retrySeconds = Math.ceil(Number(m[1]));
      }
    }

    if (!quotaValue && /limit:\s*0\b/i.test(errMsg)) {
      quotaValue = "0";
    }

    const waitHint =
      retrySeconds && retrySeconds >= 3600
        ? `约 ${(retrySeconds / 3600).toFixed(1)} 小时后重置`
        : retrySeconds && retrySeconds >= 60
        ? `约 ${Math.ceil(retrySeconds / 60)} 分钟后重试`
        : retrySeconds
        ? `约 ${retrySeconds} 秒后重试`
        : "请稍后重试";

    const modelText = model ? `（${model}）` : "";
    const quotaDesc =
      quotaValue === "0"
        ? `当前密钥的免费层对该模型${modelText}未开放额度（配额上限为 0）`
        : quotaValue
        ? `当前免费层配额已用尽${modelText}：今日上限 ${quotaValue} 次，${waitHint}`
        : `Google AI Studio 配额已达上限${modelText}（${waitHint}）`;

    return {
      model,
      quotaValue,
      retrySeconds,
      friendlyMessage: `${quotaDesc}。建议在 Google AI Studio 为项目绑定计费账号开通按量额度，或在右上角「API 设置」切换为 OpenAI / DeepSeek / 中转兼容接口。`,
    };
  } catch {
    return null;
  }
}

function extractRemoteErrorMessage(rawText: string): string {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) return "";
  try {
    const parsed = JSON.parse(trimmed) as {
      error?: { message?: string; status?: string };
      message?: string;
    };
    const msg = parsed?.error?.message || parsed?.message || "";
    if (msg) return msg.slice(0, 180);
  } catch {
    // Non-JSON response body
  }
  return trimmed.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
}

function formatNetworkFailureHint(params: {
  providerName: string;
  status: number;
  error?: string;
  bodyText?: string;
  proxyUsed: boolean;
  modelName?: string;
}): string {
  const { providerName, status, error, bodyText, proxyUsed, modelName } = params;
  if (status === 0) {
    const errLower = String(error || "").toLowerCase();
    if (proxyUsed && (errLower.includes("econnrefused") || errLower.includes("connect"))) {
      return `${providerName} 代理连接被拒绝（${error}），请确认本机代理软件已开启且 HTTP 端口填写正确`;
    }
    if (!proxyUsed) {
      return `${providerName} 连接超时（未配置本地代理）：请在「API 设置」上方填写本机 HTTP 代理地址（如 http://127.0.0.1:7890）后再试`;
    }
    return `${providerName} 通过代理请求超时（${error || "timeout"}），请检查代理节点是否可访问 Google/OpenAI`;
  }
  if (status === 429 && bodyText) {
    const qInfo = parseGoogleQuota429Info(bodyText, modelName);
    if (qInfo) return qInfo.friendlyMessage;
  }
  const detail = extractRemoteErrorMessage(bodyText || "");
  return `${providerName} 返回 HTTP ${status}${detail ? `：${detail}` : ""}`;
}

function extractGeminiCandidateText(rawJsonText: string): string {
  const parsed = JSON.parse(rawJsonText) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string; thought?: boolean }>;
      };
    }>;
  };
  const parts = parsed.candidates?.[0]?.content?.parts || [];
  // Prefer final non-thought text parts (Gemini 4 models may emit thought blocks before answer text)
  const answerParts = parts
    .filter((p) => !p.thought && typeof p.text === "string" && p.text.trim())
    .map((p) => p.text!.trim());
  if (answerParts.length > 0) return answerParts.join("\n");
  const fallbackParts = parts
    .filter((p) => typeof p.text === "string" && p.text.trim())
    .map((p) => p.text!.trim());
  return fallbackParts[fallbackParts.length - 1] || "";
}

async function invokeRemoteAiModel(
  creds: ResolvedAiCredentials,
  prompt: string,
  opts?: {
    timeoutMs?: number;
    proxyOverride?: string;
    expectJson?: boolean;
    taskProfile?: AiTaskProfile;
    modelOverride?: string;
    featureName?: string;
    skipUsageRecord?: boolean;
  }
): Promise<{
  text: string;
  endpointKind: string;
  proxyUsed: boolean;
  model: string;
  httpStatus: number;
}> {
  const timeoutMs = opts?.timeoutMs ?? 45000;
  const expectJson = opts?.expectJson ?? true;
  const taskProfile: AiTaskProfile = opts?.taskProfile ?? "fast";

  if (creds.provider === "gemini") {
    // Strictly respect configured low-cost model (default: gemini-4-hydrogen) without silent upgrade
    const effectiveModel = opts?.modelOverride
      ? sanitizeModelId(opts.modelOverride, "gemini")
      : resolveGeminiModelForProfile(creds.model, taskProfile);
    const thinkingLevel = getThinkingLevelForProfile(taskProfile);

    const generationConfig: Record<string, unknown> = {};
    if (expectJson) {
      generationConfig.responseMimeType = "application/json";
    }
    if (effectiveModel.toLowerCase().startsWith("gemini-4-")) {
      generationConfig.thinkingConfig = { thinkingLevel };
    }

    const requestBody = {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig,
    };

    // Always call Google native Gemini API endpoint directly with x-goog-api-key header (supports AQ. & AIza keys)
    const aiStudioUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      effectiveModel
    )}:generateContent`;

    const studioRes = await postJsonWithOptionalProxy(
      aiStudioUrl,
      requestBody,
      { "x-goog-api-key": creds.apiKey.trim() },
      timeoutMs,
      opts?.proxyOverride
    );

    const keyPrefix = creds.apiKey.slice(0, 10);
    if (studioRes.ok) {
      geminiQuotaCooldown.delete(`${keyPrefix}:${effectiveModel}`);
      const contentText = extractGeminiCandidateText(studioRes.text);
      if (!contentText.trim()) {
        throw new RemoteAiHttpError(
          "Gemini (Google AI Studio) 返回内容为空",
          studioRes.status,
          studioRes.text.slice(0, 300)
        );
      }
      if (!opts?.skipUsageRecord) {
        await recordAiCallUsage({
          feature: opts?.featureName || "Gemini 分析",
          model: effectiveModel,
        }).catch(() => {});
      }
      return {
        text: contentText,
        endpointKind: "Google AI Studio (原生端点)",
        proxyUsed: studioRes.proxyUsed,
        model: effectiveModel,
        httpStatus: studioRes.status,
      };
    }

    const rawDetail = extractRemoteErrorMessage(studioRes.text || studioRes.error || "");
    if (studioRes.status === 429) {
      const qInfo = parseGoogleQuota429Info(studioRes.text, effectiveModel);
      const cooldownMs =
        qInfo?.quotaValue === "0"
          ? 5 * 60 * 1000
          : Math.min(2 * 60 * 1000, Math.max(20_000, (qInfo?.retrySeconds || 45) * 1000));
      geminiQuotaCooldown.set(`${keyPrefix}:${effectiveModel}`, {
        until: Date.now() + cooldownMs,
        summary: qInfo?.friendlyMessage || "HTTP 429",
      });
      if (qInfo) {
        throw new RemoteAiHttpError(qInfo.friendlyMessage, 429, rawDetail);
      }
    }

    throw new RemoteAiHttpError(
      formatNetworkFailureHint({
        providerName: "Gemini (Google AI Studio)",
        status: studioRes.status,
        error: studioRes.error,
        bodyText: studioRes.text,
        proxyUsed: studioRes.proxyUsed,
        modelName: effectiveModel,
      }),
      studioRes.status,
      rawDetail
    );
  }

  // OpenAI or Custom OpenAI-Compatible `/chat/completions`
  const base = (creds.baseUrl || "https://api.openai.com/v1").replace(
    /\/+$/,
    ""
  );
  const endpoint = base.endsWith("/chat/completions")
    ? base
    : `${base}/chat/completions`;

  const body: Record<string, unknown> = {
    model: opts?.modelOverride?.trim() || creds.model,
    temperature: expectJson ? 0.55 : 0.2,
    messages: [
      {
        role: "system",
        content: expectJson
          ? "你是资深亚马逊英德站选品专家，仅返回严格符合要求的 JSON 对象，不要包含 Markdown 代码块之外的多余文字。"
          : "Reply briefly.",
      },
      { role: "user", content: prompt },
    ],
  };
  if (expectJson) {
    body.response_format = { type: "json_object" };
  }

  const res = await postJsonWithOptionalProxy(
    endpoint,
    body,
    {
      Authorization: `Bearer ${creds.apiKey}`,
    },
    timeoutMs,
    opts?.proxyOverride
  );

  if (!res.ok) {
    const rawDetail = extractRemoteErrorMessage(res.text || res.error || "");
    throw new RemoteAiHttpError(
      formatNetworkFailureHint({
        providerName: creds.providerLabel || "AI 接口",
        status: res.status,
        error: res.error,
        bodyText: res.text,
        proxyUsed: res.proxyUsed,
      }),
      res.status,
      rawDetail
    );
  }

  const parsed = JSON.parse(res.text) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const contentText = parsed.choices?.[0]?.message?.content || "";
  if (!contentText.trim()) {
    throw new RemoteAiHttpError("AI 接口返回内容为空", res.status);
  }
  const usedOpenAiModel = opts?.modelOverride?.trim() || creds.model;
  if (!opts?.skipUsageRecord) {
    await recordAiCallUsage({
      feature: opts?.featureName || "AI 分析",
      model: usedOpenAiModel,
    }).catch(() => {});
  }
  return {
    text: contentText,
    endpointKind: creds.provider === "openai" ? "OpenAI API" : "自定义兼容接口",
    proxyUsed: res.proxyUsed,
    model: usedOpenAiModel,
    httpStatus: res.status,
  };
}

/**
 * Lightweight live connectivity test used by 「测试连接」 in the API Settings Modal.
 */
export async function testAiConnectivity(params?: {
  provider?: AiProviderId;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  proxyOverride?: string;
}): Promise<{
  ok: boolean;
  httpStatus: number;
  latencyMs: number;
  endpointKind: string;
  model: string;
  proxyUsed: boolean;
  message: string;
  detail?: string;
}> {
  const saved = await resolveAiCredentials();
  const provider = params?.provider
    ? normalizeAiProvider(params.provider)
    : saved.provider;
  const preset = AI_PROVIDER_PRESETS[provider];
  const apiKey = params?.apiKey?.trim() || saved.apiKey;
  const rawModelInput =
    params?.model?.trim() ||
    (provider === saved.provider ? saved.model : preset.defaultModel);
  const model = sanitizeModelId(rawModelInput, provider);
  const baseUrl =
    params?.baseUrl?.trim() ||
    (provider === saved.provider ? saved.baseUrl : preset.defaultBaseUrl);

  if (!apiKey) {
    return {
      ok: false,
      httpStatus: 0,
      latencyMs: 0,
      endpointKind: preset.label,
      model,
      proxyUsed: false,
      message: "尚未填写或保存 API Key，请先输入密钥（支持 AQ. 或 AIza 开头）后再测试连接。",
    };
  }

  const creds: ResolvedAiCredentials = {
    configured: true,
    provider,
    providerLabel: getAiConnectedLabel(provider),
    apiKey,
    baseUrl,
    model,
    source: params?.apiKey?.trim() ? "db" : saved.source,
  };

  const t0 = Date.now();
  try {
    const out = await invokeRemoteAiModel(
      creds,
      "Reply with exactly two characters: OK",
      {
        timeoutMs: 12000,
        proxyOverride: params?.proxyOverride,
        expectJson: false,
        taskProfile: "fast",
        modelOverride: model,
        featureName: "API 连通性测试",
        skipUsageRecord: true,
      }
    );
    const latencyMs = Date.now() - t0;
    return {
      ok: true,
      httpStatus: out.httpStatus || 200,
      latencyMs,
      endpointKind: out.endpointKind,
      model: creds.model,
      proxyUsed: out.proxyUsed,
      message: `连接成功（HTTP ${out.httpStatus || 200}）！已${
        out.proxyUsed ? "通过本地代理" : "直连"
      }接通 ${out.endpointKind}（模型：${creds.model}），延迟 ${latencyMs}ms。`,
    };
  } catch (err) {
    const latencyMs = Date.now() - t0;
    const httpStatus = err instanceof RemoteAiHttpError ? err.httpStatus : 0;
    const detail = err instanceof RemoteAiHttpError ? err.rawDetail : undefined;
    const endpointKind =
      provider === "gemini" ? "Google AI Studio (原生端点)" : preset.label;
    const effectiveProxy =
      params?.proxyOverride !== undefined
        ? Boolean(params.proxyOverride)
        : Boolean((await resolveEffectiveProxyUrl()).url);
    const baseMsg =
      err instanceof Error ? err.message : "连接测试失败，请检查密钥与网络代理。";
    return {
      ok: false,
      httpStatus,
      latencyMs,
      endpointKind,
      model: creds.model,
      proxyUsed: effectiveProxy,
      message: httpStatus > 0 && !baseMsg.includes(`HTTP ${httpStatus}`)
        ? `HTTP ${httpStatus}：${baseMsg}`
        : baseMsg,
      detail,
    };
  }
}

function normalizeAiItems(
  rawObj: unknown,
  market: RadarMarket,
  windowInfo: ForwardWindowInfo,
  provider: AiProviderId,
  originBadge: string,
  model: string
): { summary: string; items: TrendingIdeaCard[] } {
  const obj = (rawObj && typeof rawObj === "object" ? rawObj : {}) as {
    summary?: unknown;
    items?: unknown[];
  };
  const rawItems = Array.isArray(obj.items) ? obj.items : [];
  const items: TrendingIdeaCard[] = [];

  rawItems.slice(0, 10).forEach((entry, idx) => {
    if (!entry || typeof entry !== "object") return;
    const e = entry as Record<string, unknown>;
    const ukTerm = String(e.ukTerm || e.term || "").trim();
    const deTerm = String(e.deTerm || e.term || "").trim();
    const zhTitle = String(e.zhTitle || "").trim();
    if (!zhTitle || (!ukTerm && !deTerm)) return;

    const ukHeat = Math.min(
      99,
      Math.max(68, Math.round(Number(e.ukHeatIndex) || 88))
    );
    const deHeat = Math.min(
      99,
      Math.max(68, Math.round(Number(e.deHeatIndex) || 86))
    );
    const heatIndex =
      market === "UK"
        ? ukHeat
        : market === "DE"
        ? deHeat
        : Math.round((ukHeat + deHeat) / 2);
    const surgePct = Math.min(
      950,
      Math.max(95, Math.round(Number(e.surgePct) || 260))
    );
    const volumeLabel = String(e.volumeLabel || "120K+ 月搜").trim();
    const rawCycleType = String(e.cycleType || "").toUpperCase();
    const isEvergreen =
      rawCycleType === "EVERGREEN" ||
      /全年|常青|平稳/.test(String(e.targetSalesMonths || ""));
    const targetSalesMonths = isEvergreen
      ? "全年平稳"
      : String(e.targetSalesMonths || windowInfo.shortRangeLabel).trim();
    const latestShipMonth = isEvergreen
      ? "随时可发海运"
      : String(e.latestShipMonth || windowInfo.recommendedShipLabel).trim();
    const trendStatus: TrendingIdeaCard["trendStatus"] = isEvergreen
      ? "STEADY"
      : String(e.trendStatus || "").toUpperCase() === "RISING"
      ? "RISING"
      : "SEASONAL";
    const cycleMeta = buildCardCycleMeta({
      cycleType: isEvergreen ? "EVERGREEN" : "SEASONAL",
      targetSalesMonths,
      latestShipMonth,
      trendStatus,
    });

    const rawProds = Array.isArray(e.recommendedProducts)
      ? e.recommendedProducts
      : [];
    const recommendedProducts = rawProds
      .slice(0, 3)
      .map((rp, pIdx) => {
        const p = (rp && typeof rp === "object" ? rp : {}) as Record<
          string,
          unknown
        >;
        const ukSug = parsePriceNumber(p.ukSuggestedPrice, 19.99);
        const deSug = parsePriceNumber(p.deSuggestedPrice, 22.99);
        return {
          id: `ai-fwd-${idx}-p${pIdx + 1}`,
          name: String(p.name || `${zhTitle} 升级款`).trim(),
          buyingReason: String(
            p.buyingReason ||
              "目标旺季临近，需求进入上升通道，针对痛点做差异化易承接转化。"
          ).trim(),
          sellingPoint: String(
            p.sellingPoint || "材质加厚升级 + 实用配件套装 + 英德双语说明"
          ).trim(),
          ukPriceRange: String(
            p.ukPriceRange ||
              `£${(ukSug - 3).toFixed(2)} - £${(ukSug + 5).toFixed(2)}`
          ).trim(),
          dePriceRange: String(
            p.dePriceRange ||
              `€${(deSug - 3).toFixed(2)} - €${(deSug + 5).toFixed(2)}`
          ).trim(),
          ukSuggestedPrice: ukSug,
          deSuggestedPrice: deSug,
          ukKeyword: String(p.ukKeyword || ukTerm).trim(),
          deKeyword: String(p.deKeyword || deTerm).trim(),
        };
      })
      .filter((p) => Boolean(p.name));

    if (recommendedProducts.length === 0) return;

    const displayTerm =
      market === "UK"
        ? ukTerm || deTerm
        : market === "DE"
        ? deTerm || ukTerm
        : `${ukTerm} / ${deTerm}`;

    items.push({
      id: `ai-fwd-${Date.now()}-${idx}`,
      term: displayTerm,
      ukTerm: ukTerm || deTerm,
      deTerm: deTerm || ukTerm,
      zhTitle,
      termIntent: normalizeIntent(e.termIntent),
      market,
      category: normalizeCategory(e.category),
      heatIndex,
      ukHeatIndex: ukHeat,
      deHeatIndex: deHeat,
      surgePct,
      volumeLabel,
      surgeLabel: `+${surgePct}%`,
      growthBadge: `${volumeLabel} · +${surgePct}%`,
      sourceLabel: `${originBadge} · ${model}`,
      trendStatus,
      peakMonths: targetSalesMonths,
      ...cycleMeta,
      originType: provider,
      originBadge,
      originModel: model,
      historicalRiseLogic: String(e.historicalRiseLogic || "").trim(),
      contextNote: String(e.contextNote || "").trim(),
      recommendedProducts,
    });
  });

  items.sort((a, b) => b.heatIndex - a.heatIndex);

  return {
    summary:
      String(obj.summary || "").trim() ||
      `${originBadge}（${model}）已完成 ${windowInfo.windowLabel} 前瞻推演，共生成 ${items.length} 个海运潜力方向。`,
    items,
  };
}

/**
 * Main entry for GET & POST /api/ai-forecast:
 * - GET (loadPoolOnly=true): Zero API cost — reads persisted SQLite AI ideas for the target
 *   window first and merges non-duplicate built-in seasonal KB cards.
 * - POST (loadPoolOnly=false): Calls configured Gemini / ChatGPT / Custom AI, automatically
 *   upserts & deduplicates into SQLite `inspiration_ideas`, then returns the full grown pool.
 */
function buildMicroInnovationForecastPrompt(
  market: RadarMarket,
  windowInfo: ForwardWindowInfo,
  existingUkTerms: string[]
): string {
  const todayIso = new Date().toISOString().slice(0, 10);
  const avoidList =
    existingUkTerms.length > 0
      ? `\n已存在词条请勿重复：\n- ${existingUkTerms.slice(0, 20).join("\n- ")}`
      : "";
  return `你是深耕北美 Kickstarter/Indiegogo 众筹爆款向亚马逊英国站（UK）与德国站（DE）降维迁移的跨境选品专家。
当前系统真实日期：${todayIso}。目标站点：${market}，目标海运窗口：${windowInfo.windowLabel}。${avoidList}

请专门挖掘 **5–6 个「已在北美众筹或家居改造市场验证、但英德站仍处蓝海的物理结构微创新品类」**，严格满足以下特征：
1. 必须包含**可折叠（Foldable / Collapsible）、可嵌套（Nestable）、免打孔（No-Drill / Adhesive / Clamp）、模块化收纳（Modular Organizer）**等明确物理结构创新；
2. 必须为纯物理结构、无电无磁、不易碎、泡重比优、适合中欧海运 45–65 天备货；
3. 每条必须附带风险提示：「⚠️ 1688 拿公模前需排查欧盟/英国外观专利」。

严格返回纯 JSON：
{
  "summary": "一句总结本批结构微创新品类的核心机会与专利避坑提醒（40-70字）",
  "items": [
    {
      "ukTerm": "地道英国核心词(en-GB)",
      "deTerm": "地道德国复合词(de-DE)",
      "zhTitle": "中文结构微创新品类标题（12-20字）",
      "termIntent": "PAIN_SCENE",
      "category": "HOME_LIVING | OUTDOOR_TRAVEL | HEALTH_CARE | FESTIVAL_SOCIAL | ENERGY_TECH",
      "ukHeatIndex": 91,
      "deHeatIndex": 89,
      "surgePct": 310,
      "volumeLabel": "95K+ 月搜",
      "cycleType": "EVERGREEN",
      "targetSalesMonths": "全年平稳",
      "latestShipMonth": "随时可发海运",
      "historicalRiseLogic": "说明北美众筹/社媒如何验证该结构痛点及向英德迁移的逻辑（35-65字）",
      "contextNote": "⚠️ 1688 拿公模前需排查欧盟/英国外观专利（附具体结构排查建议）",
      "recommendedProducts": [
        {
          "name": "具体结构微创新可售商品中文名",
          "buyingReason": "对比老式笨重公模，买单的直接痛点原因（25-45字）",
          "sellingPoint": "可折叠/免打孔/模块化等具体结构创新与海运体积优化点（25-45字）",
          "ukPriceRange": "£16.99 - £24.99",
          "dePriceRange": "€18.99 - €27.99",
          "ukSuggestedPrice": 19.99,
          "deSuggestedPrice": 22.99,
          "ukKeyword": "具体英国商品长尾词",
          "deKeyword": "具体德国商品长尾词"
        }
      ]
    }
  ]
}`;
}

export async function runForwardSeasonalForecast(params: {
  market: RadarMarket;
  targetWindow?: string | null;
  forceBuiltIn?: boolean;
  strategyMode?: "seasonal" | "micro_innovation";
  now?: Date;
}): Promise<AiForecastResponse> {
  const {
    market,
    targetWindow,
    forceBuiltIn = false,
    strategyMode = "seasonal",
    now = new Date(),
  } = params;
  const windowInfo = resolveForwardWindow(targetWindow, now);
  const proxyUsed = Boolean((await resolveEffectiveProxyUrl()).url);
  const creds = await resolveAiCredentials();
  const updatedAt = new Date().toISOString();

  // Fast read path (GET / initial load / target-month switch): zero API burn, read SQLite pool first
  if (forceBuiltIn) {
    const pool = await loadMergedInspirationPool({ market, windowInfo, now });
    const hasAiHistory = pool.aiPoolCount > 0;
    return {
      mode: hasAiHistory ? "sqlite_pool" : "builtin_kb",
      provider: creds.configured ? creds.provider : "builtin",
      providerLabel: hasAiHistory
        ? `本地灵感池（含 ${pool.aiPoolCount} 条 AI 沉淀）`
        : "内置季节周期图谱",
      model: creds.configured ? creds.model : "UK/DE 12-Month Calendar",
      proxyUsed,
      windowInfo,
      summary: hasAiHistory
        ? `已从本地 SQLite 灵感池极速加载「${windowInfo.windowLabel}」词条（已沉淀 ${pool.aiPoolCount} 条 AI 推演 + ${pool.builtinCount} 条内置周期库，零 API 额度消耗）。`
        : `已基于内置英德季节周期图谱锁定「${windowInfo.windowLabel}」销售窗口（池内 ${pool.items.length} 条；点击「AI 前瞻推演下季潜力品」可追加沉淀更多新品机会）。`,
      aiPoolCount: pool.aiPoolCount,
      builtinCount: pool.builtinCount,
      totalStoredCount: pool.totalStoredCount,
      updatedAt,
      items: pool.items,
    };
  }

  // Explicit POST AI generation path
  if (creds.configured) {
    const existingPool = await loadMergedInspirationPool({
      market,
      windowInfo,
      now,
    });
    const originBadge = buildOriginBadge(
      creds.provider,
      creds.model,
      creds.baseUrl
    );

    try {
      const prompt =
        strategyMode === "micro_innovation"
          ? buildMicroInnovationForecastPrompt(
              market,
              windowInfo,
              existingPool.existingUkTerms
            )
          : buildForecastPrompt(
              market,
              windowInfo,
              existingPool.existingUkTerms
            );
      const aiOut = await invokeRemoteAiModel(creds, prompt, {
        timeoutMs: 55000,
        expectJson: true,
        taskProfile: "deep",
        featureName:
          strategyMode === "micro_innovation" ? "结构微创新推演" : "AI 周期推演",
      });
      const usedModel = aiOut.model || creds.model;
      const parsedJson = extractJsonObject(aiOut.text);
      const effectiveBadge =
        strategyMode === "micro_innovation"
          ? "💡 结构微创新推演"
          : originBadge;
      const normalized = normalizeAiItems(
        parsedJson,
        market,
        windowInfo,
        creds.provider,
        effectiveBadge,
        usedModel
      );

      // Guarantee mandatory EU/UK design patent risk notice on every micro-innovation item
      if (strategyMode === "micro_innovation") {
        const patentTip = "⚠️ 1688 拿公模前需排查欧盟/英国外观专利";
        normalized.items = normalized.items.map((it) => ({
          ...it,
          contextNote: it.contextNote?.includes("外观专利")
            ? it.contextNote
            : `${patentTip}${it.contextNote ? ` · ${it.contextNote}` : ""}`,
        }));
      }

      if (normalized.items.length < 1) {
        throw new Error("AI 返回的有效选品条目为空");
      }

      // Automatically persist & deduplicate by (ukTermKey + targetSalesMonthsKey) into SQLite
      const { addedCount, updatedCount } = await upsertForecastIdeasToPool({
        items: normalized.items,
        originType: creds.provider,
        originBadge: effectiveBadge,
        originModel: usedModel,
        defaultTargetMonths:
          strategyMode === "micro_innovation"
            ? "全年平稳"
            : windowInfo.shortRangeLabel,
      });

      // Reload the complete merged pool so `池内 XX 条` visibly reflects newly accumulated records
      const refreshedPool = await loadMergedInspirationPool({
        market,
        windowInfo,
        now,
      });

      return {
        mode: "ai_live",
        provider: creds.provider,
        providerLabel: creds.providerLabel,
        model: usedModel,
        proxyUsed,
        windowInfo,
        summary: normalized.summary,
        notice: `${originBadge}（${usedModel}）已完成并自动写入本地 SQLite 灵感池：新增 ${addedCount} 条、去重更新 ${updatedCount} 条（本窗口已累计沉淀 ${refreshedPool.aiPoolCount} 条 AI 词条，池内共 ${refreshedPool.items.length} 条）。`,
        aiPoolCount: refreshedPool.aiPoolCount,
        builtinCount: refreshedPool.builtinCount,
        totalStoredCount: refreshedPool.totalStoredCount,
        addedCount,
        updatedCount,
        updatedAt,
        items: refreshedPool.items,
      };
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : "远程 AI 接口连接异常";
      return {
        mode: existingPool.aiPoolCount > 0 ? "sqlite_pool" : "builtin_kb",
        provider: creds.provider,
        providerLabel: creds.providerLabel,
        model: creds.model,
        proxyUsed,
        windowInfo,
        summary: `当前展示本地 SQLite 灵感池（${existingPool.aiPoolCount} 条 AI 沉淀 + ${existingPool.builtinCount} 条内置周期库）。`,
        notice: `${creds.providerLabel} 调用未成功（${errMsg}），已保留并展示本地 SQLite 历史灵感池与内置周期图谱。`,
        aiPoolCount: existingPool.aiPoolCount,
        builtinCount: existingPool.builtinCount,
        totalStoredCount: existingPool.totalStoredCount,
        addedCount: 0,
        updatedCount: 0,
        updatedAt,
        items: existingPool.items,
      };
    }
  }

  // No AI Key configured: return persisted SQLite pool (if any) + built-in seasonal KB
  const pool = await loadMergedInspirationPool({ market, windowInfo, now });
  return {
    mode: pool.aiPoolCount > 0 ? "sqlite_pool" : "builtin_kb",
    provider: "builtin",
    providerLabel: "内置季节周期图谱",
    model: "UK/DE 12-Month Calendar",
    proxyUsed,
    windowInfo,
    summary: `已基于本地灵感池与英德周期图谱锁定「${windowInfo.windowLabel}」销售窗口（池内共 ${pool.items.length} 条）。`,
    notice:
      "当前暂未配置 AI Key，已无缝展示本地灵感池与内置英德全年气候节日周期图谱（配置 Gemini / ChatGPT Key 后即可一键追加 AI 推演入库）。",
    aiPoolCount: pool.aiPoolCount,
    builtinCount: pool.builtinCount,
    totalStoredCount: pool.totalStoredCount,
    addedCount: 0,
    updatedCount: 0,
    updatedAt,
    items: pool.items,
  };
}

function buildSeedExpandPrompt(params: {
  seed: string;
  market: RadarMarket;
  batch: number;
  existingTerms: string[];
}): string {
  const { seed, market, batch, existingTerms } = params;
  const marketFocus =
    market === "UK"
      ? "亚马逊英国站（UK，纯正英式英语 en-GB 买家搜索词，£ GBP 定价区间，结合英国房屋户型、湿冷天气或本地生活痛点）"
      : market === "DE"
      ? "亚马逊德国站（DE，地道精准的德语复合搜索词 de-DE，€ EUR 定价区间，结合德国买家重视材质厚度、耐用环保与细节参数的习惯）"
      : "亚马逊英国站（UK）与德国站（DE）双站共振（同时输出地道英式 en-GB 与德语复合词 de-DE，覆盖英德双站共同高需求细分长尾）";

  const avoidText =
    existingTerms.length > 0
      ? `\n\n【避重提示（第 ${batch + 1} 批拓词）】以下词条已存在本地池中，请拓展完全不同的长尾角度、材质升级或细分使用场景：\n- ${existingTerms
          .slice(0, 20)
          .join("\n- ")}`
      : "";

  const todayIso = new Date().toISOString().slice(0, 10);
  return `你是一名深耕亚马逊英国站（UK）和德国站（DE）的选品与关键词裂变专家。

当前真实系统日期：${todayIso}。
用户输入的种子词：「${seed}」。
目标站点：${marketFocus}。${avoidText}

请围绕种子词「${seed}」，从当地买家真实搜索习惯、材质升级痛点、尺寸/容量/安装痛点、多件组合与细分使用场景出发，智能裂变出 **8–10 个高潜力长尾选品词及衍生产品建议**（优先兼顾全年常青刚需品与具备明确窗口的应季细分品，标明周期属性 EVERGREEN 或 SEASONAL）。

严格返回如下纯 JSON 对象（不要任何多余说明文字）：
{
  "summary": "一句针对「${seed}」在目标站点的核心裂变选品洞察（30-60字）",
  "items": [
    {
      "ukTerm": "地道英国买家真实长尾搜索词(en-GB)",
      "deTerm": "地道德国买家真实长尾复合词(de-DE)",
      "zhTitle": "中文细分长尾词/痛点标题（10-18字）",
      "termIntent": "PAIN_SCENE | TREND_TOPIC | DIRECT_PRODUCT",
      "category": "HOME_LIVING | HEALTH_CARE | OUTDOOR_TRAVEL | FESTIVAL_SOCIAL | ENERGY_TECH",
      "ukHeatIndex": 90,
      "deHeatIndex": 88,
      "surgePct": 240,
      "volumeLabel": "65K+ 月搜",
      "cycleType": "EVERGREEN | SEASONAL",
      "targetSalesMonths": "全年平稳 或 具体月份如 3-6月",
      "latestShipMonth": "随时可发海运 或 建议 X月前海运发出",
      "historicalRiseLogic": "该长尾需求背后的买家核心痛点或市场变化逻辑（30-60字）",
      "contextNote": "材质/尺寸微创新避坑或合规提醒（20-50字）",
      "recommendedProducts": [
        {
          "name": "具体可售实体商品中文名",
          "buyingReason": "为什么搜该长尾词的买家会直接下单（25-45字）",
          "sellingPoint": "针对老款差评的材质/尺寸/配件差异化卖点（25-45字）",
          "ukPriceRange": "£15.99 - £23.99",
          "dePriceRange": "€17.99 - €26.99",
          "ukSuggestedPrice": 18.99,
          "deSuggestedPrice": 21.99,
          "ukKeyword": "具体英国商品长尾词",
          "deKeyword": "具体德国商品长尾词"
        }
      ]
    }
  ]
}`;
}

/**
 * AI-powered seed keyword expansion for Realtime Hot Search mode:
 * Uses the unified AI adapter (Gemini 4 / ChatGPT / Custom + local proxy), generates 8–10 structured
 * longtail cards, and auto-persists & deduplicates them into SQLite `inspiration_ideas`.
 * Returns `null` when no AI API key is configured so caller can cleanly fall back to Amazon/Google autocomplete.
 */
export async function expandSeedKeywordsWithAi(params: {
  seed: string;
  market: RadarMarket;
  batch: number;
}): Promise<
  | { configured: false }
  | { configured: true; ok: true; response: KeywordExpandResponse }
  | { configured: true; ok: false; error: string; providerLabel: string }
> {
  const { seed, market, batch } = params;
  const creds = await resolveAiCredentials();
  if (!creds.configured) {
    return { configured: false };
  }

  const windowInfo = resolveForwardWindow("auto");
  const originBadge = buildOriginBadge(
    creds.provider,
    creds.model,
    creds.baseUrl
  ).replace(/推演$/, "拓词");

  try {
    // Load recent saved terms for anti-duplication when rotating batches
    const recentRows = await prisma.inspirationIdea.findMany({
      orderBy: { updatedAt: "desc" },
      take: 25,
      select: { ukTerm: true },
    });
    const prompt = buildSeedExpandPrompt({
      seed,
      market,
      batch,
      existingTerms: recentRows.map((r) => r.ukTerm),
    });

    const aiOut = await invokeRemoteAiModel(creds, prompt, {
      timeoutMs: 45000,
      expectJson: true,
      taskProfile: "fast",
      featureName: "AI 长尾拓词",
    });
    const usedModel = aiOut.model || creds.model;
    const parsedJson = extractJsonObject(aiOut.text);
    const normalized = normalizeAiItems(
      parsedJson,
      market,
      windowInfo,
      creds.provider,
      originBadge,
      usedModel
    );

    if (normalized.items.length === 0) {
      throw new Error("AI 拓词返回的有效长尾条目为空");
    }

    const { addedCount, updatedCount } = await upsertForecastIdeasToPool({
      items: normalized.items,
      originType: creds.provider,
      originBadge,
      originModel: usedModel,
      defaultTargetMonths: "全年平稳",
    });

    const marketName =
      market === "UK"
        ? "英国站 (UK)"
        : market === "DE"
        ? "德国站 (DE)"
        : "英德双站";

    return {
      configured: true,
      ok: true,
      response: {
        seed,
        market,
        batch,
        dataSourceMode: "ai_live",
        dataSourceSummary: `${originBadge}（${usedModel}）围绕「${seed}」面向${marketName}智能裂变 ${normalized.items.length} 个长尾选品词，并已自动沉淀入本地 SQLite 灵感池（新增 ${addedCount} 条 / 更新 ${updatedCount} 条）。`,
        providerLabel: creds.providerLabel,
        model: usedModel,
        addedCount,
        updatedCount,
        notice: `${originBadge}（${usedModel}）已围绕「${seed}」生成 ${normalized.items.length} 个${marketName}高潜力长尾词并自动写入本地 SQLite 灵感池（新增 ${addedCount} 条、去重更新 ${updatedCount} 条）。`,
        updatedAt: new Date().toISOString(),
        hasMore: true,
        items: normalized.items,
      },
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      error: err instanceof Error ? err.message : "AI 拓词调用异常",
      providerLabel: creds.providerLabel,
    };
  }
}

/**
 * Reusable helper exposing the unified configured AI engine (Gemini 4 / OpenAI / Custom + local proxy)
 * for structured JSON tasks across Operations Workbench (e.g. VOC review classification & packaging advice).
 */
export async function invokeConfiguredAiJson<T = Record<string, unknown>>(
  prompt: string,
  options:
    | number
    | {
        timeoutMs?: number;
        taskProfile?: AiTaskProfile;
        modelOverride?: string;
        featureName?: string;
        manualTrigger?: boolean;
      } = 35000
): Promise<{
  configured: boolean;
  ok: boolean;
  data?: T;
  model?: string;
  providerLabel?: string;
  error?: string;
}> {
  const normalizedOpts =
    typeof options === "number" ? { timeoutMs: options } : options;
  try {
    await assertAiManualTriggerAllowed(normalizedOpts.manualTrigger ?? true);
  } catch (err) {
    return {
      configured: true,
      ok: false,
      error: err instanceof Error ? err.message : "省钱安全锁已拦截自动 AI 调用",
    };
  }
  const creds = await resolveAiCredentials();
  if (!creds.configured) {
    return { configured: false, ok: false, error: "尚未配置 AI API Key" };
  }
  try {
    const res = await invokeRemoteAiModel(creds, prompt, {
      timeoutMs: normalizedOpts.timeoutMs ?? 35000,
      expectJson: true,
      taskProfile: normalizedOpts.taskProfile ?? "fast",
      modelOverride: normalizedOpts.modelOverride,
      featureName: normalizedOpts.featureName || "AI 深度分析",
    });
    const parsed = extractJsonObject(res.text) as T;
    return {
      configured: true,
      ok: true,
      data: parsed,
      model: res.model || creds.model,
      providerLabel: creds.providerLabel,
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      model: creds.model,
      providerLabel: creds.providerLabel,
      error: err instanceof Error ? err.message : "AI 接口调用失败",
    };
  }
}
