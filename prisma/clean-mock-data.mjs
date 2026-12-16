import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("正在执行一次性 SQLite 演示/假数据清理（完整保留 API Key 与翻译缓存）...");

  const delDemoResearch = await prisma.productResearch.deleteMany({
    where: {
      OR: [
        { isDemo: true },
        { name: { contains: "750ml 不锈钢真空运动水壶" } },
        { name: { contains: "USB-C 磁吸人体感应橱柜灯" } },
        { name: { contains: "复活节" } },
      ],
    },
  });

  const delDemoProducts = await prisma.product.deleteMany({
    where: {
      OR: [
        { localSku: "SKU-UKDE-001" },
        { nameCn: { contains: "750ml 不锈钢真空运动水壶" } },
        { nameCn: { contains: "复活节" } },
      ],
    },
  });

  const delInspiration = await prisma.inspirationIdea.deleteMany({});
  const delSearchApiCache = await prisma.searchApiCache.deleteMany({});

  // Remove obsolete SearchApi & AI_IMAGE_MODEL settings while preserving AI_API_KEY, AI_PROVIDER, HTTPS_PROXY
  const delObsoleteSettings = await prisma.appSetting.deleteMany({
    where: {
      key: {
        in: [
          "searchApiKey",
          "SEARCHAPI_KEY",
          "searchApiEnabled",
          "AI_IMAGE_MODEL",
          "SERPAPI_KEY",
          "RADAR_FREE_LIVE_CACHE_V1",
          "EXCHANGE_RATES_CACHE_V2",
        ],
      },
    },
  });

  // Lock default low-cost model to gemini-4-hydrogen & enable Cost-Safe Lock by default
  await prisma.appSetting.upsert({
    where: { key: "AI_MODEL" },
    update: { value: "gemini-4-hydrogen" },
    create: { key: "AI_MODEL", value: "gemini-4-hydrogen" },
  });
  await prisma.appSetting.upsert({
    where: { key: "AI_COST_SAFE_LOCK" },
    update: { value: "true" },
    create: { key: "AI_COST_SAFE_LOCK", value: "true" },
  });

  const remainingSettings = await prisma.appSetting.findMany({
    select: { key: true },
  });

  console.log("清理结果:", {
    deletedDemoResearch: delDemoResearch.count,
    deletedDemoProducts: delDemoProducts.count,
    deletedOldInspirationIdeas: delInspiration.count,
    deletedSearchApiCache: delSearchApiCache.count,
    deletedObsoleteSettings: delObsoleteSettings.count,
    preservedSettingsKeys: remainingSettings.map((s) => s.key),
  });
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (err) => {
    console.error("清理失败:", err);
    await prisma.$disconnect();
    process.exit(1);
  });
