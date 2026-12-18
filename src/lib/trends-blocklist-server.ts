import { prisma } from "./prisma";
import { parseCustomBlocklistString } from "./trends-noise-filter";

export const TRENDS_CUSTOM_BLOCKLIST_KEY = "TRENDS_CUSTOM_BLOCKLIST";

export async function readTrendsCustomBlocklist(): Promise<string[]> {
  try {
    const row = await prisma.appSetting.findUnique({
      where: { key: TRENDS_CUSTOM_BLOCKLIST_KEY },
    });
    if (!row?.value) return [];
    return parseCustomBlocklistString(row.value);
  } catch {
    return [];
  }
}

export async function saveTrendsCustomBlocklist(
  terms: string[] | string
): Promise<string[]> {
  const normalized = Array.isArray(terms)
    ? parseCustomBlocklistString(terms.join(","))
    : parseCustomBlocklistString(terms);

  const serialized = normalized.join(",");
  await prisma.appSetting.upsert({
    where: { key: TRENDS_CUSTOM_BLOCKLIST_KEY },
    update: { value: serialized },
    create: {
      key: TRENDS_CUSTOM_BLOCKLIST_KEY,
      value: serialized,
    },
  });
  return normalized;
}

export async function addTrendsCustomBlockTerm(term: string): Promise<string[]> {
  const clean = String(term || "").trim();
  const current = await readTrendsCustomBlocklist();
  if (clean.length < 2) return current;
  return saveTrendsCustomBlocklist([...current, clean]);
}

export async function removeTrendsCustomBlockTerm(
  term: string
): Promise<string[]> {
  const target = String(term || "").trim().toLowerCase();
  const current = await readTrendsCustomBlocklist();
  const next = current.filter((w) => w.toLowerCase() !== target);
  return saveTrendsCustomBlocklist(next);
}
