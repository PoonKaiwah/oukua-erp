import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { ResearchFormInput } from "@/lib/evaluation";
import { prepareResearchPersistenceData } from "@/lib/seed-data";
import { serializeResearch } from "@/lib/research-serializer";
import { buildCorsHeaders, corsPreflightResponse } from "@/lib/cors";
import {
  normalizeAndDedupeCompetitors,
  normalizedRowsToCompetitorInputs,
} from "@/lib/competitor-utils";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

export async function GET(request: NextRequest) {
  const corsHeaders = buildCorsHeaders(request);
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const grade = searchParams.get("grade");
    const targetSite = searchParams.get("targetSite");
    const q = searchParams.get("q")?.trim().toLowerCase();

    const records = await prisma.productResearch.findMany({
      include: {
        competitors: {
          orderBy: { monthlySales: "desc" },
        },
        product: true,
      },
      orderBy: { updatedAt: "desc" },
    });

    let items = records.map(serializeResearch);

    if (status && status !== "ALL") {
      items = items.filter((item) => item.status === status);
    }
    if (grade && grade !== "ALL") {
      items = items.filter((item) => item.evaluation.grade === grade);
    }
    if (targetSite && targetSite !== "ALL") {
      items = items.filter((item) => item.targetSite === targetSite);
    }
    if (q) {
      items = items.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.ukKeyword.toLowerCase().includes(q) ||
          item.deKeyword.toLowerCase().includes(q)
      );
    }

    return NextResponse.json(
      { items },
      {
        headers: {
          ...corsHeaders,
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (error) {
    console.error("GET /api/research error:", error);
    return NextResponse.json(
      { error: "获取选品调研列表失败" },
      { status: 500, headers: corsHeaders }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as ResearchFormInput;
    if (!body?.name || !body.name.trim()) {
      return NextResponse.json(
        { error: "请填写产品名称" },
        { status: 400 }
      );
    }

    const competitors = normalizeAndDedupeCompetitors(
      Array.isArray(body.competitors) ? body.competitors : []
    );
    const { dbFields } = prepareResearchPersistenceData({
      ...body,
      competitors: normalizedRowsToCompetitorInputs(competitors),
    });

    const created = await prisma.productResearch.create({
      data: {
        ...dbFields,
        competitors: {
          create: competitors,
        },
      },
      include: {
        competitors: { orderBy: { monthlySales: "desc" } },
        product: true,
      },
    });

    return NextResponse.json(
      { item: serializeResearch(created) },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/research error:", error);
    return NextResponse.json(
      { error: "创建选品调研失败" },
      { status: 500 }
    );
  }
}
