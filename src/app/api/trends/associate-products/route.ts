import { NextRequest, NextResponse } from "next/server";
import {
  associateProductsForSignal,
  type AssociateSignalInput,
} from "@/lib/product-associator";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      signal?: AssociateSignalInput;
      mode?: "free" | "ai";
    };
    if (!body?.signal?.signalId || !body?.signal?.title) {
      return NextResponse.json(
        { error: "缺少有效的情报信号参数" },
        { status: 400 }
      );
    }
    const result = await associateProductsForSignal(
      body.signal,
      body.mode === "ai" ? "ai" : "free"
    );
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Failed to associate products:", error);
    return NextResponse.json(
      { error: "相关产品联想与站内交叉验证失败，请稍后重试" },
      { status: 500 }
    );
  }
}
