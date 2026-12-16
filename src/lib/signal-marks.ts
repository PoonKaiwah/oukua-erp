export type SignalMarkStatus = "DIRECTION" | "PICKED" | "SKIPPED";

export interface SignalMarkRecord {
  signalId: string;
  status: SignalMarkStatus;
  signalTitle?: string;
  signalKind?: "BLUE_OCEAN" | "TREND_72H" | "POLICY_RECALL";
  linkedResearchId?: string;
  linkedProductName?: string;
  updatedAt: string;
}

export type SignalMarksMap = Record<string, SignalMarkRecord>;

export const SIGNAL_MARK_META: Record<
  SignalMarkStatus,
  { label: string; shortLabel: string; badgeClassName: string }
> = {
  DIRECTION: {
    label: "🎯 已定方向",
    shortLabel: "定方向",
    badgeClassName: "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3]",
  },
  PICKED: {
    label: "✅ 已选到品",
    shortLabel: "已选品",
    badgeClassName: "border-emerald-200 bg-emerald-50 text-emerald-800",
  },
  SKIPPED: {
    label: "✕ 暂跳过",
    shortLabel: "跳过",
    badgeClassName: "border-[#E5E7EB] bg-[#F3F4F6] text-[#6B7280]",
  },
};
