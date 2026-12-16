import { NextRequest, NextResponse } from "next/server";
import { getTrendingIdeas } from "@/lib/trending-server";
import type {
  RadarCategory,
  RadarMarket,
  RadarTimeWindow,
} from "@/lib/trending-engine";

export const dynamic = "force-dynamic";

const VALID_MARKETS = new Set<RadarMarket>(["UK", "DE", "UK_DE"]);
const VALID_WINDOWS = new Set<RadarTimeWindow>(["24h", "48h", "7d", "30d"]);
const VALID_CATEGORIES = new Set<RadarCategory>([
  "ALL",
  "HOME_LIVING",
  "HEALTH_CARE",
  "OUTDOOR_TRAVEL",
  "FESTIVAL_SOCIAL",
  "ENERGY_TECH",
]);

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const rawMarket = (searchParams.get("market") || "UK_DE").toUpperCase() as RadarMarket;
    const rawWindow = (searchParams.get("window") || "24h").toLowerCase() as RadarTimeWindow;
    const rawCategory = (searchParams.get("category") || "ALL").toUpperCase() as RadarCategory;
    const forceRefresh = searchParams.get("refresh") === "1";

    const market: RadarMarket = VALID_MARKETS.has(rawMarket) ? rawMarket : "UK_DE";
    const window: RadarTimeWindow = VALID_WINDOWS.has(rawWindow) ? rawWindow : "24h";
    const category: RadarCategory = VALID_CATEGORIES.has(rawCategory)
      ? rawCategory
      : "ALL";

    const result = await getTrendingIdeas({
      market,
      window,
      category,
      forceRefresh,
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("GET /api/trending-ideas error:", error);
    return NextResponse.json(
      { error: "获取英德实时热词灵感失败，请稍后重试" },
      { status: 500 }
    );
  }
}
