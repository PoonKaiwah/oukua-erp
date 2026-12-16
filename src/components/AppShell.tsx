"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  Compass,
  Package,
  Activity,
  ShoppingCart,
  SlidersHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Languages,
  Lock,
  Unlock,
} from "lucide-react";
import { ApiSettingsModal, type SettingsStatus } from "./ApiSettingsModal";
import {
  TranslationProvider,
  useTranslationContext,
} from "./TranslationProvider";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  comingSoon?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/",
    label: "首页",
    icon: Home,
  },
  {
    href: "/research",
    label: "选品与立项",
    icon: Compass,
  },
  {
    href: "/products",
    label: "商品中心",
    icon: Package,
  },
  {
    href: "/operations",
    label: "运营工作台",
    icon: Activity,
  },
  {
    href: "/procurement",
    label: "采购与库存",
    icon: ShoppingCart,
    comingSoon: true,
  },
];

const SIDEBAR_STORAGE_KEY = "erp_sidebar_collapsed";

const EMPTY_SETTINGS: SettingsStatus = {
  spApi: {
    configured: false,
    source: "none",
    maskedClientId: "",
    maskedClientSecret: "",
    maskedRefreshToken: "",
  },
  ai: {
    configured: false,
    provider: "gemini",
    providerLabel: "未配置 AI 引擎",
    model: "gemini-4-hydrogen",
    baseUrl: "",
    maskedApiKey: "",
    source: "none",
  },
  aiGuard: {
    dateKey: "",
    todayCount: 0,
    costSafeLock: true,
  },
  proxy: {
    configured: false,
    url: "",
    source: "none",
  },
  localScrapers: {
    enabled: true,
    amazonUrl: "http://localhost:8001",
    googleUrl: "http://localhost:8002",
  },
};

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <TranslationProvider>
      <AppShellInner>{children}</AppShellInner>
    </TranslationProvider>
  );
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { bilingualEnabled, toggleBilingual, translating } =
    useTranslationContext();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [togglingLock, setTogglingLock] = useState(false);
  const [settingsStatus, setSettingsStatus] =
    useState<SettingsStatus>(EMPTY_SETTINGS);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (saved === "1") {
        setSidebarCollapsed(true);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    let active = true;
    const originalFetch = window.fetch.bind(window);
    let usageRefreshTimer: number | null = null;

    const AI_USAGE_ENDPOINTS = [
      "/api/ai-forecast",
      "/api/market-analyze/ai",
      "/api/research/voc-evaluate",
      "/api/research/bundle-analyze",
      "/api/trends/associate-products",
      "/api/keyword-expand",
      "/api/keywords/brand-accessories",
      "/api/keywords/daily-trends",
    ];

    const refreshAiGuard = () => {
      originalFetch("/api/settings/ai-guard", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((g) => {
          if (active && g) {
            setSettingsStatus((prev) => ({ ...prev, aiGuard: g }));
          }
        })
        .catch(() => {});
    };

    const scheduleAiGuardRefresh = () => {
      if (usageRefreshTimer !== null) {
        window.clearTimeout(usageRefreshTimer);
      }
      usageRefreshTimer = window.setTimeout(() => {
        usageRefreshTimer = null;
        if (active) refreshAiGuard();
      }, 150);
    };

    const wrappedFetch: typeof window.fetch = async (input, init) => {
      const reqUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
          ? input.href
          : typeof Request !== "undefined" && input instanceof Request
          ? input.url
          : "";
      const isTrackedAiCall = AI_USAGE_ENDPOINTS.some((ep) =>
        reqUrl.includes(ep)
      );
      try {
        return await originalFetch(input, init);
      } finally {
        if (active && isTrackedAiCall) {
          scheduleAiGuardRefresh();
        }
      }
    };

    window.fetch = wrappedFetch;

    const loadSettings = () => {
      originalFetch("/api/settings", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (active && data) {
            setSettingsStatus({
              localScrapers: data.localScrapers ?? EMPTY_SETTINGS.localScrapers,
              spApi: data.spApi ?? EMPTY_SETTINGS.spApi,
              ai: data.ai ?? EMPTY_SETTINGS.ai,
              aiGuard: data.aiGuard ?? EMPTY_SETTINGS.aiGuard,
              proxy: data.proxy ?? EMPTY_SETTINGS.proxy,
            });
          }
        })
        .catch(() => {});
    };

    loadSettings();

    const openHandler = () => setSettingsOpen(true);
    const updatedHandler = (evt: Event) => {
      const detail = (evt as CustomEvent<SettingsStatus>).detail;
      if (detail) {
        setSettingsStatus((prev) => ({
          ...prev,
          ...detail,
          aiGuard: detail.aiGuard ?? prev.aiGuard,
        }));
      }
    };
    const usageHandler = () => {
      refreshAiGuard();
    };
    window.addEventListener("erp-open-api-settings", openHandler);
    window.addEventListener("erp-settings-updated", updatedHandler);
    window.addEventListener("erp-ai-usage-updated", usageHandler);
    return () => {
      active = false;
      if (usageRefreshTimer !== null) {
        window.clearTimeout(usageRefreshTimer);
      }
      if (window.fetch === wrappedFetch) {
        window.fetch = originalFetch;
      }
      window.removeEventListener("erp-open-api-settings", openHandler);
      window.removeEventListener("erp-settings-updated", updatedHandler);
      window.removeEventListener("erp-ai-usage-updated", usageHandler);
    };
  }, []);

  const costSafeLock = settingsStatus.aiGuard?.costSafeLock ?? true;
  const todayAiCalls = settingsStatus.aiGuard?.todayCount ?? 0;

  const handleToggleCostSafeLock = async () => {
    if (togglingLock) return;
    const nextLock = !costSafeLock;
    setTogglingLock(true);
    setSettingsStatus((prev) => ({
      ...prev,
      aiGuard: {
        ...(prev.aiGuard ?? EMPTY_SETTINGS.aiGuard!),
        costSafeLock: nextLock,
      },
    }));
    try {
      const res = await fetch("/api/settings/ai-guard", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ costSafeLock: nextLock }),
      });
      if (res.ok) {
        const g = await res.json();
        setSettingsStatus((prev) => ({ ...prev, aiGuard: g }));
      }
    } catch {
      setSettingsStatus((prev) => ({
        ...prev,
        aiGuard: {
          ...(prev.aiGuard ?? EMPTY_SETTINGS.aiGuard!),
          costSafeLock: !nextLock,
        },
      }));
    } finally {
      setTogglingLock(false);
    }
  };

  const isActive = (item: NavItem) => {
    if (item.href === "/") {
      return pathname === "/";
    }
    if (item.href === "/research") {
      return pathname.startsWith("/research");
    }
    if (item.href === "/procurement") {
      return (
        pathname.startsWith("/procurement") || pathname.startsWith("/inventory")
      );
    }
    return pathname.startsWith(item.href);
  };

  const currentSectionTitle =
    pathname === "/"
      ? "首页 · 实时情报与热搜"
      : pathname.startsWith("/products")
      ? "商品中心"
      : pathname.startsWith("/operations")
      ? "运营工作台"
      : pathname.startsWith("/procurement") || pathname.startsWith("/inventory")
      ? "采购与库存"
      : "选品与立项";

  const hasAnyApiConfigured =
    settingsStatus.spApi.configured || Boolean(settingsStatus.ai?.configured);

  return (
    <div className="flex min-h-screen bg-[#F9FAFB] text-[#111827]">
      {/* Minimalist Collapsible Left Sidebar (220px expanded / 64px collapsed) */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-[#E5E7EB] bg-white transition-[width] duration-200 ${
          sidebarCollapsed ? "w-[64px]" : "w-[220px]"
        }`}
      >
        {/* Brand Header (56px height matching global sticky topbar) */}
        <div
          className={`flex h-14 items-center border-b border-[#E5E7EB] ${
            sidebarCollapsed ? "justify-center px-2" : "px-4"
          }`}
        >
          <Link
            href="/"
            className="flex items-center gap-2.5 min-w-0"
            title="欧跨 ERP · UK & DE"
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#111827] text-xs font-bold tracking-tight text-white">
              EU
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[14px] font-semibold tracking-tight text-[#111827]">
                    欧跨 ERP
                  </span>
                  <span className="shrink-0 text-[11px] font-medium text-[#9CA3AF]">
                    UK · DE
                  </span>
                </div>
              </div>
            )}
          </Link>
        </div>

        {/* Navigation Links */}
        <div
          className={`flex-1 py-4 ${
            sidebarCollapsed
              ? "overflow-visible px-2"
              : "overflow-y-auto px-3"
          }`}
        >
          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isActive(item);
              const tooltipText = item.comingSoon
                ? `${item.label}（待开发）`
                : item.label;

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  title={sidebarCollapsed ? tooltipText : undefined}
                  className={`group relative flex items-center rounded-xl text-[13.5px] transition-colors ${
                    sidebarCollapsed
                      ? "justify-center px-0 py-2.5"
                      : "justify-between px-3 py-2.5"
                  } ${
                    active
                      ? "bg-[#F3F4F6] font-semibold text-[#111827]"
                      : item.comingSoon
                      ? "text-[#6B7280] hover:bg-[#F9FAFB] hover:text-[#111827]"
                      : "text-[#4B5563] hover:bg-[#F9FAFB] hover:text-[#111827]"
                  }`}
                >
                  <div
                    className={`flex items-center min-w-0 ${
                      sidebarCollapsed ? "justify-center" : "gap-2.5"
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active
                          ? "text-[#111827]"
                          : "text-[#9CA3AF] group-hover:text-[#4B5563]"
                      }`}
                    />
                    {!sidebarCollapsed && (
                      <span className="truncate">{item.label}</span>
                    )}
                  </div>

                  {!sidebarCollapsed && item.comingSoon && (
                    <span className="shrink-0 rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[10.5px] font-normal text-[#9CA3AF]">
                      待开发
                    </span>
                  )}

                  {/* Crisp hover tooltip when sidebar is collapsed */}
                  {sidebarCollapsed && (
                    <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 -translate-y-1/2 whitespace-nowrap rounded-lg bg-[#111827] px-2.5 py-1.5 text-xs font-medium text-white opacity-0 shadow-sm transition-opacity group-hover:opacity-100">
                      {tooltipText}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Footer */}
        <div
          className={`border-t border-[#E5E7EB] py-3.5 ${
            sidebarCollapsed ? "px-2 text-center" : "px-4"
          }`}
        >
          {sidebarCollapsed ? (
            <span
              className="inline-block text-[10px] font-medium text-[#9CA3AF] tabular-nums"
              title="SQLite 本地持久化 · UK 20% / DE 19%"
            >
              UK·DE
            </span>
          ) : (
            <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
              <span className="truncate">SQLite 本地持久化</span>
              <span className="shrink-0 tabular-nums text-[#9CA3AF]">
                UK20 · DE19
              </span>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Shell: expands dynamically as sidebar toggles */}
      <div
        className={`flex min-w-0 flex-1 flex-col transition-[padding] duration-200 ${
          sidebarCollapsed ? "pl-[64px]" : "pl-[220px]"
        }`}
      >
        {/* Layer 1: Global Fixed Sticky Topbar (56px / h-14, z-40) */}
        <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-[#E5E7EB] bg-white/95 backdrop-blur-md px-6 lg:px-8">
          <div className="flex items-center gap-2 text-xs text-[#6B7280] min-w-0">
            <button
              type="button"
              onClick={toggleSidebar}
              title={sidebarCollapsed ? "展开左侧菜单栏" : "收起左侧菜单栏"}
              className="mr-1 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-transparent text-[#6B7280] hover:border-[#E5E7EB] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
            <span className="shrink-0">Amazon UK · DE</span>
            <span className="text-[#D1D5DB]">/</span>
            <span className="truncate font-medium text-[#111827]">
              {currentSectionTitle}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Global Bilingual Auto-Translation Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={bilingualEnabled}
              onClick={toggleBilingual}
              title={
                bilingualEnabled
                  ? "全站双语翻译已开启（中文主显 + 原文对照，SQLite 永久缓存）· 点击切换仅看原文"
                  : "当前仅显示英德原文 · 点击开启全站自动中文翻译"
              }
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                bilingualEnabled
                  ? "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3] hover:bg-[#E0F2FE]"
                  : "border-[#E5E7EB] bg-[#F9FAFB] text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
              }`}
            >
              <Languages
                className={`h-3.5 w-3.5 ${
                  translating ? "animate-pulse" : ""
                }`}
              />
              <span>
                {bilingualEnabled ? "双语翻译：开启" : "双语翻译：关闭"}
              </span>
            </button>

            {/* Daily AI Call Counter + Cost-Safe Lock Badge */}
            <button
              type="button"
              role="switch"
              aria-checked={costSafeLock}
              disabled={togglingLock}
              onClick={() => void handleToggleCostSafeLock()}
              title={
                costSafeLock
                  ? `今日已触发 AI 深度分析 ${todayAiCalls} 次 · 省钱安全锁已开启（仅允许手动点击按钮触发 AI，杜绝后台偷跑）`
                  : `今日已触发 AI 深度分析 ${todayAiCalls} 次 · 省钱安全锁已关闭，建议保持开启`
              }
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition cursor-pointer tabular-nums disabled:opacity-60 ${
                costSafeLock
                  ? "border-emerald-200/90 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100/70"
                  : "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100/70"
              }`}
            >
              {costSafeLock ? (
                <Lock className="h-3 w-3 text-emerald-600" />
              ) : (
                <Unlock className="h-3 w-3 text-amber-600" />
              )}
              <span>
                今日 AI: {todayAiCalls} 次 · {costSafeLock ? "省钱安全锁" : "安全锁关闭"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] transition cursor-pointer"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  hasAnyApiConfigured ? "bg-emerald-500" : "bg-[#D1D5DB]"
                }`}
              />
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#6B7280]" />
              <span>API 设置</span>
            </button>
          </div>
        </header>

        <main className="flex-1 min-w-0">{children}</main>
      </div>

      <ApiSettingsModal
        open={settingsOpen}
        status={settingsStatus}
        onClose={() => setSettingsOpen(false)}
        onSaved={(next) => setSettingsStatus(next)}
      />
    </div>
  );
}
