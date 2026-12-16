"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface CustomSelectOption<T extends string = string> {
  value: T;
  label: string;
  /** Optional concise label shown inside the closed trigger button */
  triggerLabel?: string;
  /** Optional small colored status dot class, e.g. "bg-emerald-500" */
  dotClassName?: string;
  /** Optional compact badge pill shown inside the option row (and optionally trigger) */
  badge?: string;
  /** Tailwind classes for the option badge */
  badgeClassName?: string;
  /** Optional muted helper text shown next to the label in the menu */
  hint?: string;
}

export interface CustomSelectProps<T extends string = string> {
  value: T;
  onChange: (value: T) => void;
  options: CustomSelectOption<T>[];
  ariaLabel?: string;
  /** Optional prefix shown inside trigger when a filtered value is active (or always when showPrefixAlways is true) */
  prefix?: string;
  /** Show prefix even when value === unfilteredValue */
  showPrefixAlways?: boolean;
  /** Value treated as default/unfiltered (e.g. "ALL"). Non-matching values highlight the trigger. */
  unfilteredValue?: T;
  /** Trigger sizing */
  size?: "sm" | "md";
  /** Expand trigger to full container width */
  fullWidth?: boolean;
  /** Horizontal alignment of the popover menu */
  align?: "left" | "right";
  /** Extra classes on wrapper */
  wrapperClassName?: string;
  /** Extra classes on trigger button */
  className?: string;
  /** Extra classes on popover menu (e.g. min-w-[210px]) */
  menuClassName?: string;
  disabled?: boolean;
}

export function CustomSelect<T extends string = string>({
  value,
  onChange,
  options,
  ariaLabel,
  prefix,
  showPrefixAlways = false,
  unfilteredValue,
  size = "md",
  fullWidth = false,
  align = "left",
  wrapperClassName = "",
  className = "",
  menuClassName = "",
  disabled = false,
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxId = useId();

  const selectedOption =
    options.find((opt) => opt.value === value) ?? options[0];

  const isFiltered =
    unfilteredValue !== undefined && value !== unfilteredValue;

  // Close on outside click or Escape key
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const toggleOpen = () => {
    if (disabled) return;
    if (!open) {
      // Decide whether to open upward if near bottom of viewport
      if (triggerRef.current) {
        const rect = triggerRef.current.getBoundingClientRect();
        const estimatedMenuHeight = Math.min(options.length * 40 + 18, 300);
        const spaceBelow = window.innerHeight - rect.bottom;
        const spaceAbove = rect.top;
        setOpenUpward(
          spaceBelow < estimatedMenuHeight && spaceAbove > spaceBelow
        );
      }
      const currentIdx = options.findIndex((opt) => opt.value === value);
      setHighlightedIndex(currentIdx >= 0 ? currentIdx : 0);
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  const handleSelect = (nextValue: T) => {
    onChange(nextValue);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const handleTriggerKeyDown = (
    event: React.KeyboardEvent<HTMLButtonElement>
  ) => {
    if (disabled) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        toggleOpen();
      } else {
        setHighlightedIndex((prev) =>
          prev < options.length - 1 ? prev + 1 : 0
        );
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        toggleOpen();
      } else {
        setHighlightedIndex((prev) =>
          prev > 0 ? prev - 1 : options.length - 1
        );
      }
    } else if (event.key === "Enter" || event.key === " ") {
      if (open && highlightedIndex >= 0 && options[highlightedIndex]) {
        event.preventDefault();
        handleSelect(options[highlightedIndex].value);
      }
    }
  };

  const sizeClasses =
    size === "sm"
      ? "px-3 py-1.5 text-xs gap-1.5"
      : "px-3.5 py-2 text-sm gap-2";

  const triggerHighlightClasses = open
    ? "border-[#111827] bg-white text-[#111827] ring-2 ring-[#111827]/5"
    : isFiltered
    ? "border-[#111827]/80 bg-[#F8FAFC] text-[#111827] hover:border-[#111827]"
    : "border-slate-200 bg-white text-[#374151] hover:border-slate-300 hover:text-[#111827]";

  const displayLabel = selectedOption?.triggerLabel ?? selectedOption?.label ?? "";
  const shouldShowPrefix = Boolean(prefix) && (showPrefixAlways || isFiltered);

  return (
    <div
      ref={containerRef}
      className={`relative ${
        fullWidth ? "block w-full" : "inline-block"
      } ${wrapperClassName}`}
    >
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        disabled={disabled}
        onClick={toggleOpen}
        onKeyDown={handleTriggerKeyDown}
        className={`inline-flex items-center justify-between rounded-xl border font-medium transition-all duration-150 cursor-pointer select-none focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed ${
          fullWidth ? "w-full" : ""
        } ${sizeClasses} ${triggerHighlightClasses} ${className}`}
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          {selectedOption?.dotClassName && (
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${selectedOption.dotClassName}`}
            />
          )}
          {selectedOption?.badge && (
            <span
              className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold leading-none ${
                selectedOption.badgeClassName ??
                "border-slate-200 bg-slate-50 text-slate-700"
              }`}
            >
              {selectedOption.badge}
            </span>
          )}
          <span className="truncate">
            {shouldShowPrefix && (
              <span className="text-[#6B7280] font-normal">{prefix}</span>
            )}
            <span>{displayLabel}</span>
          </span>
        </span>

        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#6B7280] transition-transform duration-200 ${
            open ? "rotate-180 text-[#111827]" : ""
          }`}
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute ${
            openUpward ? "bottom-full mb-1.5" : "top-full mt-1.5"
          } ${
            align === "right" ? "right-0" : "left-0"
          } ${
            fullWidth ? "w-full" : "min-w-[176px]"
          } max-h-72 overflow-y-auto rounded-2xl border border-slate-200/80 bg-white/95 backdrop-blur-md shadow-lg p-1.5 z-50 ${menuClassName}`}
        >
          {options.map((option, idx) => {
            const isSelected = option.value === value;
            const isHighlighted = idx === highlightedIndex;

            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setHighlightedIndex(idx)}
                onClick={() => handleSelect(option.value)}
                className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer ${
                  size === "sm" ? "text-xs" : "text-[13px]"
                } ${
                  isSelected
                    ? "bg-slate-100/90 font-medium text-[#111827]"
                    : isHighlighted
                    ? "bg-slate-100/70 text-[#111827]"
                    : "text-[#374151] hover:bg-slate-100 hover:text-[#111827]"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {option.dotClassName && (
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${option.dotClassName}`}
                    />
                  )}
                  {option.badge && (
                    <span
                      className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold leading-none ${
                        option.badgeClassName ??
                        "border-slate-200 bg-slate-50 text-slate-700"
                      }`}
                    >
                      {option.badge}
                    </span>
                  )}
                  <span className="truncate">{option.label}</span>
                  {option.hint && (
                    <span className="shrink-0 text-[11px] font-normal text-[#9CA3AF]">
                      {option.hint}
                    </span>
                  )}
                </span>

                {isSelected && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-[#111827]" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
