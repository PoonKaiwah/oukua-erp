import { prisma } from "@/lib/prisma";
import type { CalibrationPrior } from "@/lib/evaluation";
import { serializeResearchWithPriors } from "@/lib/research-serializer";
import { ResearchListClient } from "@/components/ResearchListClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ResearchListPage() {
  const [records, activeCalibrations] = await Promise.all([
    prisma.productResearch.findMany({
      include: {
        competitors: {
          orderBy: { monthlySales: "desc" },
        },
        snapshots: {
          orderBy: { createdAt: "desc" },
          take: 15,
        },
        product: true,
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.modelCalibrationRecord.findMany({
      where: { isActive: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const pickPrior = (
    researchId: string,
    site: "UK" | "DE"
  ): CalibrationPrior | null => {
    const exact = activeCalibrations.find(
      (c) => c.site.toUpperCase() === site && c.researchId === researchId
    );
    const fallback = activeCalibrations.find(
      (c) => c.site.toUpperCase() === site && !c.researchId
    );
    const hit = exact || fallback;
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

  const initialItems = records
    .map((rec) =>
      serializeResearchWithPriors(rec, {
        calibrationPriors: {
          uk: pickPrior(rec.id, "UK"),
          de: pickPrior(rec.id, "DE"),
        },
      })
    )
    .sort(
      (a, b) =>
        (b.evaluation.sortPriorityKey ?? 0) -
        (a.evaluation.sortPriorityKey ?? 0)
    );

  return <ResearchListClient initialItems={initialItems} />;
}
