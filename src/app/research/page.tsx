import { prisma } from "@/lib/prisma";
import { serializeResearch } from "@/lib/research-serializer";
import { ResearchListClient } from "@/components/ResearchListClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function ResearchListPage() {
  const records = await prisma.productResearch.findMany({
    include: {
      competitors: {
        orderBy: { monthlySales: "desc" },
      },
      product: true,
    },
    orderBy: { updatedAt: "desc" },
  });

  const initialItems = records.map(serializeResearch);
  return <ResearchListClient initialItems={initialItems} />;
}
