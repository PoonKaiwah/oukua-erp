import { NextRequest, NextResponse } from "next/server";
import { normalizeAiProvider } from "@/lib/ai-config";
import { testAiConnectivity } from "@/lib/ai-forecast";
import { normalizeProxyUrl } from "@/lib/proxy-fetch";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      aiProvider?: string;
      aiApiKey?: string;
      aiBaseUrl?: string;
      aiModel?: string;
      proxyUrl?: string;
    };

    let proxyOverride: string | undefined = undefined;
    if (typeof body.proxyUrl === "string" && body.proxyUrl.trim()) {
      const normalized = normalizeProxyUrl(body.proxyUrl);
      if (normalized.error) {
        return NextResponse.json({
          ok: false,
          latencyMs: 0,
          endpointKind: "本地代理",
          model: body.aiModel || "",
          proxyUsed: false,
          message: normalized.error,
        });
      }
      proxyOverride = normalized.url;
    }

    const result = await testAiConnectivity({
      provider: body.aiProvider
        ? normalizeAiProvider(body.aiProvider)
        : undefined,
      apiKey: body.aiApiKey,
      baseUrl: body.aiBaseUrl,
      model: body.aiModel,
      proxyOverride,
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("POST /api/settings/test-ai error:", error);
    return NextResponse.json(
      {
        ok: false,
        latencyMs: 0,
        endpointKind: "AI 引擎",
        model: "",
        proxyUsed: false,
        message: "测试接口内部异常，请稍后重试。",
      },
      { status: 500 }
    );
  }
}
