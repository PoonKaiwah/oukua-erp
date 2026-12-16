import { prisma } from "./prisma";
import type { SignalMarkRecord, SignalMarksMap, SignalMarkStatus } from "./signal-marks";

export const HOME_SIGNAL_MARKS_KEY = "HOME_SIGNAL_MARKS_V1";

export async function readSignalMarksMap(): Promise<SignalMarksMap> {
  try {
    const row = await prisma.appSetting.findUnique({
      where: { key: HOME_SIGNAL_MARKS_KEY },
    });
    if (!row?.value) return {};
    const parsed = JSON.parse(row.value) as SignalMarksMap;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export async function upsertSignalMark(input: {
  signalId: string;
  status: SignalMarkStatus | "NONE";
  signalTitle?: string;
  signalKind?: "BLUE_OCEAN" | "TREND_72H" | "POLICY_RECALL";
  linkedResearchId?: string;
  linkedProductName?: string;
}): Promise<SignalMarksMap> {
  const current = await readSignalMarksMap();
  const key = String(input.signalId || "").trim();
  if (!key) return current;

  if (input.status === "NONE") {
    delete current[key];
  } else {
    const prev = current[key];
    const nextRecord: SignalMarkRecord = {
      signalId: key,
      status: input.status,
      signalTitle: input.signalTitle || prev?.signalTitle,
      signalKind: input.signalKind || prev?.signalKind,
      linkedResearchId: input.linkedResearchId || prev?.linkedResearchId,
      linkedProductName: input.linkedProductName || prev?.linkedProductName,
      updatedAt: new Date().toISOString(),
    };
    current[key] = nextRecord;
  }

  // Keep up to 300 most recent marks
  const entries = Object.entries(current)
    .sort((a, b) =>
      String(b[1].updatedAt || "").localeCompare(String(a[1].updatedAt || ""))
    )
    .slice(0, 300);
  const pruned = Object.fromEntries(entries);

  await prisma.appSetting.upsert({
    where: { key: HOME_SIGNAL_MARKS_KEY },
    update: { value: JSON.stringify(pruned) },
    create: {
      key: HOME_SIGNAL_MARKS_KEY,
      value: JSON.stringify(pruned),
    },
  });

  return pruned;
}
