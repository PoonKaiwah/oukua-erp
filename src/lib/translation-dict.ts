/**
 * Built-in Amazon UK & DE Cross-Border E-Commerce Dictionary (0ms local hits before SQLite/AI).
 */
const EXACT_CROSS_BORDER_DICT: Record<string, string> = {
  // Amazon UK Top & Common Categories
  "home & kitchen": "家居与厨房",
  "home and kitchen": "家居与厨房",
  "kitchen & dining": "餐厨用品",
  "kitchen & home": "家居与厨房",
  "toys & games": "玩具与游戏",
  "toys and games": "玩具与游戏",
  "garden": "花园园艺",
  "garden & outdoors": "花园与户外",
  "patio, lawn & garden": "庭院草坪与园艺",
  "diy & tools": "家装与工具",
  "tools & home improvement": "家装与工具",
  "sports & outdoors": "运动与户外",
  "pet supplies": "宠物用品",
  "beauty": "美妆个护",
  "health & personal care": "健康与个人护理",
  "automotive": "汽车配件",
  "electronics & photo": "消费电子与摄影",
  "electronics": "消费电子",
  "computers & accessories": "电脑与数码配件",
  "baby products": "母婴用品",
  "lighting": "灯具照明",
  "stationery & office supplies": "文具与办公用品",
  "office products": "办公用品",
  "fashion": "服饰鞋包",
  "luggage": "箱包出行",
  "grocery": "食品杂货",
  "arts & crafts": "手工与艺品",
  "musical instruments": "乐器",
  "business, industry & science": "工业与科研",
  // Common UK Subcategories
  "storage & organisation": "收纳与整理",
  "dish drying mats": "硅胶沥水垫",
  "kitchen linen": "厨房纺织布艺",
  "pest control": "害虫防治",
  "ultrasonic repellers": "超声波驱虫/驱鼠器",
  "christmas decor": "圣诞节日装饰",
  "seasonal decor": "季节节日装饰",
  "draught excluders": "门窗防风密封条",
  "water bottles": "运动保温水壶",
  "insulated bottles": "真空保温杯壶",
  "under-cabinet lights": "橱柜感应灯",
  "led strip lights": "LED 灯带",
  "outdoor lighting": "户外太阳能灯具",
  "camping & hiking": "露营与徒步",
  "barbecue & outdoor dining": "烧烤与户外野餐",
  "coffee, tea & espresso": "咖啡与茶具",
  "cleaning supplies": "家居清洁用品",
  "bathroom accessories": "浴室收纳配件",
  "bedding & linen": "床品家纺",
  "home fragrance": "家居香薰",
  "candle holders": "烛台与融蜡灯",
  // Amazon DE Categories
  "küche, haushalt & wohnen": "厨房、家居与生活",
  "garten": "花园园艺",
  "baumarkt": "家装与五金工具",
  "spielzeug": "玩具与游戏",
  "sport & freizeit": "运动与休闲",
  "haustier": "宠物用品",
  "auto & motorrad": "汽摩配件",
  "elektronik & foto": "电子与摄影",
  "beleuchtung": "灯具照明",
  "drogerie & körperpflege": "健康与个护",
  "bürobedarf & schreibwaren": "办公文具",
  "baby": "母婴用品",
  // Listing Badges
  "best seller": "畅销榜",
  "bestseller": "畅销榜",
  "amazon's choice": "亚马逊精选",
  "amazons choice": "亚马逊精选",
  "new release": "新品榜",
  "prime": "Prime",
  "a+": "A+",
  "video": "含视频",
  "sp广告": "SP广告",
  "sp": "SP广告",
  "climate pledge friendly": "气候友好",
  // Packaging Size Tiers
  "small envelope": "小号信封",
  "standard envelope": "标准信封",
  "large envelope": "大号信封",
  "extra-large envelope": "超大号信封",
  "small parcel": "小包裹",
  "standard parcel": "标准包裹",
  "small oversize": "小件超标",
  "standard oversize": "标准大件",
  "large oversize": "超大件",
  "special oversize": "特殊大件",
  "low-price fba": "轻小件 FBA",
  "standard-size": "标准件",
  "small standard": "小号标准件",
  "large standard": "大号标准件",
  "kleines paket": "小包裹",
  "standardpaket": "标准包裹",
  "großbrief": "大号信封",
};

/**
 * Returns true if text contains meaningful Latin/English/German characters and is not already Chinese.
 */
export function needsChineseTranslation(raw: string): boolean {
  const s = String(raw || "").trim();
  if (!s || s.length < 2) return false;
  // Pure ASIN / SKU / numbers / symbols do not need translation
  if (/^[A-Z0-9._\-\/\s£€$¥%×*+.,:;()]+$/i.test(s) && !/[a-z]{3,}/i.test(s)) {
    return false;
  }
  const cjkCount = (s.match(/[\u4e00-\u9fff]/g) || []).length;
  const latinCount = (s.match(/[a-zA-ZäöüßÄÖÜ]/g) || []).length;
  if (latinCount < 2) return false;
  // Already predominantly Chinese
  if (cjkCount >= 3 && cjkCount >= latinCount * 0.4) return false;
  return true;
}

/**
 * Instant 0ms lookup against the built-in Amazon UK/DE cross-border dictionary.
 * Also translates breadcrumb category paths like "Home & Kitchen > Kitchen Linen".
 */
export function lookupCrossBorderDictionary(raw: string): string | null {
  const s = String(raw || "").trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (EXACT_CROSS_BORDER_DICT[lower]) {
    return EXACT_CROSS_BORDER_DICT[lower];
  }

  // Breadcrumb path check ("A > B > C")
  if (/[>›»]/.test(s)) {
    const parts = s.split(/\s*[>›»]\s*/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const mapped = parts.map((p) => EXACT_CROSS_BORDER_DICT[p.toLowerCase()]);
      if (mapped.every(Boolean)) {
        return mapped.join(" > ");
      }
    }
  }

  return null;
}
