import { NextRequest, NextResponse } from "next/server";
import {
  readSignalMarksMap,
  upsertSignalMark,
} from "@/lib/signal-marks-server";
import type { SignalMarkStatus } from "@/lib/signal-marks";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  try {
    const marks = await readSignalMarksMap();
    return NextResponse.json(
      { ok: true, marks },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Failed to read signal marks:", error);
    return NextResponse.json({ error: "读取信号标记失败" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      signalId?: string;
      status?: SignalMarkStatus | "NONE";
      signalTitle?: string;
      signalKind?: "BLUE_OCEAN" | "TREND_72H" | "POLICY_RECALL";
      linkedResearchId?: string;
      linkedProductName?: string;
    };

    if (!body?.signalId || !body?.status) {
      return NextResponse.json(
        { error: "缺少 signalId 或 status 参数" },
        { status: 400 }
      );
    }

    const allowed = new Set(["DIRECTION", "PICKED", "SKIPPED", "NONE"]);
    if (!allowed.has(body.status)) {
      return NextResponse.json({ error: "不支持的标记状态" }, { status: 400 });
    }

    const marks = await upsertSignalMark({
      signalId: body.signalId,
      status: body.status,
      signalTitle: body.signalTitle,
      signalKind: body.signalKind,
      linkedResearchId: body.linkedResearchId,
      linkedProductName: body.linkedProductName,
    });

    return NextResponse.json(
      { ok: true, marks },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Failed to update signal mark:", error);
    return NextResponse.json({ error: "保存信号标记失败" }, { status: 500 });
  }
}
