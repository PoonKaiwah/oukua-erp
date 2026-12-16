import { NextRequest, NextResponse } from "next/server";
import { getUkDeExchangeRates } from "@/lib/exchange-rates";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const forceRefresh =
      searchParams.get("refresh") === "1" || searchParams.get("force") === "1";

    const result = await getUkDeExchangeRates({ forceRefresh });
    return NextResponse.json(result, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/exchange-rates error:", error);
    return NextResponse.json({
      gbpToCny: 9.2,
      eurToCny: 7.8,
      source: "fallback",
      provider: "fallback_default",
      updatedAt: new Date().toISOString().slice(0, 16).replace("T", " "),
      cached: false,
      proxyUsed: false,
    });
  }
}
