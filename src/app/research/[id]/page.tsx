import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { serializeResearch } from "@/lib/research-serializer";
import { ResearchWorkbench } from "@/components/ResearchWorkbench";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function ResearchDetailPage({ params }: PageProps) {
  const { id } = await params;

  const record = await prisma.productResearch.findUnique({
    where: { id },
    include: {
      competitors: {
        orderBy: { monthlySales: "desc" },
      },
      product: true,
    },
  });

  if (!record) {
    notFound();
  }

  const initialData = serializeResearch(record);
  return <ResearchWorkbench mode="edit" initialData={initialData} />;
}
