"use client";

import { useEffect, useRef, useState } from "react";

export function sanitizeNumericText(raw: string, allowDecimal: boolean): string {
  let cleaned = "";
  let seenDot = false;
  for (const ch of raw) {
    if (ch >= "0" && ch <= "9") {
      cleaned += ch;
    } else if (allowDecimal && ch === "." && !seenDot) {
      seenDot = true;
      cleaned += ".";
    }
  }
  if (!cleaned) return "";
  if (cleaned === ".") return ".";

  if (allowDecimal && cleaned.includes(".")) {
    const [intPart, decPart] = cleaned.split(".");
    if (intPart === "") {
      return `.${decPart}`;
    }
    const normalizedInt = intPart.replace(/^0+(?=\d)/, "");
    return `${normalizedInt}.${decPart}`;
  }

  return cleaned.replace(/^0+(?=\d)/, "");
}

function clampNumber(val: number, min?: number, max?: number): number {
  let result = val;
  if (typeof min === "number" && result < min) result = min;
  if (typeof max === "number" && result > max) result = max;
  return result;
}

function formatExternalValue(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "";
  return String(val);
}

interface BaseNumberInputProps {
  allowDecimal?: boolean;
  min?: number;
  max?: number;
  emptyFallback?: number;
  placeholder?: string;
  className?: string;
  id?: string;
  name?: string;
  disabled?: boolean;
  "aria-label"?: string;
}

interface NonNullableNumberInputProps extends BaseNumberInputProps {
  nullable?: false;
  value: number;
  onChange: (value: number) => void;
}

interface NullableNumberInputProps extends BaseNumberInputProps {
  nullable: true;
  value: number | null;
  onChange: (value: number | null) => void;
}

export type NumberInputProps =
  | NonNullableNumberInputProps
  | NullableNumberInputProps;

/**
 * Smart numeric input that:
 * 1. Allows true empty display while editing (notifies parent with 0 or null for live calculations).
 * 2. Automatically strips redundant leading zeros (e.g. "020" -> "20") while preserving valid decimals ("0.45", ".5", "12.").
 * 3. Backfills emptyFallback (default 0) or null cleanly on blur when empty or dangling ".".
 */
export function NumberInput(props: NumberInputProps) {
  const {
    value,
    allowDecimal = true,
    min,
    max,
    emptyFallback = 0,
    placeholder,
    className = "",
    id,
    name,
    disabled,
    "aria-label": ariaLabel,
  } = props;

  const isFocusedRef = useRef(false);
  const lastEmittedRef = useRef<number | null>(
    value === undefined ? null : value
  );
  const [text, setText] = useState<string>(() => formatExternalValue(value));

  // Sync external updates (e.g. auto-estimate FBA button, record switch) without clobbering active typing
  useEffect(() => {
    const normalizedProp = value === undefined ? null : value;
    if (!isFocusedRef.current) {
      setText(formatExternalValue(normalizedProp));
      lastEmittedRef.current = normalizedProp;
      return;
    }
    if (normalizedProp !== lastEmittedRef.current) {
      setText(formatExternalValue(normalizedProp));
      lastEmittedRef.current = normalizedProp;
    }
  }, [value]);

  const emitValue = (next: number | null) => {
    lastEmittedRef.current = next;
    if (props.nullable) {
      props.onChange(next);
    } else {
      props.onChange(next ?? emptyFallback);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const sanitized = sanitizeNumericText(e.target.value, allowDecimal);
    setText(sanitized);

    if (sanitized === "" || sanitized === ".") {
      emitValue(props.nullable ? null : 0);
      return;
    }

    const parsed = Number(sanitized);
    if (Number.isFinite(parsed)) {
      const safeNum = allowDecimal ? parsed : Math.round(parsed);
      emitValue(safeNum);
    }
  };

  const handleFocus = () => {
    isFocusedRef.current = true;
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    const trimmed = text.trim();

    if (trimmed === "" || trimmed === ".") {
      if (props.nullable) {
        setText("");
        emitValue(null);
      } else {
        const fallback = clampNumber(emptyFallback, min, max);
        setText(String(fallback));
        emitValue(fallback);
      }
      return;
    }

    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      if (props.nullable) {
        setText("");
        emitValue(null);
      } else {
        const fallback = clampNumber(emptyFallback, min, max);
        setText(String(fallback));
        emitValue(fallback);
      }
      return;
    }

    const rounded = allowDecimal ? parsed : Math.round(parsed);
    const clamped = clampNumber(rounded, min, max);
    setText(String(clamped));
    emitValue(clamped);
  };

  return (
    <input
      id={id}
      name={name}
      type="text"
      inputMode={allowDecimal ? "decimal" : "numeric"}
      autoComplete="off"
      disabled={disabled}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={text}
      onChange={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
      className={className}
    />
  );
}
