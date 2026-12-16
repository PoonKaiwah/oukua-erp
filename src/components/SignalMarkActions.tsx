"use client";

import Link from "next/link";
import { Target, CheckCircle2, EyeOff } from "lucide-react";
import type {
  SignalMarkRecord,
  SignalMarkStatus,
} from "@/lib/signal-marks";

interface Props {
  signalId: string;
  signalTitle: string;
  signalKind: "BLUE_OCEAN" | "TREND_72H" | "POLICY_RECALL";
  mark?: SignalMarkRecord;
  onToggle: (params: {
    signalId: string;
    status: SignalMarkStatus | "NONE";
    signalTitle: string;
    signalKind: "BLUE_OCEAN" | "TREND_72H" | "POLICY_RECALL";
  }) => void;
  compact?: boolean;
}

export function SignalMarkActions({
  signalId,
  signalTitle,
  signalKind,
  mark,
  onToggle,
  compact = false,
}: Props) {
  const currentStatus = mark?.status;

  const trigger = (target: SignalMarkStatus) => {
    onToggle({
      signalId,
      status: currentStatus === target ? "NONE" : target,
      signalTitle,
      signalKind,
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-1">
      <button
        type="button"
        onClick={() => trigger("DIRECTION")}
        title="标记为已确认选品方向"
        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition cursor-pointer ${
          currentStatus === "DIRECTION"
            ? "border-[#0071E3] bg-[#F0F7FF] text-[#0071E3]"
            : "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
        }`}
      >
        <Target className="h-3 w-3" />
        <span>{compact ? "方向" : "已定方向"}</span>
      </button>

      <button
        type="button"
        onClick={() => trigger("PICKED")}
        title="标记为已选到具体品"
        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition cursor-pointer ${
          currentStatus === "PICKED"
            ? "border-emerald-300 bg-emerald-50 text-emerald-800"
            : "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
        }`}
      >
        <CheckCircle2 className="h-3 w-3" />
        <span>{compact ? "已选品" : "已选到品"}</span>
      </button>

      <button
        type="button"
        onClick={() => trigger("SKIPPED")}
        title="暂不考虑 / 跳过此线索"
        className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-1 text-[10.5px] font-medium transition cursor-pointer ${
          currentStatus === "SKIPPED"
            ? "border-[#9CA3AF] bg-[#E5E7EB] text-[#374151]"
            : "border-[#E5E7EB] bg-white text-[#9CA3AF] hover:bg-[#F3F4F6] hover:text-[#4B5563]"
        }`}
      >
        <EyeOff className="h-3 w-3" />
        {!compact && <span>跳过</span>}
      </button>

      {mark?.linkedResearchId && (
        <Link
          href={`/research/${mark.linkedResearchId}`}
          className="inline-flex items-center rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800 hover:underline"
          title={mark.linkedProductName || "查看关联选品课题"}
        >
          查看课题 ↗
        </Link>
      )}
    </div>
  );
}
