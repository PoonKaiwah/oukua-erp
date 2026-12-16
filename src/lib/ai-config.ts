export type AiProviderId = "gemini" | "openai" | "custom";

export type AiTaskProfile = "fast" | "deep";

/**
 * 2026 Low-Cost Gemini 4 Model Matrix
 * - Default for ALL analysis tasks: gemini-4-hydrogen (eligible for Google AI Studio free tier & lowest paid unit cost)
 * - Optional high-tier upgrades (manual dropdown selection only): gemini-4-neon, gemini-4-carbon
 */
export const GEMINI_4_ROLE_MODELS = {
  FAST_DAILY: "gemini-4-hydrogen",
  DEEP_REASONING: "gemini-4-neon",
  HEAVY_REASONING: "gemini-4-carbon",
} as const;

export const RETIRED_OR_LEGACY_MODEL_PATTERN =
  /^(gemini-1\.|gemini-2\.|gemini-3\.|gemini-4-argon|imagen-|nano-banana|gemini-pro$|gemini$)/i;

export function sanitizeModelId(
  raw: string | null | undefined,
  provider: AiProviderId
): string {
  const cleaned = String(raw || "")
    .replace(/^models\//i, "")
    .trim();
  const preset = AI_PROVIDER_PRESETS[provider];
  const fallback = preset.defaultModel;
  if (!cleaned) return fallback;
  if (provider === "gemini" && RETIRED_OR_LEGACY_MODEL_PATTERN.test(cleaned)) {
    return fallback;
  }
  return cleaned;
}

export interface AiProviderPreset {
  id: AiProviderId;
  label: string;
  shortLabel: string;
  connectedLabel: string;
  defaultBaseUrl: string;
  defaultModel: string;
  modelPresets: string[];
  needsBaseUrl: boolean;
  keyPlaceholder: string;
  hint: string;
}

export const AI_PROVIDER_PRESETS: Record<AiProviderId, AiProviderPreset> = {
  gemini: {
    id: "gemini",
    label: "Google Gemini (原生 AI Studio)",
    shortLabel: "Gemini",
    connectedLabel: "已连接 Gemini",
    defaultBaseUrl: "",
    defaultModel: GEMINI_4_ROLE_MODELS.FAST_DAILY,
    modelPresets: [
      GEMINI_4_ROLE_MODELS.FAST_DAILY,
      GEMINI_4_ROLE_MODELS.DEEP_REASONING,
      GEMINI_4_ROLE_MODELS.HEAVY_REASONING,
    ],
    needsBaseUrl: false,
    keyPlaceholder: "支持新版 AQ. 开头密钥或 AIzaSy...（直连 Google 原生端点）",
    hint: "所有深度分析默认锁定低成本模型 gemini-4-hydrogen（支持免费层且单价最低）；直连 generativelanguage.googleapis.com/v1beta 原生接口并通过 x-goog-api-key 鉴权。gemini-4-neon / gemini-4-carbon 仅作为高配可选项。",
  },
  openai: {
    id: "openai",
    label: "OpenAI (ChatGPT)",
    shortLabel: "ChatGPT",
    connectedLabel: "已连接 ChatGPT",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    modelPresets: ["gpt-4o-mini", "gpt-4o", "o4-mini"],
    needsBaseUrl: true,
    keyPlaceholder: "sk-proj-...",
    hint: "标准 OpenAI Chat Completions 接口，可留空使用官方地址或填中转代理 Base URL。",
  },
  custom: {
    id: "custom",
    label: "自定义 OpenAI 兼容接口（DeepSeek / 中转代理）",
    shortLabel: "自定义 AI",
    connectedLabel: "已连接自定义 AI",
    defaultBaseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    modelPresets: ["deepseek-chat", "gpt-4o-mini", "qwen-plus"],
    needsBaseUrl: true,
    keyPlaceholder: "sk-...",
    hint: "兼容 DeepSeek、通义千问、OneAPI / NewAPI 等任意 OpenAI 协议接口。",
  },
};

export interface AiConfigSummary {
  configured: boolean;
  provider: AiProviderId;
  providerLabel: string;
  model: string;
  baseUrl: string;
  maskedApiKey: string;
  source: "db" | "env" | "none";
}

export function normalizeAiProvider(raw?: string | null): AiProviderId {
  if (raw === "openai" || raw === "custom" || raw === "gemini") return raw;
  return "gemini";
}

export function getAiConnectedLabel(provider: AiProviderId): string {
  return AI_PROVIDER_PRESETS[provider]?.connectedLabel || "已连接 AI";
}

export function getThinkingLevelForProfile(
  profile: AiTaskProfile
): "low" | "high" {
  return profile === "deep" ? "high" : "low";
}

/**
 * Respects user's configured low-cost model (default: gemini-4-hydrogen) for ALL tasks.
 * Never silently upgrades to neon/carbon behind the scenes.
 */
export function resolveGeminiModelForProfile(
  configuredModel: string,
  _profile?: AiTaskProfile
): string {
  return sanitizeModelId(configuredModel, "gemini");
}
