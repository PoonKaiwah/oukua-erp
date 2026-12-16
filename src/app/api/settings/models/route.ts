import { NextRequest, NextResponse } from "next/server";
import { resolveAiCredentials } from "@/lib/ai-forecast";
import {
  GEMINI_4_ROLE_MODELS,
  RETIRED_OR_LEGACY_MODEL_PATTERN,
} from "@/lib/ai-config";
import { fetchTextWithOptionalProxy } from "@/lib/proxy-fetch";

export const dynamic = "force-dynamic";

interface GoogleModelEntry {
  name?: string;
  displayName?: string;
  supportedGenerationMethods?: string[];
}

async function syncGoogleModels(apiKey: string) {
  const res = await fetchTextWithOptionalProxy(
    "https://generativelanguage.googleapis.com/v1beta/models?pageSize=200",
    { "x-goog-api-key": apiKey.trim(), Accept: "application/json" },
    15000
  );

  if (!res.ok) {
    return {
      ok: false as const,
      httpStatus: res.status,
      error:
        res.error ||
        `Google Models API 返回 HTTP ${res.status}，请检查 API Key（支持 AQ. / AIza 开头）或本地代理配置`,
    };
  }

  let parsed: { models?: GoogleModelEntry[] } = {};
  try {
    parsed = JSON.parse(res.text) as { models?: GoogleModelEntry[] };
  } catch {
    return {
      ok: false as const,
      httpStatus: res.status,
      error: "Google Models API 返回 JSON 解析失败",
    };
  }

  const textSet = new Set<string>([
    GEMINI_4_ROLE_MODELS.FAST_DAILY,
    GEMINI_4_ROLE_MODELS.DEEP_REASONING,
    GEMINI_4_ROLE_MODELS.HEAVY_REASONING,
  ]);

  for (const m of parsed.models || []) {
    const id = String(m.name || "")
      .replace(/^models\//i, "")
      .trim();
    if (!id) continue;
    const methods = Array.isArray(m.supportedGenerationMethods)
      ? m.supportedGenerationMethods
      : [];
    if (!methods.includes("generateContent")) continue;

    if (/tts|live|audio|embed|transcribe|computer-use|nano-banana|image/i.test(id)) {
      continue;
    }
    if (RETIRED_OR_LEGACY_MODEL_PATTERN.test(id)) continue;

    if (/^gemini-4-/i.test(id)) {
      textSet.add(id);
    }
  }

  return {
    ok: true as const,
    httpStatus: res.status,
    textModels: Array.from(textSet),
    syncedAt: new Date().toISOString(),
  };
}

export async function GET() {
  try {
    const creds = await resolveAiCredentials();
    if (!creds.configured || creds.provider !== "gemini") {
      return NextResponse.json(
        {
          ok: false,
          error: "请先填写并保存 Google Gemini API Key，再同步最新可用模型列表。",
        },
        { status: 400 }
      );
    }
    const result = await syncGoogleModels(creds.apiKey);
    if (!result.ok) {
      return NextResponse.json(result, { status: 502 });
    }
    return NextResponse.json(result);
  } catch (err) {
    console.error("GET /api/settings/models error:", err);
    return NextResponse.json(
      { ok: false, error: "同步模型列表失败，请检查网络连接" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      aiApiKey?: string;
    };
    const creds = await resolveAiCredentials();
    const apiKey = String(body?.aiApiKey || "").trim() || creds.apiKey;
    if (!apiKey) {
      return NextResponse.json(
        {
          ok: false,
          error: "请先输入 Google Gemini API Key（支持 AQ. / AIza 开头），再同步可用模型。",
        },
        { status: 400 }
      );
    }
    const result = await syncGoogleModels(apiKey);
    if (!result.ok) {
      return NextResponse.json(result, { status: 502 });
    }
    return NextResponse.json(result);
  } catch (err) {
    console.error("POST /api/settings/models error:", err);
    return NextResponse.json(
      { ok: false, error: "同步模型列表异常，请稍后重试" },
      { status: 500 }
    );
  }
}
