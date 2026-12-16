import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function POST() {
  return NextResponse.json(
    {
      error:
        "系统已彻底移除硬编码演示假数据。请直接新建真实选品课题、导入大盘表或通过免费实时接口获取真实数据。",
    },
    { status: 410 }
  );
}

/**
 * DELETE /api/seed: Purge any residual demo/mock records while preserving API keys & real user data.
 */
export async function DELETE() {
  try {
    const [delResearch, delIdeas, delSearchCache] = await prisma.$transaction([
      prisma.productResearch.deleteMany({ where: { isDemo: true } }),
      prisma.inspirationIdea.deleteMany({ where: { originType: "builtin" } }),
      prisma.searchApiCache.deleteMany({}),
    ]);

    return NextResponse.json({
      deletedCount: delResearch.count + delIdeas.count + delSearchCache.count,
      message: "已清理所有历史演示与废弃缓存数据（已完整保留 API Key 与您的真实记录）。",
    });
  } catch (error) {
    console.error("DELETE /api/seed error:", error);
    return NextResponse.json({ error: "清理历史演示数据失败" }, { status: 500 });
  }
}
