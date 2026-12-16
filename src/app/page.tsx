import { prisma } from "@/lib/prisma";
import { getUkDeExchangeRates } from "@/lib/exchange-rates";
import { getGoogleTrends72hFeed } from "@/lib/google-trends-72h-server";
import { getPolicyBulletinsFeed } from "@/lib/policy-bulletins-server";
import { getBlueOceanSignalsFeed } from "@/lib/blue-ocean-signals-server";
import { readSignalMarksMap } from "@/lib/signal-marks-server";
import { HomeDashboardClient } from "@/components/HomeDashboardClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function HomePage() {
  const nowIso = new Date().toISOString();

  const [
    initialFeed,
    initialBulletins,
    initialBlueOcean,
    initialRates,
    initialSignalMarks,
    researchCount,
    productCount,
  ] = await Promise.all([
    getGoogleTrends72hFeed(),
    getPolicyBulletinsFeed(),
    getBlueOceanSignalsFeed(),
    getUkDeExchangeRates(),
    readSignalMarksMap(),
    prisma.productResearch.count(),
    prisma.product.count(),
  ]);

  return (
    <HomeDashboardClient
      initialFeed={initialFeed}
      initialBulletins={initialBulletins}
      initialBlueOcean={initialBlueOcean}
      initialRates={initialRates}
      initialSignalMarks={initialSignalMarks}
      initialNowIso={nowIso}
      counts={{ researchCount, productCount }}
    />
  );
}
