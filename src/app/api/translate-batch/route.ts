import { NextRequest, NextResponse } from "next/server";
import {
  translateBatchServer,
  type IncomingTranslateItem,
} from "@/lib/translate-server";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      items?: IncomingTranslateItem[];
      texts?: string[];
      lang?: "en" | "de" | "auto";
    };

    const rawItems: IncomingTranslateItem[] = [];
    if (Array.isArray(body.items)) {
      for (const it of body.items) {
        const text = String(it?.text || "").trim();
        if (!text) continue;
        const lang = it.lang === "en" || it.lang === "de" ? it.lang : "auto";
        rawItems.push({ text, lang });
      }
    } else if (Array.isArray(body.texts)) {
      const defaultLang =
        body.lang === "en" || body.lang === "de" ? body.lang : "auto";
      for (const t of body.texts) {
        const text = String(t || "").trim();
        if (text) rawItems.push({ text, lang: defaultLang });
      }
    }

    const result = await translateBatchServer(rawItems, { maxItems: 180 });
    return NextResponse.json({
      ok: true,
      translations: result.translations,
      stats: result.stats,
    });
  } catch (error) {
    console.error("POST /api/translate-batch error:", error);
    return NextResponse.json(
      { error: "批量翻译接口异常", translations: {} },
      { status: 500 }
    );
  }
}
