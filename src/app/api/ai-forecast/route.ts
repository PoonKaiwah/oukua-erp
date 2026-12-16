import { NextRequest, NextResponse } from "next/server";
import { runForwardSeasonalForecast } from "@/lib/ai-forecast";
import type { RadarMarket } from "@/lib/trending-engine";

export const dynamic = "force-dynamic";

function parseMarket(raw?: string | null): RadarMarket {
  const up = String(raw || "").trim().toUpperCase();
  if (up === "UK" || up === "DE" || up === "UK_DE") return up;
  if (up === "BOTH") return "UK_DE";
  return "UK_DE";
}

/**
 * GET /api/ai-forecast?market=UK_DE&targetWindow=3-6月
 * Zero API cost: reads persisted SQLite inspiration pool for the target sales window first,
 * merged with non-duplicate built-in seasonal calendar entries.
 */
export async function GET(request: NextRequest) {
  try {
    const market = parseMarket(request.nextUrl.searchParams.get("market"));
    const targetWindow = request.nextUrl.searchParams.get("targetWindow");
    const result = await runForwardSeasonalForecast({
      market,
      targetWindow,
      forceBuiltIn: true,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("GET /api/ai-forecast error:", error);
    return NextResponse.json(
      { error: "读取本地前瞻灵感池失败，请稍后重试。" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/ai-forecast
 * Triggered explicitly by clicking 「✨ AI 前瞻推演下季潜力品」.
 * Calls configured Gemini / ChatGPT / Custom AI, upserts & deduplicates into SQLite `inspiration_ideas`,
 * and returns the full accumulated inspiration pool for the target window.
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      market?: string;
      targetWindow?: string;
      forceBuiltIn?: boolean;
      strategyMode?: "seasonal" | "micro_innovation";
    };
    const market = parseMarket(body?.market);
    const result = await runForwardSeasonalForecast({
      market,
      targetWindow: body?.targetWindow,
      forceBuiltIn: Boolean(body?.forceBuiltIn),
      strategyMode:
        body?.strategyMode === "micro_innovation"
          ? "micro_innovation"
          : "seasonal",
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("POST /api/ai-forecast error:", error);
    return NextResponse.json(
      { error: "AI 前瞻推演接口异常，请稍后重试。" },
      { status: 500 }
    );
  }
}
