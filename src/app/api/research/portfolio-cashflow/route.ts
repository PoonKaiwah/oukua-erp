import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { serializeResearchWithPriors } from "@/lib/research-serializer";
import type { CalibrationPrior } from "@/lib/evaluation";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      researchIds?: unknown[];
      totalBudgetRmb?: number;
      siteMode?: "PRIMARY" | "UK" | "DE" | "BOTH";
    };

    const researchIds = Array.isArray(body?.researchIds)
      ? Array.from(
          new Set(
            body.researchIds
              .map((x) => String(x || "").trim())
              .filter(Boolean)
          )
        )
      : [];

    if (researchIds.length === 0) {
      return NextResponse.json(
        { error: "请至少选择一个选品课题（researchIds）进行组合现金流模拟。" },
        { status: 400 }
      );
    }

    const totalBudgetRmb = Math.max(0, Number(body?.totalBudgetRmb) || 0);
    const siteMode = body?.siteMode || "PRIMARY";

    const [records, activeCalibrations] = await Promise.all([
      prisma.productResearch.findMany({
        where: { id: { in: researchIds } },
        include: {
          competitors: { orderBy: { monthlySales: "desc" } },
          snapshots: { orderBy: { createdAt: "desc" }, take: 20 },
          product: true,
        },
      }),
      prisma.modelCalibrationRecord.findMany({
        where: { isActive: true },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    if (records.length === 0) {
      return NextResponse.json(
        { error: "未找到对应的选品课题记录" },
        { status: 404 }
      );
    }

    const pickPrior = (
      researchId: string,
      site: "UK" | "DE"
    ): CalibrationPrior | null => {
      const exact = activeCalibrations.find(
        (c) => c.site.toUpperCase() === site && c.researchId === researchId
      );
      const globalFallback = activeCalibrations.find(
        (c) => c.site.toUpperCase() === site && !c.researchId
      );
      const hit = exact || globalFallback;
      if (!hit) return null;
      return {
        id: hit.id,
        categoryTag: hit.categoryTag,
        site,
        actualAvgPrice: hit.actualAvgPrice,
        actualReturnRatePct: hit.actualReturnRatePct,
        actualAvgCpc: hit.actualAvgCpc,
        actualFreightPerKg: hit.actualFreightPerKg,
        notes: hit.notes,
        isActive: hit.isActive,
      };
    };

    // Aggregate M1..M12 across all selected projects
    const monthlyAgg = Array.from({ length: 12 }, (_, idx) => ({
      month: idx + 1,
      totalInflowRmb: 0,
      totalOutflowRmb: 0,
      netCashflowRmb: 0,
      cumulativeCashflowRmb: 0,
      remainingBudgetRmb: totalBudgetRmb,
      isBreached: false,
      shortfallRmb: 0,
    }));

    const perProjectSummary: Array<{
      researchId: string;
      name: string;
      strategyTrack: string;
      selectedSites: string[];
      verdict: string;
      peakCashTroughRmb: number;
      cashBreakevenMonth: number | null;
      annualNetProfitRmb: number;
      annualizedRoicPct: number;
      sortPriorityKey: number;
    }> = [];

    let jointAnnualNetProfitRmb = 0;

    for (const rec of records) {
      const serialized = serializeResearchWithPriors(rec, {
        calibrationPriors: {
          uk: pickPrior(rec.id, "UK"),
          de: pickPrior(rec.id, "DE"),
        },
      });
      const q = serialized.evaluation.quantDecision;

      const selectedAnalyses =
        siteMode === "BOTH"
          ? [q.uk, q.de]
          : siteMode === "UK"
          ? [q.uk]
          : siteMode === "DE"
          ? [q.de]
          : [q.primarySite === "DE" ? q.de : q.uk];

      let projPeak = 0;
      let projProfit = 0;

      for (const a of selectedAnalyses) {
        projPeak += a.cashflow.peakCashTroughRmb;
        projProfit += a.cashflow.totalPeriodNetProfitRmb;
        jointAnnualNetProfitRmb += a.cashflow.totalPeriodNetProfitRmb;

        for (const pt of a.cashflow.monthlyCashflow) {
          if (pt.month >= 1 && pt.month <= 12) {
            const slot = monthlyAgg[pt.month - 1];
            slot.totalInflowRmb += Math.round(pt.revenueRmb);
            slot.totalOutflowRmb += Math.round(pt.outflowRmb);
            slot.netCashflowRmb += Math.round(pt.netCashflowRmb);
          }
        }
      }

      const primary = selectedAnalyses[0];
      perProjectSummary.push({
        researchId: rec.id,
        name: rec.name,
        strategyTrack: q.strategyTrack,
        selectedSites: selectedAnalyses.map((a) => a.site),
        verdict: q.overallVerdict,
        peakCashTroughRmb: projPeak,
        cashBreakevenMonth: primary.cashflow.cashBreakevenMonth,
        annualNetProfitRmb: Math.round(projProfit),
        annualizedRoicPct:
          projPeak > 0 ? round1((projProfit / projPeak) * 100) : 0,
        sortPriorityKey: q.sortPriorityKey,
      });
    }

    let runningCumulative = 0;
    let minCumulative = 0;
    let firstBreachMonth: number | null = null;
    let maxShortfallRmb = 0;
    let jointBreakevenMonth: number | null = null;

    for (const slot of monthlyAgg) {
      runningCumulative += slot.netCashflowRmb;
      slot.cumulativeCashflowRmb = runningCumulative;
      if (runningCumulative < minCumulative) {
        minCumulative = runningCumulative;
      }
      slot.remainingBudgetRmb = Math.round(totalBudgetRmb + runningCumulative);
      if (slot.remainingBudgetRmb < 0) {
        slot.isBreached = true;
        slot.shortfallRmb = Math.abs(slot.remainingBudgetRmb);
        if (firstBreachMonth === null) firstBreachMonth = slot.month;
        if (slot.shortfallRmb > maxShortfallRmb) {
          maxShortfallRmb = slot.shortfallRmb;
        }
      }
      if (slot.month >= 3 && jointBreakevenMonth === null && runningCumulative >= 0) {
        jointBreakevenMonth = slot.month;
      }
    }

    const jointPeakCashTroughRmb = Math.round(Math.abs(minCumulative));
    const isCashflowBreached =
      totalBudgetRmb > 0 && jointPeakCashTroughRmb > totalBudgetRmb;
    const jointAnnualizedRoicPct =
      jointPeakCashTroughRmb > 0
        ? round1((jointAnnualNetProfitRmb / jointPeakCashTroughRmb) * 100)
        : 0;

    return NextResponse.json({
      ok: true,
      projectCount: perProjectSummary.length,
      totalBudgetRmb: Math.round(totalBudgetRmb),
      jointPeakCashTroughRmb,
      isCashflowBreached,
      firstBreachMonth,
      maxShortfallRmb,
      jointBreakevenMonth,
      jointAnnualNetProfitRmb: Math.round(jointAnnualNetProfitRmb),
      jointAnnualizedRoicPct,
      summaryText: isCashflowBreached
        ? `⚠️ 资金穿仓预警：联合峰值资金占用 ¥${jointPeakCashTroughRmb.toLocaleString()}，超过总预算 ¥${Math.round(
            totalBudgetRmb
          ).toLocaleString()}；预计第 M${firstBreachMonth} 月穿仓，最大缺口 ¥${maxShortfallRmb.toLocaleString()}。`
        : `✅ 资金安全：${perProjectSummary.length} 个项目联合峰值占用 ¥${jointPeakCashTroughRmb.toLocaleString()}，在 ¥${Math.round(
            totalBudgetRmb
          ).toLocaleString()} 预算内，联合年化 ROIC ${jointAnnualizedRoicPct}%。`,
      combinedMonthlyCashflow: monthlyAgg,
      perProjectSummary: perProjectSummary.sort(
        (a, b) => b.sortPriorityKey - a.sortPriorityKey
      ),
      dataSource: "CALCULATED",
    });
  } catch (error) {
    console.error("POST /api/research/portfolio-cashflow error:", error);
    return NextResponse.json(
      { error: "组合现金流叠加模拟失败" },
      { status: 500 }
    );
  }
}
