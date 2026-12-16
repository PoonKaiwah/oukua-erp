"use client";

import { useState } from "react";
import { Check, Copy, Search } from "lucide-react";

export interface HotKeywordsMatrixData {
  ukKeywords?: string[];
  deKeywords?: string[];
  longtailKeywords?: string[];
  sourcingKeywordsCn?: string[];
  opportunityType?: string;
}

interface Props {
  keywords?: HotKeywordsMatrixData | null;
  onSelectKeyword?: (keyword: string, site: "UK" | "DE") => void;
}

export function HotKeywordsMatrix({ keywords, onSelectKeyword }: Props) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!keywords) return null;
  const uk = (keywords.ukKeywords || []).filter(Boolean).slice(0, 2);
  const de = (keywords.deKeywords || []).filter(Boolean).slice(0, 2);
  const cn = (keywords.sourcingKeywordsCn || []).filter(Boolean).slice(0, 2);

  if (uk.length === 0 && de.length === 0 && cn.length === 0) return null;

  const handleCopy = (text: string, keyId: string) => {
    try {
      void navigator.clipboard.writeText(text);
      setCopiedKey(keyId);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === keyId ? null : curr));
      }, 1400);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-white px-2.5 py-2 space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-semibold text-[#374151]">
          重点热词矩阵
        </span>
        {keywords.opportunityType && (
          <span className="rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-0.5 text-[10px] font-medium text-[#111827]">
            {keywords.opportunityType}
          </span>
        )}
      </div>

      <div className="space-y-1 text-[10.5px]">
        {uk.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="shrink-0 text-[#6B7280]">🇬🇧 UK</span>
            {uk.map((kw, i) => {
              const id = `uk-${i}-${kw}`;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-1.5 py-0.5 text-[#111827]"
                >
                  {onSelectKeyword ? (
                    <button
                      type="button"
                      onClick={() => onSelectKeyword(kw, "UK")}
                      className="inline-flex items-center gap-0.5 font-mono hover:text-[#0071E3] cursor-pointer"
                      title="点击使用该英国词触发产品联想"
                    >
                      <Search className="h-2.5 w-2.5 text-[#9CA3AF]" />
                      <span className="max-w-[150px] truncate">{kw}</span>
                    </button>
                  ) : (
                    <span className="font-mono max-w-[150px] truncate">{kw}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleCopy(kw, id)}
                    className="text-[#9CA3AF] hover:text-[#111827] cursor-pointer"
                    title="复制关键词"
                  >
                    {copiedKey === id ? (
                      <Check className="h-2.5 w-2.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-2.5 w-2.5" />
                    )}
                  </button>
                </span>
              );
            })}
          </div>
        )}

        {de.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="shrink-0 text-[#6B7280]">🇩🇪 DE</span>
            {de.map((kw, i) => {
              const id = `de-${i}-${kw}`;
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-1.5 py-0.5 text-[#111827]"
                >
                  {onSelectKeyword ? (
                    <button
                      type="button"
                      onClick={() => onSelectKeyword(kw, "DE")}
                      className="inline-flex items-center gap-0.5 font-mono hover:text-[#0071E3] cursor-pointer"
                      title="点击使用该德国词触发产品联想"
                    >
                      <Search className="h-2.5 w-2.5 text-[#9CA3AF]" />
                      <span className="max-w-[150px] truncate">{kw}</span>
                    </button>
                  ) : (
                    <span className="font-mono max-w-[150px] truncate">{kw}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => handleCopy(kw, id)}
                    className="text-[#9CA3AF] hover:text-[#111827] cursor-pointer"
                    title="复制关键词"
                  >
                    {copiedKey === id ? (
                      <Check className="h-2.5 w-2.5 text-emerald-600" />
                    ) : (
                      <Copy className="h-2.5 w-2.5" />
                    )}
                  </button>
                </span>
              );
            })}
          </div>
        )}

        {cn.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="shrink-0 text-[#6B7280]">🏭 1688</span>
            {cn.map((kw, i) => {
              const id = `cn-${i}-${kw}`;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleCopy(kw, id)}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-200/80 bg-amber-50/60 px-1.5 py-0.5 text-amber-900 hover:bg-amber-50 cursor-pointer"
                  title="点击复制 1688 找货源中文词"
                >
                  <span className="max-w-[130px] truncate">{kw}</span>
                  {copiedKey === id ? (
                    <Check className="h-2.5 w-2.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-2.5 w-2.5 text-amber-700/70" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
