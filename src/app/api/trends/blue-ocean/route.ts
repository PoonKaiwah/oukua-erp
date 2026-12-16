import { NextRequest, NextResponse } from "next/server";
import { getBlueOceanSignalsFeed } from "@/lib/blue-ocean-signals-server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(request: NextRequest) {
  try {
    const forceRefresh =
      request.nextUrl.searchParams.get("refresh") === "1" ||
      request.nextUrl.searchParams.get("force") === "1";
    const data = await getBlueOceanSignalsFeed({ forceRefresh });
    return NextResponse.json(data, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Failed to load blue-ocean signals:", error);
    return NextResponse.json(
      { error: "获取蓝海信号雷达失败，请检查代理或网络设置" },
      { status: 500 }
    );
  }
}
