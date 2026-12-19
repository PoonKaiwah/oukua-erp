"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ListTree,
  PanelLeftClose,
  ChevronDown,
} from "lucide-react";
import type { EvaluationResult, ResearchFormInput } from "@/lib/evaluation";

export interface TocChildNode {
  id: string;
  label: string;
}

export interface TocSectionNode {
  id: string;
  label: string;
  shortLabel: string;
  badge?: string;
  badgeTone?: "neutral" | "success" | "warn" | "danger";
  children?: TocChildNode[];
}

interface UseTocResult {
  sections: TocSectionNode[];
  activeId: string;
  scrollToNode: (id: string) => void;
}

const TOC_STORAGE_KEY = "erp_workbench_toc_collapsed";

export function useWorkbenchToc(
  form: ResearchFormInput,
  evaluation: EvaluationResult
): UseTocResult {
  const sections = useMemo<TocSectionNode[]>(() => {
    const siteBadge =
      form.targetSite === "UK_DE"
        ? "UK·DE"
        : form.targetSite === "UK"
        ? "UK"
        : "DE";

    const compCount = evaluation.onsite.sampleCount;
    const ukM = evaluation.profit.uk.marginPct;
    const deM = evaluation.profit.de.marginPct;

    let marginBadge = "";
    let marginTone: TocSectionNode["badgeTone"] = "neutral";
    if (form.targetSite === "UK") {
      marginBadge = `${ukM.toFixed(0)}%`;
      marginTone = ukM < 15 ? "danger" : ukM >= 25 ? "success" : "warn";
    } else if (form.targetSite === "DE") {
      marginBadge = `${deM.toFixed(0)}%`;
      marginTone = deM < 15 ? "danger" : deM >= 25 ? "success" : "warn";
    } else {
      marginBadge = `${ukM.toFixed(0)}%/${deM.toFixed(0)}%`;
      marginTone =
        evaluation.profit.effectiveMarginPct < 15
          ? "danger"
          : evaluation.profit.effectiveMarginPct >= 25
          ? "success"
          : "warn";
    }

    const complianceCount =
      (form.patentChecked ? 1 : 0) +
      (form.ukcaChecked ? 1 : 0) +
      (form.ceEprChecked ? 1 : 0);

    const hasTrendCurve = Boolean(
      form.trendData?.points && form.trendData.points.length > 0
    );
    let offsiteBadge = "待拉趋势";
    let offsiteTone: TocSectionNode["badgeTone"] = "warn";
    if (hasTrendCurve) {
      if (form.trendStatus === "RISING") {
        offsiteBadge = "持续上升";
        offsiteTone = "success";
      } else if (form.trendStatus === "STEADY") {
        offsiteBadge = "平稳刚需";
        offsiteTone = "success";
      } else if (form.trendStatus === "SEASONAL") {
        offsiteBadge = "季节波动";
        offsiteTone = "neutral";
      } else {
        offsiteBadge = "趋势下滑";
        offsiteTone = "danger";
      }
    }

    return [
      {
        id: "section-basic",
        label: "基础档案",
        shortLabel: "基础档案",
        badge: siteBadge,
        badgeTone: "neutral",
      },
      {
        id: "section-block-a",
        label: "区块 A · 站外需求与趋势",
        shortLabel: "区块 A · 站外",
        badge: offsiteBadge,
        badgeTone: offsiteTone,
        children: [
          { id: "section-a-keywords", label: "核心词与直达工具" },
          { id: "section-a-trends", label: "谷歌趋势曲线研判" },
          { id: "section-a-signals", label: "站外信号与零售中位数" },
        ],
      },
      {
        id: "section-block-b",
        label: "区块 B · 站内竞品与垄断",
        shortLabel: "区块 B · 站内",
        badge: `${compCount}条`,
        badgeTone:
          compCount === 0
            ? "warn"
            : evaluation.onsite.monopolyWarning
            ? "warn"
            : "neutral",
        children: [
          { id: "section-b-metrics", label: "站点核心指标与垄断度" },
          { id: "section-b-table", label: "竞品明细样本列表" },
          { id: "section-b-insights", label: "差评 VOC 与自包装改款" },
        ],
      },
      {
        id: "section-block-c",
        label: "区块 C · 确定性算账与海运排期",
        shortLabel: "区块 C · 算账",
        badge: marginBadge,
        badgeTone: marginTone,
        children: [
          { id: "section-c-supply", label: "1688 采购与 FBA 临界预警" },
          { id: "section-c-seafreight", label: "季节性海运倒推死线" },
          { id: "section-c-pricing", label: "三档压力测算与 ACOS 红线" },
        ],
      },
      {
        id: "section-block-d",
        label: "区块 D · 合规准入与立项决策",
        shortLabel: "区块 D · 合规",
        badge: `${complianceCount}/3`,
        badgeTone: complianceCount === 3 ? "success" : "danger",
      },
    ];
  }, [
    form.targetSite,
    form.trendStatus,
    form.trendData,
    form.patentChecked,
    form.ukcaChecked,
    form.ceEprChecked,
    evaluation.onsite.sampleCount,
    evaluation.onsite.monopolyWarning,
    evaluation.profit.uk.marginPct,
    evaluation.profit.de.marginPct,
    evaluation.profit.effectiveMarginPct,
  ]);

  const allNodeIds = useMemo(() => {
    const ids: string[] = [];
    for (const sec of sections) {
      ids.push(sec.id);
      if (sec.children) {
        for (const child of sec.children) {
          ids.push(child.id);
        }
      }
    }
    return ids;
  }, [sections]);

  const [activeId, setActiveId] = useState<string>("section-basic");
  const clickLockUntilRef = useRef<number>(0);

  // Deterministic scrollspy using viewport offset so nested subsections highlight accurately without flicker
  useEffect(() => {
    let rafId: number | null = null;

    const computeActive = () => {
      rafId = null;
      if (Date.now() < clickLockUntilRef.current) return;

      const docEl = document.documentElement;
      const nearBottom =
        window.innerHeight + window.scrollY >= docEl.scrollHeight - 28;
      if (nearBottom) {
        const lastId = allNodeIds[allNodeIds.length - 1];
        if (lastId) setActiveId(lastId);
        return;
      }

      const thresholdY = window.innerWidth >= 1280 ? 168 : 210;
      let current = allNodeIds[0] || "section-basic";

      for (const id of allNodeIds) {
        const el = document.getElementById(id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= thresholdY) {
          current = id;
        } else {
          break;
        }
      }
      setActiveId(current);
    };

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(computeActive);
    };

    computeActive();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [allNodeIds]);

  const scrollToNode = (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    clickLockUntilRef.current = Date.now() + 650;
    setActiveId(id);
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return { sections, activeId, scrollToNode };
}

function getBadgeToneClasses(
  tone: TocSectionNode["badgeTone"],
  active: boolean
): string {
  if (tone === "danger") {
    return "bg-red-50 text-red-700 border-red-200/80";
  }
  if (tone === "success") {
    return "bg-emerald-50 text-emerald-700 border-emerald-200/80";
  }
  if (tone === "warn") {
    return "bg-amber-50 text-amber-800 border-amber-200/80";
  }
  return active
    ? "bg-[#111827] text-white border-[#111827]"
    : "bg-[#F3F4F6] text-[#6B7280] border-[#E5E7EB]";
}

/**
 * Wide-screen (>= xl) sticky left Quick TOC Tree panel with collapse/expand toggle.
 */
export function WorkbenchTocSidebar({
  sections,
  activeId,
  onSelect,
}: {
  sections: TocSectionNode[];
  activeId: string;
  onSelect: (id: string) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(TOC_STORAGE_KEY) === "1") {
        setCollapsed(true);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(TOC_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  if (collapsed) {
    return (
      <aside className="hidden xl:block sticky top-[124px] self-start shrink-0">
        <button
          type="button"
          onClick={toggleCollapsed}
          title="展开工作台目录大纲"
          aria-label="展开工作台目录大纲"
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E5E7EB] bg-white text-[#374151] hover:border-[#111827] hover:bg-[#111827] hover:text-white transition cursor-pointer"
        >
          <ListTree className="h-4 w-4" />
        </button>
      </aside>
    );
  }

  return (
    <aside
      aria-label="调研工作台目录大纲"
      className="hidden xl:block sticky top-[124px] self-start w-[196px] shrink-0"
    >
      <div className="max-h-[calc(100vh-148px)] overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-3.5">
        <div className="mb-3 flex items-center justify-between border-b border-[#E5E7EB] pb-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111827]">
            <ListTree className="h-3.5 w-3.5 text-[#6B7280]" />
            <span>目录大纲</span>
          </div>
          <button
            type="button"
            onClick={toggleCollapsed}
            title="收起目录大纲"
            aria-label="收起目录大纲"
            className="rounded-md p-1 text-[#9CA3AF] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer"
          >
            <PanelLeftClose className="h-3.5 w-3.5" />
          </button>
        </div>

        <nav className="space-y-1.5">
          {sections.map((sec) => {
            const isExactActive = activeId === sec.id;
            const hasActiveChild = Boolean(
              sec.children?.some((c) => c.id === activeId)
            );
            const isSectionHighlighted = isExactActive || hasActiveChild;

            return (
              <div key={sec.id}>
                <button
                  type="button"
                  onClick={() => onSelect(sec.id)}
                  className={`group flex w-full items-center justify-between gap-1.5 border-l-2 py-1.5 pl-2.5 pr-1.5 text-left text-xs transition rounded-r-lg cursor-pointer ${
                    isExactActive
                      ? "border-[#111827] bg-[#F3F4F6] font-semibold text-[#111827]"
                      : isSectionHighlighted
                      ? "border-[#111827] font-semibold text-[#111827] hover:bg-[#F9FAFB]"
                      : "border-transparent font-medium text-[#4B5563] hover:bg-[#F9FAFB] hover:text-[#111827]"
                  }`}
                >
                  <span className="truncate">{sec.shortLabel}</span>
                  {sec.badge && (
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] leading-none font-medium tabular-nums ${getBadgeToneClasses(
                        sec.badgeTone,
                        isExactActive
                      )}`}
                    >
                      {sec.badge}
                    </span>
                  )}
                </button>

                {sec.children && sec.children.length > 0 && (
                  <div className="mt-0.5 ml-2.5 border-l border-[#E5E7EB] pl-2 space-y-0.5">
                    {sec.children.map((child) => {
                      const childActive = activeId === child.id;
                      return (
                        <button
                          key={child.id}
                          type="button"
                          onClick={() => onSelect(child.id)}
                          className={`relative flex w-full items-center py-1 pl-2 pr-1 text-left text-[11.5px] transition rounded-md cursor-pointer ${
                            childActive
                              ? "bg-[#F3F4F6]/90 font-semibold text-[#111827]"
                              : "text-[#6B7280] hover:bg-[#F9FAFB] hover:text-[#111827]"
                          }`}
                        >
                          {childActive && (
                            <span className="absolute -left-[9px] top-1 bottom-1 w-[2px] rounded-full bg-[#111827]" />
                          )}
                          <span className="truncate">{child.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}

/**
 * Narrow-screen (< xl) compact horizontal sticky anchor bar right below Layer-2 sticky action bar,
 * with hover dropdown menus for Level-2 sub-modules.
 */
export function WorkbenchTocBar({
  sections,
  activeId,
  onSelect,
}: {
  sections: TocSectionNode[];
  activeId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="sticky top-[116px] z-20 xl:hidden border-b border-[#E5E7EB] bg-white/95 backdrop-blur-md">
      <div className="flex flex-wrap items-center gap-1.5 px-6 py-2">
        <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#9CA3AF]">
          <ListTree className="h-3.5 w-3.5" />
          目录
        </span>
        {sections.map((sec) => {
          const isExactActive = activeId === sec.id;
          const hasActiveChild = Boolean(
            sec.children?.some((c) => c.id === activeId)
          );
          const highlighted = isExactActive || hasActiveChild;

          return (
            <div key={sec.id} className="group relative">
              <button
                type="button"
                onClick={() => onSelect(sec.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition cursor-pointer ${
                  highlighted
                    ? "border-[#111827] bg-[#111827] font-semibold text-white"
                    : "border-[#E5E7EB] bg-[#F9FAFB] font-medium text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
                }`}
              >
                <span>{sec.shortLabel}</span>
                {sec.badge && (
                  <span
                    className={`rounded px-1 py-0.5 text-[10px] leading-none tabular-nums ${
                      highlighted
                        ? "bg-white/20 text-white"
                        : "bg-white text-[#6B7280] border border-[#E5E7EB]"
                    }`}
                  >
                    {sec.badge}
                  </span>
                )}
                {sec.children && sec.children.length > 0 && (
                  <ChevronDown className="h-3 w-3 opacity-65" />
                )}
              </button>

              {/* Hover Level-2 Sub-menu Dropdown */}
              {sec.children && sec.children.length > 0 && (
                <div className="pointer-events-none invisible absolute left-0 top-full z-40 pt-1.5 opacity-0 transition-all duration-150 group-hover:pointer-events-auto group-hover:visible group-hover:opacity-100">
                  <div className="min-w-[176px] rounded-xl border border-[#E5E7EB] bg-white p-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.08)]">
                    {sec.children.map((child) => {
                      const childActive = activeId === child.id;
                      return (
                        <button
                          key={child.id}
                          type="button"
                          onClick={() => onSelect(child.id)}
                          className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition cursor-pointer ${
                            childActive
                              ? "bg-[#F3F4F6] font-semibold text-[#111827]"
                              : "text-[#4B5563] hover:bg-[#F9FAFB] hover:text-[#111827]"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              childActive ? "bg-[#111827]" : "bg-[#D1D5DB]"
                            }`}
                          />
                          <span className="whitespace-nowrap">
                            {child.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
