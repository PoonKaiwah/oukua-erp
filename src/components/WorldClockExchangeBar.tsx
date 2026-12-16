"use client";

import { useEffect, useState } from "react";
import { Clock, RefreshCw, ArrowLeftRight } from "lucide-react";
import type { ExchangeRatesResult } from "@/lib/exchange-rates";

interface Props {
  initialRates: ExchangeRatesResult;
  initialNowIso: string;
}

function formatZonedDateTime(
  date: Date,
  timeZone?: string
): { dateTime: string; weekday: string; tzLabel: string } {
  try {
    const parts = new Intl.DateTimeFormat("zh-CN", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);

    const getPart = (t: string) =>
      parts.find((p) => p.type === t)?.value || "00";
    const year = getPart("year");
    const month = getPart("month");
    const day = getPart("day");
    const hourRaw = getPart("hour");
    const hour = hourRaw === "24" ? "00" : hourRaw;
    const minute = getPart("minute");

    const weekday = new Intl.DateTimeFormat("zh-CN", {
      timeZone,
      weekday: "short",
    }).format(date);

    const tzParts = new Intl.DateTimeFormat("en-GB", {
      timeZone,
      timeZoneName: "short",
    }).formatToParts(date);
    const tzLabel =
      tzParts.find((p) => p.type === "timeZoneName")?.value || "";

    return {
      dateTime: `${year}-${month}-${day} ${hour}:${minute}`,
      weekday,
      tzLabel,
    };
  } catch {
    return {
      dateTime: date.toISOString().slice(0, 16).replace("T", " "),
      weekday: "",
      tzLabel: "",
    };
  }
}

export function WorldClockExchangeBar({
  initialRates,
  initialNowIso,
}: Props) {
  const [now, setNow] = useState<Date>(() => new Date(initialNowIso));
  const [rates, setRates] = useState<ExchangeRatesResult>(initialRates);
  const [refreshingRates, setRefreshingRates] = useState(false);

  // Sync with real client wall clock immediately on mount & tick every 15s (YYYY-MM-DD HH:mm stays always accurate)
  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => {
      setNow(new Date());
    }, 15_000);
    const onFocus = () => setNow(new Date());
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const handleRefreshRates = async () => {
    if (refreshingRates) return;
    setRefreshingRates(true);
    try {
      const res = await fetch("/api/exchange-rates?refresh=1", {
        cache: "no-store",
      });
      if (res.ok) {
        const data = (await res.json()) as ExchangeRatesResult;
        setRates(data);
      }
    } catch {
      // Keep current rates silently on transient network error
    } finally {
      setRefreshingRates(false);
    }
  };

  const localFmt = formatZonedDateTime(now);
  const ukFmt = formatZonedDateTime(now, "Europe/London");
  const deFmt = formatZonedDateTime(now, "Europe/Berlin");

  return (
    <section
      aria-label="三地实时时间与英德实时汇率"
      className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-12"
    >
      {/* 1. 三地实时日期时间卡片（今天日期时间 / 英国时间 / 德国时间，占 7 列） */}
      <div className="xl:col-span-7 rounded-2xl border border-[#E5E7EB] bg-white p-4 sm:p-5 flex flex-col justify-between gap-3">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B7280]">
            <Clock className="h-3.5 w-3.5 text-[#111827]" />
            <span>三地实时日期时间（年月日 · 时分）</span>
          </div>
          <span className="rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 text-[10.5px] font-medium text-[#6B7280]">
            自动适配英德夏/冬令时
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 tabular-nums">
          {/* Today Local Time */}
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB]/80 px-3.5 py-2.5">
            <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
              <span>🇨🇳 本地今天时间</span>
              <span>{localFmt.weekday}</span>
            </div>
            <div className="mt-1 text-base font-semibold tracking-tight text-[#111827]">
              {localFmt.dateTime}
            </div>
          </div>

          {/* UK Time */}
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB]/80 px-3.5 py-2.5">
            <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
              <span>🇬🇧 英国时间 (London)</span>
              <span className="font-mono text-[10px] text-[#9CA3AF]">
                {ukFmt.tzLabel || "GMT/BST"}
              </span>
            </div>
            <div className="mt-1 text-base font-semibold tracking-tight text-[#111827]">
              {ukFmt.dateTime}
            </div>
          </div>

          {/* DE Time */}
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB]/80 px-3.5 py-2.5">
            <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
              <span>🇩🇪 德国时间 (Berlin)</span>
              <span className="font-mono text-[10px] text-[#9CA3AF]">
                {deFmt.tzLabel || "CET/CEST"}
              </span>
            </div>
            <div className="mt-1 text-base font-semibold tracking-tight text-[#111827]">
              {deFmt.dateTime}
            </div>
          </div>
        </div>
      </div>

      {/* 2. 英德两国实时汇率卡片（占 5 列） */}
      <div className="xl:col-span-5 rounded-2xl border border-[#E5E7EB] bg-white p-4 sm:p-5 flex flex-col justify-between gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B7280]">
            <ArrowLeftRight className="h-3.5 w-3.5 text-[#0071E3]" />
            <span>英德实时汇率（兑人民币 CNY）</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10.5px] text-[#9CA3AF] tabular-nums">
              {rates.source === "live"
                ? `🟢 实测 · ${rates.updatedAt}`
                : rates.source === "cache"
                ? `📦 缓存 · ${rates.updatedAt}`
                : "兜底基准"}
            </span>
            <button
              type="button"
              onClick={() => void handleRefreshRates()}
              disabled={refreshingRates}
              title={`数据来源：${rates.provider}（12h SQLite 缓存）· 点击立即刷新汇率`}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 text-[11px] font-medium text-[#374151] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3 w-3 ${refreshingRates ? "animate-spin" : ""}`}
              />
              <span>刷新</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 tabular-nums">
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB]/80 px-3.5 py-2.5">
            <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
              <span>🇬🇧 1 英镑 (GBP)</span>
              <span className="text-[10px] text-[#9CA3AF]">UK 站点</span>
            </div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-lg font-semibold tracking-tight text-[#111827]">
                ¥{rates.gbpToCny.toFixed(2)}
              </span>
              <span className="text-[11px] text-[#6B7280]">CNY</span>
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB]/80 px-3.5 py-2.5">
            <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
              <span>🇩🇪 1 欧元 (EUR)</span>
              <span className="text-[10px] text-[#9CA3AF]">DE 站点</span>
            </div>
            <div className="mt-1 flex items-baseline gap-1">
              <span className="text-lg font-semibold tracking-tight text-[#111827]">
                ¥{rates.eurToCny.toFixed(2)}
              </span>
              <span className="text-[11px] text-[#6B7280]">CNY</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
