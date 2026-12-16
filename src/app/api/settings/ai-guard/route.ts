import { NextRequest, NextResponse } from "next/server";
import { getAiGuardStatus, setAiCostSafeLock } from "@/lib/ai-guard";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const status = await getAiGuardStatus();
    return NextResponse.json(status);
  } catch (error) {
    console.error("GET /api/settings/ai-guard error:", error);
    return NextResponse.json(
      { error: "读取 AI 调用计数与安全锁状态失败" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      costSafeLock?: boolean;
    };
    if (typeof body.costSafeLock !== "boolean") {
      return NextResponse.json(
        { error: "缺少布尔参数 costSafeLock" },
        { status: 400 }
      );
    }
    const status = await setAiCostSafeLock(body.costSafeLock);
    return NextResponse.json(status);
  } catch (error) {
    console.error("PUT /api/settings/ai-guard error:", error);
    return NextResponse.json(
      { error: "更新省钱安全锁状态失败" },
      { status: 500 }
    );
  }
}
