import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { DEFAULT_ACCOUNT_READINESS_TASKS } from "@/lib/erp-rules-engine";

export const dynamic = "force-dynamic";

async function ensureSeededReadinessTasks() {
  const count = await prisma.accountReadinessTask.count();
  if (count > 0) return;

  await prisma.$transaction(
    DEFAULT_ACCOUNT_READINESS_TASKS.map((t) =>
      prisma.accountReadinessTask.upsert({
        where: { code: t.code },
        create: {
          code: t.code,
          category: t.category,
          marketplace: t.marketplace,
          title: t.title,
          description: t.description,
          requirementType: t.requirementType,
          sortOrder: t.sortOrder,
        },
        update: {},
      })
    )
  );
}

function buildReadinessSummary(
  tasks: Array<{ completed: boolean; requirementType: string }>
) {
  const total = tasks.length;
  const completedCount = tasks.filter((t) => t.completed).length;
  const statutory = tasks.filter((t) => t.requirementType === "STATUTORY");
  const statutoryCompleted = statutory.filter((t) => t.completed).length;

  return {
    total,
    completedCount,
    completionPct: total > 0 ? Math.round((completedCount / total) * 100) : 0,
    statutoryTotal: statutory.length,
    statutoryCompleted,
    statutoryPct:
      statutory.length > 0
        ? Math.round((statutoryCompleted / statutory.length) * 100)
        : 0,
  };
}

export async function GET() {
  try {
    await ensureSeededReadinessTasks();
    const tasks = await prisma.accountReadinessTask.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return NextResponse.json({
      items: tasks,
      summary: buildReadinessSummary(tasks),
    });
  } catch (error) {
    console.error("GET /api/operations/readiness error:", error);
    return NextResponse.json(
      { error: "读取开店与合规筹备清单失败" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      title?: string;
      description?: string;
      category?: string;
      marketplace?: string;
      requirementType?: string;
      note?: string;
    };

    const title = String(body.title || "").trim();
    if (!title) {
      return NextResponse.json({ error: "请填写里程碑标题" }, { status: 400 });
    }

    const maxSort = await prisma.accountReadinessTask.aggregate({
      _max: { sortOrder: true },
    });

    await prisma.accountReadinessTask.create({
      data: {
        code: `CUSTOM_${Date.now().toString(36).toUpperCase()}`,
        category: ["STORE", "TAX", "EPR", "REP", "FINANCE"].includes(
          String(body.category || "")
        )
          ? String(body.category)
          : "STORE",
        marketplace:
          body.marketplace === "UK" || body.marketplace === "DE"
            ? body.marketplace
            : "BOTH",
        title,
        description: String(body.description || "").trim(),
        requirementType:
          body.requirementType === "AI_SUGGESTED" ? "AI_SUGGESTED" : "STATUTORY",
        note: String(body.note || "").trim(),
        sortOrder: (maxSort._max.sortOrder ?? 10) + 1,
      },
    });

    const tasks = await prisma.accountReadinessTask.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return NextResponse.json(
      { items: tasks, summary: buildReadinessSummary(tasks) },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/operations/readiness error:", error);
    return NextResponse.json({ error: "新增筹备里程碑失败" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      id?: string;
      completed?: boolean;
      note?: string;
      title?: string;
    };

    const id = String(body.id || "").trim();
    if (!id) {
      return NextResponse.json({ error: "缺少里程碑 ID" }, { status: 400 });
    }

    const existing = await prisma.accountReadinessTask.findUnique({
      where: { id },
    });
    if (!existing) {
      return NextResponse.json({ error: "未找到该里程碑任务" }, { status: 404 });
    }

    const nextCompleted =
      typeof body.completed === "boolean" ? body.completed : existing.completed;

    await prisma.accountReadinessTask.update({
      where: { id },
      data: {
        completed: nextCompleted,
        completedAt: nextCompleted
          ? existing.completedAt ?? new Date()
          : null,
        note: body.note !== undefined ? String(body.note) : existing.note,
        title:
          typeof body.title === "string" && body.title.trim()
            ? body.title.trim()
            : existing.title,
      },
    });

    const tasks = await prisma.accountReadinessTask.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return NextResponse.json({
      items: tasks,
      summary: buildReadinessSummary(tasks),
    });
  } catch (error) {
    console.error("PUT /api/operations/readiness error:", error);
    return NextResponse.json({ error: "更新筹备里程碑失败" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json({ error: "缺少里程碑 ID" }, { status: 400 });
    }
    await prisma.accountReadinessTask.deleteMany({ where: { id } });
    const tasks = await prisma.accountReadinessTask.findMany({
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    return NextResponse.json({
      items: tasks,
      summary: buildReadinessSummary(tasks),
    });
  } catch (error) {
    console.error("DELETE /api/operations/readiness error:", error);
    return NextResponse.json({ error: "删除筹备里程碑失败" }, { status: 500 });
  }
}
