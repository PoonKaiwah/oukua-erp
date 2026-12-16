import { prisma } from "@/lib/prisma";
import {
  generateNextLocalSku,
  PRODUCT_FULL_INCLUDE,
  serializeProduct,
} from "@/lib/product-server";
import { normalizeCompetitorSite } from "@/lib/competitor-utils";
import type { ResearchStatus, TargetSite } from "@/lib/evaluation";
import type { ResearchPrepProject } from "@/lib/product-prep-types";
import { ProductsCenterClient } from "@/components/ProductsCenterClient";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{
    open?: string;
    tab?: string;
    researchId?: string;
  }>;
}

function normalizeTab(raw?: string): "sku" | "packaging" {
  const s = String(raw || "").toLowerCase().trim();
  if (s === "packaging" || s === "bom") return "packaging";
  return "sku";
}

export default async function ProductsPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const openId = typeof sp?.open === "string" ? sp.open.trim() : null;
  const initialTab = normalizeTab(sp?.tab);
  const initialResearchId =
    typeof sp?.researchId === "string" ? sp.researchId.trim() : null;

  const [rows, researchRows, suggestedNextSku] = await Promise.all([
    prisma.product.findMany({
      orderBy: [{ updatedAt: "desc" }],
      include: PRODUCT_FULL_INCLUDE,
    }),
    prisma.productResearch.findMany({
      orderBy: [{ updatedAt: "desc" }],
      include: {
        product: { select: { id: true, localSku: true } },
        competitors: {
          orderBy: { monthlySales: "desc" },
          take: 30,
          select: {
            id: true,
            site: true,
            asin: true,
            brand: true,
            title: true,
            imageUrl: true,
            price: true,
            currency: true,
            monthlySales: true,
            rating: true,
            sizeTier: true,
          },
        },
      },
    }),
    generateNextLocalSku("UK_DE"),
  ]);

  const serialized = rows.map(serializeProduct);

  const initialResearches: ResearchPrepProject[] = researchRows.map((r) => ({
    id: r.id,
    name: r.name,
    status: (r.status as ResearchStatus) || "RESEARCHING",
    targetSite: (r.targetSite as TargetSite) || "UK_DE",
    imageUrl: r.imageUrl || "",
    ukKeyword: r.ukKeyword || "",
    deKeyword: r.deKeyword || "",
    purchasePriceRmb: Number(r.purchasePriceRmb) || 0,
    packagingCostRmb: Number(r.packagingCostRmb) || 2.5,
    lengthCm: Number(r.lengthCm) || 0,
    widthCm: Number(r.widthCm) || 0,
    heightCm: Number(r.heightCm) || 0,
    weightG: Number(r.weightG) || 0,
    fbaSizeTier: r.fbaSizeTier || "",
    ukFbaFeeGbp: Number(r.ukFbaFeeGbp) || 0,
    deFbaFeeEur: Number(r.deFbaFeeEur) || 0,
    attrHasBattery: Boolean(r.attrHasBattery),
    attrFoodOrChild: Boolean(r.attrFoodOrChild),
    linkedProductId: r.product?.id ?? null,
    linkedLocalSku: r.product?.localSku ?? null,
    updatedAt: r.updatedAt.toISOString(),
    competitors: r.competitors.map((c) => {
      const normSite = normalizeCompetitorSite(c.site, c.currency);
      return {
        id: c.id,
        site: normSite,
        asin: c.asin,
        brand: c.brand || "",
        title: c.title || "",
        imageUrl: c.imageUrl || "",
        price: Number(c.price) || 0,
        currency: normSite === "DE" ? "EUR" : "GBP",
        monthlySales: Number(c.monthlySales) || 0,
        rating: Number(c.rating) || 0,
        sizeTier: c.sizeTier || "",
      };
    }),
  }));

  return (
    <ProductsCenterClient
      initialItems={serialized}
      initialResearches={initialResearches}
      suggestedNextSku={suggestedNextSku}
      initialOpenId={openId}
      initialTab={initialTab}
      initialResearchId={initialResearchId}
    />
  );
}
