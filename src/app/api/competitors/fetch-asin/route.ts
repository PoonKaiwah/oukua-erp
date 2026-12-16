import { NextRequest, NextResponse } from "next/server";
import {
  extractAsinAndSite,
  fetchAndEnrichSingleAsin,
} from "@/lib/competitor-enrich";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      input?: string;
      site?: string;
      researchId?: string;
      forceRefresh?: boolean;
    };

    const fallbackSite: "UK" | "DE" =
      String(body?.site || "UK").toUpperCase() === "DE" ? "DE" : "UK";
    const { asin, site } = extractAsinAndSite(
      String(body?.input || ""),
      fallbackSite
    );

    if (!asin) {
      return NextResponse.json(
        {
          error:
            "未能识别有效 ASIN，请输入 10 位 ASIN（如 B09XYZ1234）或粘贴亚马逊英德站商品链接。",
        },
        { status: 400 }
      );
    }

    const result = await fetchAndEnrichSingleAsin({
      asin,
      site,
      researchId: body?.researchId?.trim() || undefined,
      forceRefresh: Boolean(body?.forceRefresh),
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("POST /api/competitors/fetch-asin error:", error);
    return NextResponse.json(
      { error: "解析 ASIN 信息失败，建议通过 Chrome 插件直接采集推送。" },
      { status: 500 }
    );
  }
}
