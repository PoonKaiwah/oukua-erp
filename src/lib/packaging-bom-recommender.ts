import type { TargetSite } from "./evaluation";
import { getAmazonSizeTier, type AmazonSizeTierResult } from "./fba-size-tier";

export type PhysicalAttributeType =
  | "STANDARD_NON_FRAGILE"
  | "FRAGILE_GLASS_CERAMIC"
  | "ELECTRONIC_BATTERY"
  | "LIQUID_PASTE"
  | "TEXTILE_SOFT_COMPRESSIBLE";

export const PHYSICAL_ATTRIBUTE_OPTIONS: Array<{
  value: PhysicalAttributeType;
  label: string;
  description: string;
}> = [
  {
    value: "STANDARD_NON_FRAGILE",
    label: "常规不易碎品",
    description: "塑料/金属/硅胶/常规家居日用品，适用飞机盒或加厚磨砂袋",
  },
  {
    value: "FRAGILE_GLASS_CERAMIC",
    label: "易碎 / 玻璃陶瓷",
    description: "需气泡柱或 EPE 珍珠棉四面缓冲 + 五层加厚瓦楞彩盒（防 FBA 抛扔破损）",
  },
  {
    value: "ELECTRONIC_BATTERY",
    label: "带电 / 电子产品",
    description: "需防静电袋 + 缓冲内托 + 飞机盒 + 绝缘/电池安全警示贴",
  },
  {
    value: "LIQUID_PASTE",
    label: "液体 / 膏体",
    description: "符合亚马逊双封防漏要求：瓶口热缩封膜 + 密封 PE 袋 + 缓冲袋 + 瓦楞盒",
  },
  {
    value: "TEXTILE_SOFT_COMPRESSIBLE",
    label: "纺织 / 软体收纳",
    description: "可折叠/轻度真空压扁装入加厚磨砂自封袋，大幅压缩厚度争抢信封/小包裹档",
  },
];

export interface BomChecklistItem {
  id: string;
  materialName: string;
  category: "outer" | "cushion" | "label" | "compliance";
  specNote: string;
  quantityPerUnit: number;
  unitPriceRmb: number;
  checked: boolean;
  required: boolean;
  complianceRuleHint?: string;
}

export interface PackagingRecommendationInput {
  productName: string;
  targetSite: TargetSite;
  bareLengthCm: number;
  bareWidthCm: number;
  bareHeightCm: number;
  bareWeightG: number;
  unitsPerPack: number;
  physicalAttr: PhysicalAttributeType;
  preferSoftBagWhenEligible?: boolean;
}

