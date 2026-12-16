import type { ResearchStatus, TargetSite } from "./evaluation";

export interface ResearchPrepCompetitor {
  id: string;
  site: "UK" | "DE";
  asin: string;
  brand: string;
  title: string;
  imageUrl: string;
  price: number;
  currency: "GBP" | "EUR";
  monthlySales: number;
  rating: number;
  sizeTier: string;
}

export interface ResearchPrepProject {
  id: string;
  name: string;
  status: ResearchStatus;
  targetSite: TargetSite;
  imageUrl: string;
  ukKeyword: string;
  deKeyword: string;
  purchasePriceRmb: number;
  packagingCostRmb: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  weightG: number;
  fbaSizeTier: string;
  ukFbaFeeGbp: number;
  deFbaFeeEur: number;
  attrHasBattery: boolean;
  attrFoodOrChild: boolean;
  linkedProductId: string | null;
  linkedLocalSku: string | null;
  updatedAt: string;
  competitors: ResearchPrepCompetitor[];
}

export interface SegmentedImageObject {
  id: number;
  labelCn: string;
  labelEn: string;
  category: "subject" | "person" | "prop" | "background" | "text_badge";
  layoutNote: string;
  /** Normalized [ymin, xmin, ymax, xmax] in 0..1000 space */
  box_2d: [number, number, number, number];
}
