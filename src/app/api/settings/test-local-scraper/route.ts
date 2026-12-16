import { NextRequest, NextResponse } from "next/server";
import { probeLocalScraperHealth } from "@/lib/local-scrapers";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      kind?: "amazon" | "google";
      url?: string;
    };
    const kind = body.kind === "google" ? "google" : "amazon";
    const result = await probeLocalScraperHealth(kind, body.url);
    return NextResponse.json(result);
  } catch (err) {
    console.error("POST /api/settings/test-local-scraper error:", err);
    return NextResponse.json(
      {
        ok: false,
        url: "",
        latencyMs: 0,
        status: 0,
        message: "检测本地采集服务连通性时发生异常。",
      },
      { status: 500 }
    );
  }
}
