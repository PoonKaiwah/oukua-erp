import { NextRequest, NextResponse } from "next/server";
import { getPolicyBulletinsFeed } from "@/lib/policy-bulletins-server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const forceRefresh =
      searchParams.get("refresh") === "1" || searchParams.get("force") === "1";

    const data = await getPolicyBulletinsFeed({ forceRefresh });
    return NextResponse.json(data, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/trends/policy-bulletins error:", error);
    return NextResponse.json(
      { error: "拉取英德官方政策与产品召回公报失败，请稍后重试。" },
      { status: 500 }
    );
  }
}
