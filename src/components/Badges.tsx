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
import type { QuantVerdict } from "@/lib/quant-decision-engine";

export const QUANT_VERDICT_BADGE_META: Record<
  QuantVerdict,
  { label: string; shortLabel: string; className: string; dotClass: string }
> = {
  GO: {
    label: "建议立项",
    shortLabel: "建议立项",
    className: "bg-emerald-50/90 text-emerald-700 border-emerald-200/80",
    dotClass: "bg-emerald-500",
  },
  CONDITIONAL: {
    label: "条件立项",
    shortLabel: "条件立项",
    className: "bg-amber-50/90 text-amber-800 border-amber-200/80",
    dotClass: "bg-amber-500",
  },
  REJECT: {
    label: "门禁拦截",
    shortLabel: "门禁拦截",
    className: "bg-red-50/90 text-red-700 border-red-200/80",
    dotClass: "bg-red-500",
  },
  PENDING: {
    label: "待补样本",
    shortLabel: "待补样本",
    className: "bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]/90",
    dotClass: "bg-[#94A3B8]",
  },
};

export function QuantVerdictBadge({
  verdict,
  size = "sm",
}: {
  verdict: QuantVerdict;
  size?: "sm" | "lg";
}) {
  const meta = QUANT_VERDICT_BADGE_META[verdict] ?? QUANT_VERDICT_BADGE_META.PENDING;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium tabular-nums ${
        meta.className
      } ${size === "lg" ? "px-3 py-1 text-xs" : "px-2.5 py-0.5 text-[11px]"}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
      <span>{meta.label}</span>
    </span>
  );
}

/**
 * Legacy-compatible adapter: renders unified Quantitative Verdict badge instead of S/A/C or 100-point score.
 */
export function GradeBadge({
  grade,
  size = "sm",
}: {
  grade: EvaluationGrade;
  score?: number;
  size?: "sm" | "lg";
}) {
  const verdict: QuantVerdict =
    grade === "S"
      ? "GO"
      : grade === "A"
      ? "CONDITIONAL"
      : grade === "PENDING_COMPETITORS"
      ? "PENDING"
      : "REJECT";
  return <QuantVerdictBadge verdict={verdict} size={size} />;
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
