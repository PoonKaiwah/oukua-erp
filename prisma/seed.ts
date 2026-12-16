import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

/**
 * Clean database seed: NEVER inserts hardcoded demo/mock research cases, fake competitors,
 * or synthetic products. Only ensures essential low-cost defaults exist while preserving
 * user API keys and real records.
 */
async function main() {
  const existingModel = await prisma.appSetting.findUnique({
    where: { key: "AI_MODEL" },
  });
  if (!existingModel) {
    await prisma.appSetting.create({
      data: { key: "AI_MODEL", value: "gemini-4-hydrogen" },
    });
  }

  const existingLock = await prisma.appSetting.findUnique({
    where: { key: "AI_COST_SAFE_LOCK" },
  });
  if (!existingLock) {
    await prisma.appSetting.create({
      data: { key: "AI_COST_SAFE_LOCK", value: "true" },
    });
  }

  console.log("欧跨 ERP 初始化完成（已禁用所有硬编码演示假数据，保持零假数据洁净状态）。");
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error("初始化失败:", e);
    await prisma.$disconnect();
    process.exit(1);
  });
