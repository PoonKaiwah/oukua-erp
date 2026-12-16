"use client";

import { useState } from "react";
import { X } from "lucide-react";
import type { TrendDataset } from "@/lib/trends";
import { TREND_LABELS } from "@/lib/evaluation";

interface Props {
  dataset: TrendDataset;
  onClear?: () => void;
}

export function TrendLineChart({ dataset, onClear }: Props) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const { points, analysis, seriesLabels, source } = dataset;

  if (!points || points.length === 0) return null;

  const width = 680;
  const height = 210;
  const padLeft = 34;
  const padRight = 14;
  const padTop = 18;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const hasUk = points.some((p) => typeof p.uk === "number");
  const hasDe = points.some((p) => typeof p.de === "number");
  const dualSeries = hasUk && hasDe;

  const xAt = (index: number) =>
    points.length <= 1
      ? padLeft + plotW / 2
      : padLeft + (index / (points.length - 1)) * plotW;

  const yAt = (val: number) => {
    const clamped = Math.min(100, Math.max(0, val));
    return padTop + plotH - (clamped / 100) * plotH;
  };

  const buildPath = (getter: (p: (typeof points)[number]) => number | null | undefined) => {
    let d = "";
    points.forEach((p, idx) => {
      const v = getter(p);
      if (typeof v !== "number") return;
      const cmd = d === "" ? "M" : "L";
      d += `${cmd} ${xAt(idx).toFixed(1)} ${yAt(v).toFixed(1)} `;
    });
    return d.trim();
  };

  const primaryPath = dualSeries
    ? buildPath((p) => p.uk)
    : buildPath((p) => p.value);
  const secondaryPath = dualSeries ? buildPath((p) => p.de) : "";

  const singleAreaPath = !dualSeries && points.length > 1
    ? `${primaryPath} L ${xAt(points.length - 1).toFixed(1)} ${(padTop + plotH).toFixed(
        1
      )} L ${xAt(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
    : "";

  // Pick 5 evenly spaced x-axis labels
  const labelIndices = Array.from(
    new Set([
      0,
      Math.floor((points.length - 1) * 0.25),
      Math.floor((points.length - 1) * 0.5),
      Math.floor((points.length - 1) * 0.75),
      points.length - 1,
    ])
  );

  const activePoint = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 sm:p-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-[#111827]">
              Google Trends 热度走势图
            </span>
            <span className="rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#6B7280]">
              {source === "local_scraper"
                ? "本地开源 Google 趋势"
                : source === "serpapi"
                ? "SerpApi 自动拉取"
                : "官方 CSV 导入"}
            </span>
            <span className="rounded-full border border-emerald-200/80 bg-emerald-50/80 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700">
              自动判定：{TREND_LABELS[analysis.detectedStatus]}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-4 text-[11px] text-[#6B7280]">
            {dualSeries ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#111827]" />
                  {seriesLabels.primary}
                </span>
                {seriesLabels.secondary && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#0071E3]" />
                    {seriesLabels.secondary}
                  </span>
                )}
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#111827]" />
                {seriesLabels.primary}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          {activePoint ? (
            <div className="rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] tabular-nums text-[#111827]">
              <span className="font-medium text-[#6B7280] mr-2">
                {activePoint.date}
              </span>
              {dualSeries ? (
                <>
                  <span className="mr-2 font-semibold">
                    UK {activePoint.uk ?? "-"}
                  </span>
                  <span className="font-semibold text-[#0071E3]">
                    DE {activePoint.de ?? "-"}
                  </span>
                </>
              ) : (
                <span className="font-semibold">指数 {activePoint.value}</span>
              )}
            </div>
          ) : (
            <div className="hidden sm:flex items-center gap-3 text-[11px] tabular-nums text-[#6B7280]">
              <span>均值 {analysis.overallAvg}</span>
              <span>
                峰值 {analysis.peakValue} ({analysis.peakDate})
              </span>
            </div>
          )}

          {onClear && (
            <button
              type="button"
              onClick={onClear}
              title="清除趋势图数据"
              className="rounded-lg p-1 text-[#9CA3AF] hover:bg-white hover:text-[#111827] transition cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* SVG Line Chart */}
      <div className="mt-3 w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-auto w-full min-w-[440px] select-none"
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* Horizontal grid lines */}
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = yAt(tick);
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="#E5E7EB"
                  strokeWidth={1}
                  strokeDasharray={tick === 0 ? undefined : "3 3"}
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#9CA3AF"
                  fontSize={10}
                  className="tabular-nums"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Subtle single-series fill */}
          {singleAreaPath && (
            <path d={singleAreaPath} fill="#111827" fillOpacity={0.04} />
          )}

          {/* Primary / UK line */}
          {primaryPath && (
            <path
              d={primaryPath}
              fill="none"
              stroke="#111827"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Secondary / DE line */}
          {secondaryPath && (
            <path
              d={secondaryPath}
              fill="none"
              stroke="#0071E3"
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Hover vertical line & dots */}
          {hoverIdx !== null && activePoint && (
            <g>
              <line
                x1={xAt(hoverIdx)}
                y1={padTop}
                x2={xAt(hoverIdx)}
                y2={padTop + plotH}
                stroke="#D1D5DB"
                strokeWidth={1}
              />
              {dualSeries ? (
                <>
                  {typeof activePoint.uk === "number" && (
                    <circle
                      cx={xAt(hoverIdx)}
                      cy={yAt(activePoint.uk)}
                      r={4}
                      fill="#111827"
                      stroke="#FFFFFF"
                      strokeWidth={1.5}
                    />
                  )}
                  {typeof activePoint.de === "number" && (
                    <circle
                      cx={xAt(hoverIdx)}
                      cy={yAt(activePoint.de)}
                      r={4}
                      fill="#0071E3"
                      stroke="#FFFFFF"
                      strokeWidth={1.5}
                    />
                  )}
                </>
              ) : (
                <circle
                  cx={xAt(hoverIdx)}
                  cy={yAt(activePoint.value)}
                  r={4}
                  fill="#111827"
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                />
              )}
            </g>
          )}

          {/* X-axis tick labels */}
          {labelIndices.map((idx) => (
            <text
              key={idx}
              x={xAt(idx)}
              y={height - 8}
              textAnchor={
                idx === 0
                  ? "start"
                  : idx === points.length - 1
                  ? "end"
                  : "middle"
              }
              fill="#9CA3AF"
              fontSize={10}
              className="tabular-nums"
            >
              {points[idx].date}
            </text>
          ))}

          {/* Invisible hover columns for smooth scrubbing */}
          {points.map((p, idx) => {
            const stepW = points.length > 1 ? plotW / (points.length - 1) : plotW;
            return (
              <rect
                key={`${p.date}-${idx}`}
                x={Math.max(padLeft, xAt(idx) - stepW / 2)}
                y={padTop}
                width={stepW}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(idx)}
              />
            );
          })}
        </svg>
      </div>

      {/* Analysis Explanation */}
      <div className="mt-2.5 border-t border-[#E5E7EB] pt-2.5 text-xs leading-relaxed text-[#4B5563]">
        {analysis.explanation}
      </div>
    </div>
  );
}
