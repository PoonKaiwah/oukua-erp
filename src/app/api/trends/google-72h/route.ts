import { NextRequest, NextResponse } from "next/server";
import { getGoogleTrends72hFeed } from "@/lib/google-trends-72h-server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const forceRefresh =
      searchParams.get("refresh") === "1" || searchParams.get("force") === "1";

    const data = await getGoogleTrends72hFeed({ forceRefresh });
    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/trends/google-72h error:", error);
    return NextResponse.json(
      { error: "拉取谷歌近 3 天英德热搜数据失败，请稍后重试。" },
      { status: 500 }
    );
  }
}
