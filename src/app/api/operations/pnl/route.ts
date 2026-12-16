import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { PRODUCT_FULL_INCLUDE, serializeProduct } from "@/lib/product-server";
import type { SerializedProduct } from "@/lib/product-types";

export const dynamic = "force-dynamic";

interface IncomingMetricRow {
  date: string;
  marketplace: "UK" | "DE";
  productId?: string;
  localSku?: string;
  msku?: string;
  unitsSold: number;
  revenue: number;
  adSpend: number;
  returnUnits: number;
}

/**
 * Deterministic Human-in-the-Loop ACOS & Inventory Risk Diagnostics (SKILL.md §2.3 & §3)
 * Generates PENDING review suggestion cards ONLY — never mutates external ads or bids.
 */
async function runDeterministicRiskDiagnostics(
  serializedProducts: SerializedProduct[],
  metrics: Array<{
    productId: string;
    marketplace: string;
    unitsSold: number;
    revenue: number;
    adSpend: number;
    returnUnits: number;
  }>
) {
  const prodMap = new Map(serializedProducts.map((p) => [p.id, p]));
  const aggMap = new Map<
    string,
    {
      productId: string;
      marketplace: "UK" | "DE";
      unitsSold: number;
      revenue: number;
      adSpend: number;
      returnUnits: number;
      days: number;
    }
  >();

  for (const m of metrics) {
    const mp: "UK" | "DE" = m.marketplace === "DE" ? "DE" : "UK";
    const key = `${m.productId}:${mp}`;
    const prev = aggMap.get(key) ?? {
      productId: m.productId,
      marketplace: mp,
      unitsSold: 0,
      revenue: 0,
      adSpend: 0,
      returnUnits: 0,
      days: 0,
    };
    prev.unitsSold += m.unitsSold;
    prev.revenue += m.revenue;
    prev.adSpend += m.adSpend;
    prev.returnUnits += m.returnUnits;
    prev.days += 1;
    aggMap.set(key, prev);
  }

  for (const agg of aggMap.values()) {
    const prod = prodMap.get(agg.productId);
    if (!prod) continue;
    const siteMatrix =
      agg.marketplace === "DE" ? prod.profitStress.de : prod.profitStress.uk;
    const curr = siteMatrix.currencySymbol;
    const actualAcosPct =
      agg.revenue > 0
        ? Math.round((agg.adSpend / agg.revenue) * 1000) / 10
        : 0;
    const maxAcosRedline = siteMatrix.maxBreakEvenAcosPct;
    const returnRatePct =
      agg.unitsSold > 0
        ? Math.round((agg.returnUnits / agg.unitsSold) * 1000) / 10
        : 0;

    const stock = agg.marketplace === "DE" ? prod.deFbaStock : prod.ukFbaStock;
    const avgDaily =
      (agg.marketplace === "DE" ? prod.deDailySales : prod.ukDailySales) ||
      (agg.days > 0 ? agg.unitsSold / agg.days : 0);
    const dos =
      avgDaily > 0 ? Math.round((stock / avgDaily) * 10) / 10 : null;

    const upsertSuggestion = async (payload: {
      triggerType: string;
      severity: "CRITICAL" | "WARNING" | "INFO";
      title: string;
      evidenceText: string;
      recommendedAction: string;
    }) => {
      const existingPending = await prisma.adReviewSuggestion.findFirst({
        where: {
          productId: prod.id,
          marketplace: agg.marketplace,
          triggerType: payload.triggerType,
          status: "PENDING",
        },
      });
      if (existingPending) {
        await prisma.adReviewSuggestion.update({
          where: { id: existingPending.id },
          data: payload,
        });
      } else {
        await prisma.adReviewSuggestion.create({
          data: {
            productId: prod.id,
            marketplace: agg.marketplace,
            status: "PENDING",
            ...payload,
          },
        });
      }
    };

    // Rule 1: Actual ACOS > Max Break-Even ACOS Redline
    if (agg.revenue > 0 && actualAcosPct > maxAcosRedline) {
      const overPct = Math.round((actualAcosPct - maxAcosRedline) * 10) / 10;
      await upsertSuggestion({
        triggerType: "ACOS_OVER_REDLINE",
        severity: "CRITICAL",
        title: `${prod.localSku} (${agg.marketplace}) 实际 ACOS 突破盈亏红线 (+${overPct}%)`,
        evidenceText: `累计 ${agg.days} 天销售额 ${curr}${agg.revenue.toFixed(
          2
        )}，广告花费 ${curr}${agg.adSpend.toFixed(
          2
        )}，实际 ACOS ${actualAcosPct}% 已高于最大可承受 ACOS 红线 ${maxAcosRedline}%（广告已侵蚀全部净利润）。`,
        recommendedAction: `人工核查搜索词报告：否词过滤高花费零转化长尾词，将核心大词竞价下调 15%–20%，或检查售价是否低于保本价 ${curr}${siteMatrix.breakEvenPrice.toFixed(
          2
        )}。`,
      });
    }

    // Rule 2: Low Inventory + High Ad Spend (Stockout Burn Risk)
    if (dos !== null && dos < 21 && agg.adSpend > 0) {
      await upsertSuggestion({
        triggerType: "LOW_STOCK_HIGH_SPEND",
        severity: "CRITICAL",
        title: `${prod.localSku} (${agg.marketplace}) 低库存高广告消耗预警（DOS 仅 ${dos} 天）`,
        evidenceText: `当前 ${agg.marketplace} FBA 库存 ${stock} 件，日均销 ${avgDaily.toFixed(
          1
        )} 件（可售天数 ${dos} 天 < 21 天安全线），近期仍消耗广告费 ${curr}${agg.adSpend.toFixed(
          2
        )}。`,
        recommendedAction:
          "建议人工下调自动广告及广泛匹配预算 30%–50%，适当微调售价控流速，避免断货导致自然排名清零，同时立即前往海运排期发起补货。",
      });
    }

    // Rule 3: Abnormal Return Rate (DE > 12%, UK > 6%)
    const retLimit = agg.marketplace === "DE" ? 12 : 6;
    if (agg.unitsSold >= 5 && returnRatePct > retLimit) {
      await upsertSuggestion({
        triggerType: "HIGH_RETURN_RATE",
        severity: "WARNING",
        title: `${prod.localSku} (${agg.marketplace}) 退货率超阈值 (${returnRatePct}% > ${retLimit}%)`,
        evidenceText: `累计售出 ${agg.unitsSold} 件，退货 ${agg.returnUnits} 件（退货率 ${returnRatePct}%），超出 ${agg.marketplace} 站风控阈值 ${retLimit}%。`,
        recommendedAction:
          "建议立刻导出 1–3 星差评至「VOC 差评分析」定位是否为包装破损、缺配件或尺码描述误差，暂停加大广告投放直至整改完成。",
      });
    }
  }
}

