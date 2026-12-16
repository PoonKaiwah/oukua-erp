import { NextRequest, NextResponse } from "next/server";
import { expandKeywordIdeas } from "@/lib/keyword-expand";
import { expandSeedKeywordsWithAi } from "@/lib/ai-forecast";
import { assertAiManualTriggerAllowed } from "@/lib/ai-guard";
import type { RadarMarket } from "@/lib/trending-engine";

export const dynamic = "force-dynamic";

function parseMarket(raw?: string | null): RadarMarket {
  const up = String(raw || "").trim().toUpperCase();
  if (up === "UK" || up === "DE" || up === "UK_DE") return up;
  if (up === "BOTH") return "UK_DE";
  return "UK_DE";
}

/**
 * GET /api/keyword-expand
 * Strictly ZERO-COST free Amazon UK/DE & Google autocomplete only (NEVER burns Gemini tokens).
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const seed = (searchParams.get("seed") || "").trim();
    const market = parseMarket(searchParams.get("market"));
    const rawBatch = Number(searchParams.get("batch") || "0");
    const batch =
      Number.isFinite(rawBatch) && rawBatch >= 0 ? Math.floor(rawBatch) : 0;

    if (!seed) {
      return NextResponse.json(
        { error: "请输入种子词或选择快捷类目标签" },
        { status: 400 }
      );
    }

    const result = await expandKeywordIdeas({ seed, market, batch });
    return NextResponse.json(result);
  } catch (error) {
    console.error("GET /api/keyword-expand error:", error);
    return NextResponse.json(
      { error: "关键词免费联想裂变失败，请稍后重试" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/keyword-expand
 * Only invokes Gemini when `manualAiTrigger === true` (explicit user click on 「✨ 消耗 AI 分析」 button).
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      seed?: string;
      market?: string;
      batch?: number;
      manualAiTrigger?: boolean;
    };
    const seed = String(body?.seed || "").trim();
    const market = parseMarket(body?.market);
    const rawBatch = Number(body?.batch ?? 0);
    const batch =
      Number.isFinite(rawBatch) && rawBatch >= 0 ? Math.floor(rawBatch) : 0;

    if (!seed) {
      return NextResponse.json(
        { error: "请输入种子词或选择快捷类目标签" },
        { status: 400 }
      );
    }

    if (body?.manualAiTrigger === true) {
      await assertAiManualTriggerAllowed(true);
      const aiAttempt = await expandSeedKeywordsWithAi({ seed, market, batch });
      if (aiAttempt.configured) {
        if (aiAttempt.ok) {
          return NextResponse.json(aiAttempt.response);
        }
        const fallback = await expandKeywordIdeas({ seed, market, batch });
        return NextResponse.json({
          ...fallback,
          notice: `${aiAttempt.providerLabel} 拓词暂未成功（${aiAttempt.error}），已回退至亚马逊/谷歌免费搜索联想。`,
        });
      }
    }

    const result = await expandKeywordIdeas({ seed, market, batch });
    return NextResponse.json(result);
  } catch (error) {
    console.error("POST /api/keyword-expand error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "关键词联想裂变失败，请稍后重试",
      },
      { status: 500 }
    );
  }
}
