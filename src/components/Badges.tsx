"use client";

import { useState } from "react";
import { ImageOff } from "lucide-react";
import {
  STATUS_LABELS,
  TARGET_SITE_LABELS,
  type EvaluationGrade,
  type ResearchStatus,
  type TargetSite,
} from "@/lib/evaluation";

export function GradeBadge({
  grade,
  score,
  size = "sm",
}: {
  grade: EvaluationGrade;
  score?: number;
  size?: "sm" | "lg";
}) {
  const styles: Record<EvaluationGrade, string> = {
    S: "bg-emerald-50/80 text-emerald-700 border-emerald-200/80",
    A: "bg-[#F0F7FF] text-[#0071E3] border-[#BFDBFE]/80",
    C: "bg-amber-50/80 text-amber-800 border-amber-200/80",
    VETO: "bg-red-50/80 text-red-700 border-red-200/80",
    PENDING_COMPETITORS:
      "bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]/90",
  };

  const labels: Record<EvaluationGrade, string> = {
    S: "S级",
    A: "A级",
    C: "C级",
    VETO: "淘汰 - Veto",
    PENDING_COMPETITORS: "待补充竞品",
  };

  const showScore =
    typeof score === "number" && grade !== "PENDING_COMPETITORS";

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-medium tabular-nums ${
        styles[grade]
      } ${size === "lg" ? "px-3 py-1 text-xs" : "px-2.5 py-0.5 text-xs"}`}
    >
      <span>{labels[grade]}</span>
      {showScore && <span className="opacity-75">· {score}分</span>}
    </span>
  );
}

export function StatusBadge({ status }: { status: ResearchStatus }) {
  const styles: Record<ResearchStatus, string> = {
    RESEARCHING: "bg-white text-[#374151] border-[#E5E7EB]",
    SAMPLED: "bg-[#F9FAFB] text-[#111827] border-[#D1D5DB]",
    APPROVED: "bg-emerald-50/70 text-emerald-700 border-emerald-200/80",
    REJECTED: "bg-[#F3F4F6] text-[#6B7280] border-[#E5E7EB]",
  };

  const dots: Record<ResearchStatus, string> = {
    RESEARCHING: "bg-[#0071E3]",
    SAMPLED: "bg-amber-500",
    APPROVED: "bg-emerald-500",
    REJECTED: "bg-[#9CA3AF]",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dots[status]}`} />
      {STATUS_LABELS[status]}
    </span>
  );
}

export function SiteBadge({ site }: { site: TargetSite }) {
  const short: Record<TargetSite, string> = {
    UK: "英国站 UK",
    DE: "德国站 DE",
    UK_DE: "英德双站",
  };

  return (
    <span
      title={TARGET_SITE_LABELS[site]}
      className="inline-flex items-center rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 text-xs font-medium text-[#374151]"
    >
      {short[site]}
    </span>
  );
}

export function ProductThumbnail({
  src,
  alt,
  className = "h-12 w-12",
}: {
  src?: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`${className} flex shrink-0 items-center justify-center rounded-xl border border-[#E5E7EB] bg-[#F5F5F7] text-[#9CA3AF]`}
      >
        <ImageOff className="h-4 w-4" />
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className={`${className} shrink-0 rounded-xl border border-[#E5E7EB] bg-[#F5F5F7] object-cover`}
    />
  );
}