export async function GET() {
  try {
    const [productsRaw, metrics, suggestions] = await Promise.all([
      prisma.product.findMany({
        orderBy: { updatedAt: "desc" },
        include: PRODUCT_FULL_INCLUDE,
      }),
      prisma.dailyPerformanceMetric.findMany({
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        take: 180,
        include: {
          product: { select: { id: true, localSku: true, nameCn: true } },
        },
      }),
      prisma.adReviewSuggestion.findMany({
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        take: 60,
        include: {
          product: { select: { id: true, localSku: true, nameCn: true } },
        },
      }),
    ]);

    const serializedProducts = productsRaw.map(serializeProduct);
    const prodMap = new Map(serializedProducts.map((p) => [p.id, p]));

    // Build per-SKU + Marketplace P&L & ACOS Redline summary
    const summaryMap = new Map<
      string,
      {
        productId: string;
        localSku: string;
        nameCn: string;
        marketplace: "UK" | "DE";
        currencySymbol: "£" | "€";
        days: number;
        unitsSold: number;
        revenue: number;
        adSpend: number;
        returnUnits: number;
        actualAcosPct: number;
        maxBreakEvenAcosPct: number;
        breakEvenPrice: number;
        acosOverRedline: boolean;
        returnRatePct: number;
        dos: number | null;
      }
    >();

    for (const m of metrics) {
      const prod = prodMap.get(m.productId);
      if (!prod) continue;
      const mp: "UK" | "DE" = m.marketplace === "DE" ? "DE" : "UK";
      const key = `${m.productId}:${mp}`;
      const siteMatrix =
        mp === "DE" ? prod.profitStress.de : prod.profitStress.uk;

      const cur = summaryMap.get(key) ?? {
        productId: prod.id,
        localSku: prod.localSku,
        nameCn: prod.nameCn,
        marketplace: mp,
        currencySymbol: siteMatrix.currencySymbol,
        days: 0,
        unitsSold: 0,
        revenue: 0,
        adSpend: 0,
        returnUnits: 0,
        actualAcosPct: 0,
        maxBreakEvenAcosPct: siteMatrix.maxBreakEvenAcosPct,
        breakEvenPrice: siteMatrix.breakEvenPrice,
        acosOverRedline: false,
        returnRatePct: 0,
        dos: null,
      };
      cur.days += 1;
      cur.unitsSold += m.unitsSold;
      cur.revenue = Math.round((cur.revenue + m.revenue) * 100) / 100;
      cur.adSpend = Math.round((cur.adSpend + m.adSpend) * 100) / 100;
      cur.returnUnits += m.returnUnits;
      summaryMap.set(key, cur);
    }

    const skuSummaries = Array.from(summaryMap.values()).map((s) => {
      const prod = prodMap.get(s.productId)!;
      const actualAcosPct =
        s.revenue > 0 ? Math.round((s.adSpend / s.revenue) * 1000) / 10 : 0;
      const returnRatePct =
        s.unitsSold > 0
          ? Math.round((s.returnUnits / s.unitsSold) * 1000) / 10
          : 0;
      const stock = s.marketplace === "DE" ? prod.deFbaStock : prod.ukFbaStock;
      const daily =
        (s.marketplace === "DE" ? prod.deDailySales : prod.ukDailySales) ||
        (s.days > 0 ? s.unitsSold / s.days : 0);
      const dos = daily > 0 ? Math.round((stock / daily) * 10) / 10 : null;
      return {
        ...s,
        actualAcosPct,
        returnRatePct,
        acosOverRedline: s.revenue > 0 && actualAcosPct > s.maxBreakEvenAcosPct,
        dos,
      };
    });

    return NextResponse.json({
      metrics,
      skuSummaries,
      suggestions,
      products: serializedProducts.map((p) => ({
        id: p.id,
        localSku: p.localSku,
        nameCn: p.nameCn,
        ukMaxAcos: p.profitStress.uk.maxBreakEvenAcosPct,
        deMaxAcos: p.profitStress.de.maxBreakEvenAcosPct,
      })),
    });
  } catch (error) {
    console.error("GET /api/operations/pnl error:", error);
    return NextResponse.json({ error: "读取经营复盘数据失败" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      rows?: IncomingMetricRow[];
      date?: string;
      marketplace?: "UK" | "DE";
      productId?: string;
      msku?: string;
      unitsSold?: number;
      revenue?: number;
      adSpend?: number;
      returnUnits?: number;
    };

    const rawRows: IncomingMetricRow[] = Array.isArray(body.rows)
      ? body.rows
      : body.productId && body.date
      ? [
          {
            date: body.date,
            marketplace: body.marketplace === "DE" ? "DE" : "UK",
            productId: body.productId,
            msku: body.msku,
            unitsSold: Number(body.unitsSold) || 0,
            revenue: Number(body.revenue) || 0,
            adSpend: Number(body.adSpend) || 0,
            returnUnits: Number(body.returnUnits) || 0,
          },
        ]
      : [];

    if (rawRows.length === 0) {
      return NextResponse.json(
        { error: "请提供至少一条有效经营日报数据" },
        { status: 400 }
      );
    }

    const productsRaw = await prisma.product.findMany({
      include: PRODUCT_FULL_INCLUDE,
    });
    const serializedProducts = productsRaw.map(serializeProduct);
    const byId = new Map(productsRaw.map((p) => [p.id, p]));
    const byLocalSku = new Map(
      productsRaw.map((p) => [p.localSku.toUpperCase(), p])
    );
    const byMsku = new Map<string, string>();
    for (const p of productsRaw) {
      for (const m of p.mappings) {
        byMsku.set(`${m.marketplace}:${m.msku.toUpperCase()}`, p.id);
        byMsku.set(m.msku.toUpperCase(), p.id);
      }
    }

    let importedCount = 0;
    const unmatchedSkus: string[] = [];

    for (const row of rawRows) {
      const date = String(row.date || "").trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const mp: "UK" | "DE" =
        String(row.marketplace || "UK").toUpperCase() === "DE" ? "DE" : "UK";

      let resolvedProductId = row.productId ? byId.get(row.productId)?.id : undefined;
      if (!resolvedProductId && row.localSku) {
        resolvedProductId = byLocalSku.get(row.localSku.trim().toUpperCase())?.id;
      }
      if (!resolvedProductId && row.msku) {
        resolvedProductId =
          byMsku.get(`${mp}:${row.msku.trim().toUpperCase()}`) ||
          byMsku.get(row.msku.trim().toUpperCase());
      }

      if (!resolvedProductId) {
        unmatchedSkus.push(row.localSku || row.msku || "未知SKU");
        continue;
      }

      await prisma.dailyPerformanceMetric.upsert({
        where: {
          date_marketplace_productId: {
            date,
            marketplace: mp,
            productId: resolvedProductId,
          },
        },
        create: {
          date,
          marketplace: mp,
          productId: resolvedProductId,
          msku: String(row.msku || "").trim(),
          unitsSold: Math.max(0, Math.round(Number(row.unitsSold) || 0)),
          revenue: Math.max(0, Math.round((Number(row.revenue) || 0) * 100) / 100),
          adSpend: Math.max(0, Math.round((Number(row.adSpend) || 0) * 100) / 100),
          returnUnits: Math.max(0, Math.round(Number(row.returnUnits) || 0)),
        },
        update: {
          msku: String(row.msku || "").trim(),
          unitsSold: Math.max(0, Math.round(Number(row.unitsSold) || 0)),
          revenue: Math.max(0, Math.round((Number(row.revenue) || 0) * 100) / 100),
          adSpend: Math.max(0, Math.round((Number(row.adSpend) || 0) * 100) / 100),
          returnUnits: Math.max(0, Math.round(Number(row.returnUnits) || 0)),
        },
      });
      importedCount += 1;
    }

    if (importedCount === 0) {
      return NextResponse.json(
        {
          error:
            unmatchedSkus.length > 0
              ? `未能匹配到商品中心 SKU（未命中：${Array.from(
                  new Set(unmatchedSkus)
                )
                  .slice(0, 5)
                  .join("、")}），请确认 Local SKU 或平台 MSKU 已绑定。`
              : "未导入任何有效数据，请检查日期格式 YYYY-MM-DD。",
        },
        { status: 400 }
      );
    }

    // Trigger deterministic Human-in-the-Loop ACOS & inventory diagnostics
    const recentMetrics = await prisma.dailyPerformanceMetric.findMany({
      orderBy: { date: "desc" },
      take: 180,
    });
    await runDeterministicRiskDiagnostics(serializedProducts, recentMetrics);

    return NextResponse.json(
      {
        ok: true,
        importedCount,
        unmatchedCount: unmatchedSkus.length,
        message: `已写入 ${importedCount} 条经营日报并完成 ACOS 红线风控诊断（若触发超红线/低库存风险，已生成待人工确认建议单）。`,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST /api/operations/pnl error:", error);
    return NextResponse.json({ error: "写入经营日报失败" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      suggestionId?: string;
      status?: "ACCEPTED" | "IGNORED" | "PENDING";
    };
    const id = String(body.suggestionId || "").trim();
    if (!id) {
      return NextResponse.json({ error: "缺少建议单 ID" }, { status: 400 });
    }
    const nextStatus =
      body.status === "ACCEPTED" || body.status === "IGNORED"
        ? body.status
        : "PENDING";

    const updated = await prisma.adReviewSuggestion.update({
      where: { id },
      data: {
        status: nextStatus,
        reviewedAt: nextStatus === "PENDING" ? null : new Date(),
      },
    });
    return NextResponse.json({ ok: true, suggestion: updated });
  } catch (error) {
    console.error("PUT /api/operations/pnl error:", error);
    return NextResponse.json({ error: "更新建议审核状态失败" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json({ error: "缺少日报记录 ID" }, { status: 400 });
    }
    await prisma.dailyPerformanceMetric.deleteMany({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/operations/pnl error:", error);
    return NextResponse.json({ error: "删除日报记录失败" }, { status: 500 });
  }
}
