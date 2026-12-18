import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  AI_PROVIDER_PRESETS,
  normalizeAiProvider,
  sanitizeModelId,
} from "@/lib/ai-config";
import { AI_SETTING_KEYS, getAiConfigSummary } from "@/lib/ai-forecast";
import { getAiGuardStatus, setAiCostSafeLock } from "@/lib/ai-guard";
import {
  DEFAULT_LOCAL_AMAZON_URL,
  DEFAULT_LOCAL_GOOGLE_URL,
  DEFAULT_LOCAL_TIKTOK_URL,
  getLocalScrapersConfig,
  LOCAL_SCRAPER_SETTING_KEYS,
  normalizeLocalServiceUrl,
} from "@/lib/local-scrapers";
import {
  invalidateProxyCache,
  normalizeProxyUrl,
  PROXY_SETTING_KEY,
  resolveEffectiveProxyUrl,
} from "@/lib/proxy-fetch";
import {
  readTrendsCustomBlocklist,
  saveTrendsCustomBlocklist,
} from "@/lib/trends-blocklist-server";

export const dynamic = "force-dynamic";

const KEYS = {
  SP_CLIENT_ID: "AMAZON_SP_CLIENT_ID",
  SP_CLIENT_SECRET: "AMAZON_SP_CLIENT_SECRET",
  SP_REFRESH_TOKEN: "AMAZON_SP_REFRESH_TOKEN",
} as const;

function maskSecret(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
  }
  return `${trimmed.slice(0, 4)}••••••${trimmed.slice(-4)}`;
}

async function readSettingsSnapshot() {
  const rows = await prisma.appSetting.findMany({
    where: { key: { in: Object.values(KEYS) } },
  });
  const map = new Map(rows.map((r) => [r.key, r.value.trim()]));

  const spClientId =
    map.get(KEYS.SP_CLIENT_ID) || process.env.AMAZON_SP_CLIENT_ID?.trim() || "";
  const spClientSecret =
    map.get(KEYS.SP_CLIENT_SECRET) ||
    process.env.AMAZON_SP_CLIENT_SECRET?.trim() ||
    "";
  const spRefreshToken =
    map.get(KEYS.SP_REFRESH_TOKEN) ||
    process.env.AMAZON_SP_REFRESH_TOKEN?.trim() ||
    "";

  const hasSpApiConfig = Boolean(spClientId && spClientSecret && spRefreshToken);
  const spFromDb = Boolean(
    map.get(KEYS.SP_CLIENT_ID) ||
      map.get(KEYS.SP_CLIENT_SECRET) ||
      map.get(KEYS.SP_REFRESH_TOKEN)
  );
  const spSource: "db" | "env" | "none" = spFromDb
    ? "db"
    : hasSpApiConfig
    ? "env"
    : "none";

  const [ai, aiGuard, proxy, localScrapers, trendsCustomBlocklist] = await Promise.all([
    getAiConfigSummary(),
    getAiGuardStatus(),
    resolveEffectiveProxyUrl(),
    getLocalScrapersConfig(),
    readTrendsCustomBlocklist(),
  ]);

  return {
    localScrapers,
    trendsCustomBlocklist,
    spApi: {
      configured: hasSpApiConfig,
      source: spSource,
      maskedClientId: spClientId ? maskSecret(spClientId) : "",
      maskedClientSecret: spClientSecret ? maskSecret(spClientSecret) : "",
      maskedRefreshToken: spRefreshToken ? maskSecret(spRefreshToken) : "",
    },
    ai,
    aiGuard,
    proxy: {
      configured: Boolean(proxy.url),
      url: proxy.url,
      source: proxy.source,
    },
  };
}

