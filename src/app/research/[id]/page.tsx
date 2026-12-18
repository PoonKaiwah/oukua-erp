import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import type { CalibrationPrior } from "@/lib/evaluation";
import { serializeResearchWithPriors } from "@/lib/research-serializer";
import { ResearchWorkbench } from "@/components/ResearchWorkbench";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function ResearchDetailPage({ params }: PageProps) {
  const { id } = await params;

  const [record, activeCalibrations] = await Promise.all([
    prisma.productResearch.findUnique({
      where: { id },
      include: {
        competitors: {
          orderBy: { monthlySales: "desc" },
        },
        snapshots: {
          orderBy: { createdAt: "desc" },
          take: 20,
        },
        product: true,
      },
    }),
    prisma.modelCalibrationRecord.findMany({
      where: {
        isActive: true,
        OR: [{ researchId: id }, { researchId: null }],
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  if (!record) {
    notFound();
  }

  const pickPrior = (site: "UK" | "DE"): CalibrationPrior | null => {
    const exact = activeCalibrations.find(
      (c) => c.site.toUpperCase() === site && c.researchId === id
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

  const initialData = serializeResearchWithPriors(record, {
    calibrationPriors: {
      uk: pickPrior("UK"),
      de: pickPrior("DE"),
    },
  });
  return <ResearchWorkbench mode="edit" initialData={initialData} />;
}
