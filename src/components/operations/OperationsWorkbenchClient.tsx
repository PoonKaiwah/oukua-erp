"use client";

import { useCallback, useState } from "react";
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  MessageSquareWarning,
  Ship,
  X,
} from "lucide-react";
import { ReadinessTab } from "./ReadinessTab";
import { VocTab } from "./VocTab";
import { SeaFreightTab } from "./SeaFreightTab";
import { PnlDiagnosticsTab } from "./PnlDiagnosticsTab";

type OpsTabKey = "readiness" | "voc" | "sea-freight" | "pnl";

const TABS: Array<{
  key: OpsTabKey;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    key: "readiness",
    label: "开店与合规筹备",
    desc: "店铺 / VAT / VerpackG / 欧英代",
    icon: ClipboardCheck,
  },
  {
    key: "voc",
    label: "VOC 差评与自包装改款",
    desc: "1–3星归类 / 改款同步 / 五点草稿",
    icon: MessageSquareWarning,
  },
  {
    key: "sea-freight",
    label: "海运排期与 FBA 补货",
    desc: "下单死线红黄绿灯 / 头程分摊",
    icon: Ship,
  },
  {
    key: "pnl",
    label: "经营复盘与 ACOS 风控",
    desc: "日报导入 / ACOS 红线 / 人工闸门",
    icon: BarChart3,
  },
];

export function OperationsWorkbenchClient() {
  const [activeTab, setActiveTab] = useState<OpsTabKey>("readiness");
  const [toast, setToast] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const showToast = useCallback((type: "success" | "error", text: string) => {
    setToast({ type, text });
    if (type === "success") {
      setTimeout(() => {
        setToast((prev) => (prev?.text === text ? null : prev));
      }, 4500);
    }
  }, []);

  return (
    <div className="mx-auto max-w-[1400px] px-6 py-8 lg:px-10 space-y-6">
      {/* Page Header */}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-[#111827]">
          运营工作台
        </h1>
        <p className="mt-1.5 text-sm text-[#6B7280]">
          覆盖开店筹备合规进度、竞品 VOC 差评自包装改款、英德海运倒推排期分摊，以及人工确认闸门下的经营复盘与 ACOS 红线风控
        </p>
      </div>

      {/* Apple-Minimalist 4-Tab Switcher */}
      <div className="grid grid-cols-1 gap-2 rounded-2xl border border-gray-200 bg-[#F3F4F6] p-1.5 sm:grid-cols-2 lg:grid-cols-4">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-start gap-3 rounded-xl px-4 py-3 text-left transition cursor-pointer ${
                active
                  ? "border border-gray-200/80 bg-white text-[#111827] shadow-xs"
                  : "border border-transparent text-[#4B5563] hover:text-[#111827]"
              }`}
            >
              <div
                className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                  active
                    ? "bg-[#111827] text-white"
                    : "bg-white/70 text-[#6B7280]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold">
                  {tab.label}
                </div>
                <div className="mt-0.5 truncate text-[11px] text-[#6B7280]">
                  {tab.desc}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Global Toast Notice */}
      {toast && (
        <div
          className={`flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-medium ${
            toast.type === "success"
              ? "border-emerald-200 bg-emerald-50/90 text-emerald-800"
              : "border-red-200 bg-red-50/90 text-red-700"
          }`}
        >
          <span className="flex items-center gap-2">
            {toast.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            )}
            {toast.text}
          </span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Active Tab Content */}
      {activeTab === "readiness" && <ReadinessTab onToast={showToast} />}
      {activeTab === "voc" && <VocTab onToast={showToast} />}
      {activeTab === "sea-freight" && <SeaFreightTab onToast={showToast} />}
      {activeTab === "pnl" && <PnlDiagnosticsTab onToast={showToast} />}
    </div>
  );
}