export async function GET() {
  try {
    const snapshot = await readSettingsSnapshot();
    return NextResponse.json(snapshot);
  } catch (error) {
    console.error("GET /api/settings error:", error);
    return NextResponse.json(
      { error: "读取本地 API 配置失败" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      spClientId?: string;
      spClientSecret?: string;
      spRefreshToken?: string;
      clearSpApi?: boolean;
      aiProvider?: string;
      aiApiKey?: string;
      aiBaseUrl?: string;
      aiModel?: string;
      clearAi?: boolean;
      costSafeLock?: boolean;
      proxyUrl?: string;
      clearProxy?: boolean;
      localScrapersEnabled?: boolean;
      localAmazonUrl?: string;
      localGoogleUrl?: string;
      localTiktokEnabled?: boolean;
      localTiktokUrl?: string;
      trendsCustomBlocklist?: string[] | string;
    };

    const upserts: Array<{ key: string; value: string }> = [];
    const deletes: string[] = [];

    if (typeof body.localScrapersEnabled === "boolean") {
      upserts.push({
        key: LOCAL_SCRAPER_SETTING_KEYS.ENABLED,
        value: body.localScrapersEnabled ? "true" : "false",
      });
    }
    if (typeof body.localAmazonUrl === "string") {
      upserts.push({
        key: LOCAL_SCRAPER_SETTING_KEYS.AMAZON_URL,
        value: normalizeLocalServiceUrl(
          body.localAmazonUrl,
          DEFAULT_LOCAL_AMAZON_URL
        ),
      });
    }
    if (typeof body.localGoogleUrl === "string") {
      upserts.push({
        key: LOCAL_SCRAPER_SETTING_KEYS.GOOGLE_URL,
        value: normalizeLocalServiceUrl(
          body.localGoogleUrl,
          DEFAULT_LOCAL_GOOGLE_URL
        ),
      });
    }
    if (typeof body.localTiktokEnabled === "boolean") {
      upserts.push({
        key: LOCAL_SCRAPER_SETTING_KEYS.TIKTOK_ENABLED,
        value: body.localTiktokEnabled ? "true" : "false",
      });
    }
    if (typeof body.localTiktokUrl === "string") {
      upserts.push({
        key: LOCAL_SCRAPER_SETTING_KEYS.TIKTOK_URL,
        value: normalizeLocalServiceUrl(
          body.localTiktokUrl,
          DEFAULT_LOCAL_TIKTOK_URL
        ),
      });
    }

    if (typeof body.costSafeLock === "boolean") {
      await setAiCostSafeLock(body.costSafeLock);
    }
    if (body.trendsCustomBlocklist !== undefined) {
      await saveTrendsCustomBlocklist(body.trendsCustomBlocklist);
    }

    if (body.clearProxy) {
      deletes.push(PROXY_SETTING_KEY);
    } else if (typeof body.proxyUrl === "string") {
      const normalized = normalizeProxyUrl(body.proxyUrl);
      if (normalized.error) {
        return NextResponse.json({ error: normalized.error }, { status: 400 });
      }
      if (normalized.url) {
        upserts.push({ key: PROXY_SETTING_KEY, value: normalized.url });
      } else {
        deletes.push(PROXY_SETTING_KEY);
      }
    }

    if (body.clearSpApi) {
      deletes.push(
        KEYS.SP_CLIENT_ID,
        KEYS.SP_CLIENT_SECRET,
        KEYS.SP_REFRESH_TOKEN
      );
    } else {
      if (typeof body.spClientId === "string" && body.spClientId.trim()) {
        upserts.push({ key: KEYS.SP_CLIENT_ID, value: body.spClientId.trim() });
      }
      if (
        typeof body.spClientSecret === "string" &&
        body.spClientSecret.trim()
      ) {
        upserts.push({
          key: KEYS.SP_CLIENT_SECRET,
          value: body.spClientSecret.trim(),
        });
      }
      if (
        typeof body.spRefreshToken === "string" &&
        body.spRefreshToken.trim()
      ) {
        upserts.push({
          key: KEYS.SP_REFRESH_TOKEN,
          value: body.spRefreshToken.trim(),
        });
      }
    }

    if (body.clearAi) {
      deletes.push(
        AI_SETTING_KEYS.PROVIDER,
        AI_SETTING_KEYS.API_KEY,
        AI_SETTING_KEYS.BASE_URL,
        AI_SETTING_KEYS.MODEL
      );
    } else {
      const targetProvider =
        typeof body.aiProvider === "string" && body.aiProvider.trim()
          ? normalizeAiProvider(body.aiProvider)
          : undefined;
      if (targetProvider) {
        upserts.push({
          key: AI_SETTING_KEYS.PROVIDER,
          value: targetProvider,
        });
      }
      // Accept ANY non-empty API Key format (including AQ. prefix Google AI Studio keys, AIza keys, sk- keys)
      if (typeof body.aiApiKey === "string" && body.aiApiKey.trim()) {
        upserts.push({
          key: AI_SETTING_KEYS.API_KEY,
          value: body.aiApiKey.trim(),
        });
      }
      if (typeof body.aiBaseUrl === "string") {
        const trimmedUrl = body.aiBaseUrl.trim();
        if (trimmedUrl) {
          upserts.push({
            key: AI_SETTING_KEYS.BASE_URL,
            value: trimmedUrl,
          });
        } else {
          deletes.push(AI_SETTING_KEYS.BASE_URL);
        }
      }
      if (typeof body.aiModel === "string") {
        const trimmedModel = body.aiModel.trim();
        const effectiveProv = targetProvider || "gemini";
        const cleanModel = trimmedModel
          ? sanitizeModelId(trimmedModel, effectiveProv)
          : AI_PROVIDER_PRESETS[effectiveProv].defaultModel;
        upserts.push({
          key: AI_SETTING_KEYS.MODEL,
          value: cleanModel,
        });
      }
    }

    await prisma.$transaction([
      ...upserts.map((u) =>
        prisma.appSetting.upsert({
          where: { key: u.key },
          update: { value: u.value },
          create: { key: u.key, value: u.value },
        })
      ),
      ...(deletes.length > 0
        ? [
            prisma.appSetting.deleteMany({
              where: { key: { in: deletes } },
            }),
          ]
        : []),
    ]);

    invalidateProxyCache();

    const snapshot = await readSettingsSnapshot();
    return NextResponse.json(snapshot);
  } catch (error) {
    console.error("PUT /api/settings error:", error);
    return NextResponse.json(
      { error: "保存本地 API 配置失败" },
      { status: 500 }
    );
  }
}