export interface PackagingRecommendationResult {
  outerLengthCm: number;
  outerWidthCm: number;
  outerHeightCm: number;
  outerPackageTypeLabel: string;
  usesPolybag: boolean;
  polybagOpeningCm: number;
  requiresSuffocationWarning: boolean;
  bareTotalWeightG: number;
  packagingWeightG: number;
  grossWeightG: number;
  volumetricWeightG: number;
  ukTier: AmazonSizeTierResult | null;
  deTier: AmazonSizeTierResult | null;
  recommendedFbaSizeTier: string;
  bomItems: BomChecklistItem[];
  totalBomCostRmb: number;
  compressionTips: string[];
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Stack N bare units smartly to keep the outer box compact & avoid blowing up volumetric weight.
 */
function computePackedBareDims(
  bareL: number,
  bareW: number,
  bareH: number,
  unitsPerPack: number
): [number, number, number] {
  const [L, W, H] = [bareL, bareW, bareH].sort((a, b) => b - a);
  const n = Math.max(1, Math.round(unitsPerPack));
  if (n === 1) return [L, W, H];
  if (n <= 3) {
    return [L, W, round1(H * n)].sort((a, b) => b - a) as [number, number, number];
  }
  // For 4+ pcs, stack in 2 columns along W and ceil(n/2) along H
  const cols = 2;
  const rows = Math.ceil(n / cols);
  return [L, round1(W * cols), round1(H * rows)].sort((a, b) => b - a) as [
    number,
    number,
    number
  ];
}

export function computePackagingRecommendation(
  input: PackagingRecommendationInput
): PackagingRecommendationResult {
  const rawL = Math.max(0, Number(input.bareLengthCm) || 0);
  const rawW = Math.max(0, Number(input.bareWidthCm) || 0);
  const rawH = Math.max(0, Number(input.bareHeightCm) || 0);
  const bareSingleWeightG = Math.max(0, Math.round(Number(input.bareWeightG) || 0));
  const units = Math.max(1, Math.round(Number(input.unitsPerPack) || 1));
  const bareTotalWeightG = bareSingleWeightG * units;

  const hasDims = rawL > 0 && rawW > 0 && rawH > 0;
  const [packedL, packedW, packedH] = hasDims
    ? computePackedBareDims(rawL, rawW, rawH, units)
    : [0, 0, 0];

  let addL = 1.5;
  let addW = 1.5;
  let addH = 1.0;
  let heightFactor = 1.0;
  let usesPolybag = false;
  let outerPackageTypeLabel = "三层特硬瓦楞飞机盒";
  let outerUnitPriceRmb = 1.25;
  let outerWeightBaseG = 48;

  switch (input.physicalAttr) {
    case "TEXTILE_SOFT_COMPRESSIBLE": {
      usesPolybag = true;
      heightFactor = 0.68; // 轻度排气压缩厚度约 32%
      addL = 1.2;
      addW = 1.2;
      addH = 0.4;
      outerPackageTypeLabel = "16丝加厚磨砂 CPE/PE 自封袋（排气孔）";
      outerUnitPriceRmb = 0.55;
      outerWeightBaseG = 16;
      break;
    }
    case "FRAGILE_GLASS_CERAMIC": {
      usesPolybag = false;
      addL = 3.5;
      addW = 3.5;
      addH = 3.5;
      outerPackageTypeLabel = "五层加厚双坑防摔瓦楞彩盒";
      outerUnitPriceRmb = 2.6;
      outerWeightBaseG = 115;
      break;
    }
    case "ELECTRONIC_BATTERY": {
      usesPolybag = false;
      addL = 2.5;
      addW = 2.5;
      addH = 2.0;
      outerPackageTypeLabel = "特硬三层牛皮/白卡飞机盒 + 内托";
      outerUnitPriceRmb = 1.85;
      outerWeightBaseG = 72;
      break;
    }
    case "LIQUID_PASTE": {
      usesPolybag = true; // 需要内套密封防漏 PE 袋
      addL = 2.5;
      addW = 2.5;
      addH = 2.5;
      outerPackageTypeLabel = "防漏瓦楞飞机盒（内套双封防漏袋）";
      outerUnitPriceRmb = 1.95;
      outerWeightBaseG = 85;
      break;
    }
    case "STANDARD_NON_FRAGILE":
    default: {
      const thinAndLight =
        hasDims && packedH <= 3.2 && bareTotalWeightG <= 500 && input.preferSoftBagWhenEligible;
      if (thinAndLight) {
        usesPolybag = true;
        addL = 1.2;
        addW = 1.2;
        addH = 0.4;
        outerPackageTypeLabel = "14丝加厚透明自封 PE 袋（争抢信封档）";
        outerUnitPriceRmb = 0.38;
        outerWeightBaseG = 12;
      } else {
        usesPolybag = true; // 常规品飞机盒内通常套透明 OPP/PE 防尘袋
        addL = 1.5;
        addW = 1.5;
        addH = 1.0;
        outerPackageTypeLabel = "三层特硬 E 坑牛皮纸飞机盒";
        outerUnitPriceRmb = 1.25;
        outerWeightBaseG = 48;
      }
      break;
    }
  }

  const outerLengthCm = hasDims ? round1(packedL + addL) : 0;
  const outerWidthCm = hasDims ? round1(packedW + addW) : 0;
  const outerHeightCm = hasDims ? round1(packedH * heightFactor + addH) : 0;

  // Estimate packaging weight dynamically scaled by box surface area
  const surfaceAreaCm2 = hasDims
    ? 2 *
      (outerLengthCm * outerWidthCm +
        outerLengthCm * outerHeightCm +
        outerWidthCm * outerHeightCm)
    : 1200;
  const areaScale = Math.max(0.65, Math.min(3.5, surfaceAreaCm2 / 1400));
  const packagingWeightG =
    hasDims || bareTotalWeightG > 0
      ? Math.max(12, Math.round(outerWeightBaseG * areaScale + 8))
      : 0;
  const grossWeightG = bareTotalWeightG + packagingWeightG;
  const volumetricWeightG = hasDims
    ? Math.round((outerLengthCm * outerWidthCm * outerHeightCm) / 5)
    : 0;

  // Scale box price gently for larger boxes
  const scaledOuterPrice = round2(
    outerUnitPriceRmb * Math.max(0.85, Math.min(2.6, Math.sqrt(areaScale)))
  );

  // Polybag opening width check: Amazon UK/DE mandatory suffocation warning if opening >= 5 inches (12.7 cm)
  const polybagOpeningCm = hasDims ? Math.min(outerLengthCm, outerWidthCm) : 15;
  const requiresSuffocationWarning = usesPolybag && polybagOpeningCm >= 12.7;

  const ukTier = getAmazonSizeTier(
    "UK",
    outerLengthCm,
    outerWidthCm,
    outerHeightCm,
    grossWeightG
  );
  const deTier = getAmazonSizeTier(
    "DE",
    outerLengthCm,
    outerWidthCm,
    outerHeightCm,
    grossWeightG
  );

  const primaryTier = input.targetSite === "DE" ? deTier : ukTier;
  const recommendedFbaSizeTier = primaryTier?.tierLabel || "";

  const sizeSpecStr = hasDims
    ? `${outerLengthCm}×${outerWidthCm}×${outerHeightCm}cm`
    : "按实物尺寸定制";

  // Build complete UK/DE compliant Packaging BOM checklist
  const bomItems: BomChecklistItem[] = [];

  // 1. Outer package
  bomItems.push({
    id: "bom-outer",
    materialName: outerPackageTypeLabel,
    category: "outer",
    specNote: `推荐外径 ${sizeSpecStr}（含缓冲余量）`,
    quantityPerUnit: 1,
    unitPriceRmb: scaledOuterPrice,
    checked: true,
    required: true,
  });

  // 2. Inner cushioning / protection
  if (input.physicalAttr === "FRAGILE_GLASS_CERAMIC") {
    bomItems.push({
      id: "bom-cushion-fragile",
      materialName: "加厚气泡柱 / EPE 珍珠棉四面缓冲套",
      category: "cushion",
      specNote: "单边 ≥ 1.5cm 缓冲，满足 FBA 80cm 跌落测试",
      quantityPerUnit: 1,
      unitPriceRmb: 1.45,
      checked: true,
      required: true,
    });
    bomItems.push({
      id: "bom-fragile-sticker",
      materialName: "易碎品红底警示贴（Fragile / Zerbrechlich）",
      category: "label",
      specNote: "英德双语易碎防压贴纸 50×30mm",
      quantityPerUnit: 1,
      unitPriceRmb: 0.06,
      checked: true,
      required: false,
    });
  } else if (input.physicalAttr === "ELECTRONIC_BATTERY") {
    bomItems.push({
      id: "bom-esd-bag",
      materialName: "防静电屏蔽袋 + 缓冲气泡袋",
      category: "cushion",
      specNote: `适配裸品 ${hasDims ? `${packedL}×${packedW}cm` : "电子主板防静电防震"}`,
      quantityPerUnit: 1,
      unitPriceRmb: 0.55,
      checked: true,
      required: true,
    });
    bomItems.push({
      id: "bom-battery-warn",
      materialName: "UN3481 锂电池安全贴 / WEEE 垃圾桶标",
      category: "compliance",
      specNote: "含电池或带电产品入仓必贴",
      quantityPerUnit: 1,
      unitPriceRmb: 0.1,
      checked: true,
      required: true,
      complianceRuleHint: "英国/德国带电产品法定入仓及 WEEE 标识要求",
    });
  } else if (input.physicalAttr === "LIQUID_PASTE") {
    bomItems.push({
      id: "bom-leakproof",
      materialName: "热缩封口膜 + 双重防漏密封 PE 袋",
      category: "cushion",
      specNote: "亚马逊液体双封强制规范（瓶盖热缩 + 外套防漏密封袋）",
      quantityPerUnit: 1,
      unitPriceRmb: 0.65,
      checked: true,
      required: true,
      complianceRuleHint: "Amazon FBA Liquids Prep 强制防漏双封要求",
    });
  } else if (input.physicalAttr === "TEXTILE_SOFT_COMPRESSIBLE") {
    bomItems.push({
      id: "bom-desiccant",
      materialName: "硅胶防潮干燥剂（2g）",
      category: "cushion",
      specNote: "海运高湿防霉，避免英德买家开箱异味差评",
      quantityPerUnit: 1,
      unitPriceRmb: 0.08,
      checked: true,
      required: false,
    });
  } else {
    bomItems.push({
      id: "bom-inner-opp",
      materialName: "内层防尘气泡袋 / 透明自封 PE 袋",
      category: "cushion",
      specNote: "防刮花防灰尘，提升买家开箱质感",
      quantityPerUnit: 1,
      unitPriceRmb: 0.25,
      checked: true,
      required: false,
    });
  }

  // 3. FNSKU Barcode Label (always mandatory for Amazon FBA)
  bomItems.push({
    id: "bom-fnsku",
    materialName: "FNSKU 亚马逊商品条码贴纸",
    category: "label",
    specNote: "热敏三防 40×30mm（必须完全覆盖原厂 EAN/条码）",
    quantityPerUnit: 1,
    unitPriceRmb: 0.06,
    checked: true,
    required: true,
    complianceRuleHint: "Amazon FBA 入仓必备商品识别条码",
  });

  // 4. Made in China Country-of-Origin Label (mandatory customs clearance in UK & DE)
  bomItems.push({
    id: "bom-origin",
    materialName: "Made in China 原产地贴纸",
    category: "compliance",
    specNote: "30×10mm 清晰英文标识（贴于单品外包装及外箱）",
    quantityPerUnit: 1,
    unitPriceRmb: 0.04,
    checked: true,
    required: true,
    complianceRuleHint: "英国与德国海关进口清关硬性要求",
  });

  // 5. Polybag Suffocation Warning Label (auto-checked if polybag opening >= 5 inches = 12.7 cm!)
  bomItems.push({
    id: "bom-suffocation",
    materialName: "防窒息警示贴 / 警示袋（Suffocation Warning）",
    category: "compliance",
    specNote: requiresSuffocationWarning
      ? `检测到塑料袋开口宽度约 ${polybagOpeningCm.toFixed(1)}cm ≥ 12.7cm (5英寸)，已自动勾选英德双语防窒息警示！`
      : "塑料袋开口 < 5英寸 (12.7cm) 或未用塑料袋，可按需选贴",
    quantityPerUnit: 1,
    unitPriceRmb: 0.08,
    checked: requiresSuffocationWarning,
    required: requiresSuffocationWarning,
    complianceRuleHint:
      "Amazon UK/DE 强制规定：塑料袋开口 ≥ 5 英寸（12.7 cm）必须印有或贴有防窒息警示语（英/德文）",
  });

  // 6. Germany VerpackG / EU & UK GPSR Responsible Person Sticker
  const needsDe = input.targetSite === "DE" || input.targetSite === "UK_DE";
  const needsUk = input.targetSite === "UK" || input.targetSite === "UK_DE";
  bomItems.push({
    id: "bom-gpsr-verpackg",
    materialName:
      needsDe && needsUk
        ? "欧代/英代 GPSR 贴纸 + 德国 VerpackG 回收标"
        : needsDe
        ? "欧代 GPSR 责任人贴纸 + 德国 VerpackG 包装回收标"
        : "英代 GPSR / UKCA 合规信息贴纸",
    category: "compliance",
    specNote:
      needsDe
        ? "含欧代/英代名称、通讯地址、邮箱、批次号及 PAP20/LDPE04 材质回收码（60×40mm）"
        : "含制造商、英国责任人（UK Rep）地址与邮箱及批次溯源码（50×30mm）",
    quantityPerUnit: 1,
    unitPriceRmb: 0.14,
    checked: true,
    required: true,
    complianceRuleHint: needsDe
      ? "欧盟 GPSR（2024.12 生效）与德国 VerpackG 包装法硬性贴标"
      : "英国 GPSR / UKCA 市场准入合规标签",
  });

  // 7. Outer Master Carton & Tape Allocation per unit
  bomItems.push({
    id: "bom-master-carton",
    materialName: "海运五层重型外箱 + 封箱胶带/缠绕膜分摊",
    category: "outer",
    specNote: "按每箱装 20–40 件折算单件头程大箱与耗材摊销",
    quantityPerUnit: 1,
    unitPriceRmb: 0.45,
    checked: true,
    required: false,
  });

  const totalBomCostRmb = round2(
    bomItems
      .filter((b) => b.checked)
      .reduce((sum, b) => sum + b.quantityPerUnit * b.unitPriceRmb, 0)
  );

  // Build actionable compression tips
  const compressionTips: string[] = [];
  if (ukTier?.thresholdAlert) {
    compressionTips.push(`🇬🇧 英国站：${ukTier.thresholdAlert.message}`);
  }
  if (deTier?.thresholdAlert) {
    compressionTips.push(`🇩🇪 德国站：${deTier.thresholdAlert.message}`);
  }
  if (
    ukTier?.isVolumetricDominant &&
    ukTier.volumetricWeightG > ukTier.actualWeightG * 1.25
  ) {
    compressionTips.push(
      `当前为明显抛货（体积重 ${ukTier.volumetricWeightG}g vs 实重 ${ukTier.actualWeightG}g），建议改为紧身定制盒或真空压缩袋，同步降低海运抛重与 FBA 计费重。`
    );
  }
  if (
    input.physicalAttr === "STANDARD_NON_FRAGILE" &&
    !usesPolybag &&
    hasDims &&
    packedH <= 4.2 &&
    bareTotalWeightG <= 700
  ) {
    compressionTips.push(
      "产品较薄且不易碎：若改用加厚磨砂自封袋替代飞机盒，可减少约 0.8–1.0cm 厚度，有机会直接降档进入大号信封或更低阶梯运费！"
    );
  }

  return {
    outerLengthCm,
    outerWidthCm,
    outerHeightCm,
    outerPackageTypeLabel,
    usesPolybag,
    polybagOpeningCm: round1(polybagOpeningCm),
    requiresSuffocationWarning,
    bareTotalWeightG,
    packagingWeightG,
    grossWeightG,
    volumetricWeightG,
    ukTier,
    deTier,
    recommendedFbaSizeTier,
    bomItems,
    totalBomCostRmb,
    compressionTips,
  };
}
