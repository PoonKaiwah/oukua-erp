import { NextRequest, NextResponse } from "next/server";
import {
  addTrendsCustomBlockTerm,
  readTrendsCustomBlocklist,
  removeTrendsCustomBlockTerm,
  saveTrendsCustomBlocklist,
} from "@/lib/trends-blocklist-server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const blocklist = await readTrendsCustomBlocklist();
    return NextResponse.json({ ok: true, blocklist });
  } catch (error) {
    console.error("GET /api/trends/blocklist error:", error);
    return NextResponse.json(
      { ok: false, error: "读取热搜自定义屏蔽词失败" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      term?: string;
      terms?: string[];
    };
    if (Array.isArray(body.terms) && body.terms.length > 0) {
      const current = await readTrendsCustomBlocklist();
      const blocklist = await saveTrendsCustomBlocklist([
        ...current,
        ...body.terms,
      ]);
      return NextResponse.json({ ok: true, blocklist });
    }
    const term = String(body.term || "").trim();
    if (term.length < 2) {
      return NextResponse.json(
        { ok: false, error: "屏蔽词长度至少需要 2 个字符" },
        { status: 400 }
      );
    }
    const blocklist = await addTrendsCustomBlockTerm(term);
    return NextResponse.json({ ok: true, added: term, blocklist });
  } catch (error) {
    console.error("POST /api/trends/blocklist error:", error);
    return NextResponse.json(
      { ok: false, error: "添加屏蔽词失败" },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      blocklist?: string[] | string;
    };
    const blocklist = await saveTrendsCustomBlocklist(body.blocklist ?? []);
    return NextResponse.json({ ok: true, blocklist });
  } catch (error) {
    console.error("PUT /api/trends/blocklist error:", error);
    return NextResponse.json(
      { ok: false, error: "更新屏蔽词列表失败" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    let term = request.nextUrl.searchParams.get("term") || "";
    if (!term) {
      const body = (await request.json().catch(() => ({}))) as {
        term?: string;
      };
      term = String(body.term || "");
    }
    const clean = term.trim();
    if (!clean) {
      return NextResponse.json(
        { ok: false, error: "缺少要移除的屏蔽词 term" },
        { status: 400 }
      );
    }
    const blocklist = await removeTrendsCustomBlockTerm(clean);
    return NextResponse.json({ ok: true, removed: clean, blocklist });
  } catch (error) {
    console.error("DELETE /api/trends/blocklist error:", error);
    return NextResponse.json(
      { ok: false, error: "移除屏蔽词失败" },
      { status: 500 }
    );
  }
}
