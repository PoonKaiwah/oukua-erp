"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  lookupCrossBorderDictionary,
  needsChineseTranslation,
} from "@/lib/translation-dict";

const STORAGE_KEY = "erp_bilingual_translation_enabled";

interface TranslationContextValue {
  bilingualEnabled: boolean;
  toggleBilingual: () => void;
  getTranslation: (text: string) => string | null;
  requestTranslations: (
    texts: string[],
    lang?: "en" | "de" | "auto"
  ) => void;
  translateImmediate: (
    texts: string[],
    lang?: "en" | "de" | "auto"
  ) => Promise<Record<string, string>>;
  translating: boolean;
}

const TranslationContext = createContext<TranslationContextValue | null>(null);

export function TranslationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [bilingualEnabled, setBilingualEnabled] = useState(true);
  const [cache, setCache] = useState<Record<string, string>>({});
  const [translating, setTranslating] = useState(false);

  const cacheRef = useRef<Record<string, string>>({});
  cacheRef.current = cache;

  const inflightRef = useRef<Set<string>>(new Set());
  const activeBatchCountRef = useRef(0);
  const queueRef = useRef<Map<string, "en" | "de" | "auto">>(new Map());
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "0") {
        setBilingualEnabled(false);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const toggleBilingual = useCallback(() => {
    setBilingualEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const flushQueue = useCallback(() => {
    flushTimerRef.current = null;
    const MAX_CONCURRENT = 2;
    const BATCH_SIZE = 25;

    const launchBatch = async () => {
      if (queueRef.current.size === 0 || activeBatchCountRef.current >= MAX_CONCURRENT) {
        return;
      }

      const batchEntries = Array.from(queueRef.current.entries()).slice(0, BATCH_SIZE);
      if (batchEntries.length === 0) return;

      for (const [text] of batchEntries) {
        queueRef.current.delete(text);
        inflightRef.current.add(text);
      }

      activeBatchCountRef.current += 1;
      setTranslating(true);
      try {
        const res = await fetch("/api/translate-batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: batchEntries.map(([text, lang]) => ({ text, lang })),
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            translations?: Record<string, string>;
          };
          if (data.translations && Object.keys(data.translations).length > 0) {
            setCache((prev) => {
              const merged = { ...prev, ...data.translations };
              cacheRef.current = merged;
              return merged;
            });
          }
        }
      } catch {
        // Allow silent retry later
      } finally {
        for (const [text] of batchEntries) {
          inflightRef.current.delete(text);
        }
        activeBatchCountRef.current = Math.max(0, activeBatchCountRef.current - 1);
        if (queueRef.current.size > 0) {
          void launchBatch();
        } else if (activeBatchCountRef.current === 0) {
          setTranslating(false);
        }
      }
    };

    while (queueRef.current.size > 0 && activeBatchCountRef.current < MAX_CONCURRENT) {
      void launchBatch();
    }
  }, []);

  const requestTranslations = useCallback(
    (texts: string[], lang: "en" | "de" | "auto" = "auto") => {
      if (!bilingualEnabled) return;
      const instantHits: Record<string, string> = {};
      let queuedAny = false;

      for (const raw of texts) {
        const text = String(raw || "").trim();
        if (!text) continue;
        if (cacheRef.current[text] || inflightRef.current.has(text)) continue;

        const dictHit = lookupCrossBorderDictionary(text);
        if (dictHit) {
          instantHits[text] = dictHit;
          continue;
        }
        if (!needsChineseTranslation(text)) continue;

        queueRef.current.set(text, lang);
        queuedAny = true;
      }

      if (Object.keys(instantHits).length > 0) {
        setCache((prev) => {
          const merged = { ...prev, ...instantHits };
          cacheRef.current = merged;
          return merged;
        });
      }

      if (queuedAny && !flushTimerRef.current) {
        flushTimerRef.current = setTimeout(() => {
          void flushQueue();
        }, 70);
      }
    },
    [bilingualEnabled, flushQueue]
  );

  const translateImmediate = useCallback(
    async (
      texts: string[],
      lang: "en" | "de" | "auto" = "auto"
    ): Promise<Record<string, string>> => {
      const result: Record<string, string> = {};
      const toFetch: Array<{ text: string; lang: "en" | "de" | "auto" }> = [];

      for (const raw of texts) {
        const text = String(raw || "").trim();
        if (!text) continue;
        if (cacheRef.current[text]) {
          result[text] = cacheRef.current[text];
          continue;
        }
        const dictHit = lookupCrossBorderDictionary(text);
        if (dictHit) {
          result[text] = dictHit;
          continue;
        }
        if (!needsChineseTranslation(text)) {
          result[text] = text;
          continue;
        }
        toFetch.push({ text, lang });
      }

      if (toFetch.length > 0) {
        try {
          const res = await fetch("/api/translate-batch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ items: toFetch }),
          });
          if (res.ok) {
            const data = (await res.json()) as {
              translations?: Record<string, string>;
            };
            if (data.translations) {
              Object.assign(result, data.translations);
              setCache((prev) => {
                const merged = { ...prev, ...data.translations };
                cacheRef.current = merged;
                return merged;
              });
            }
          }
        } catch {
          // Return whatever resolved
        }
      }

      return result;
    },
    []
  );

  const getTranslation = useCallback(
    (text: string): string | null => {
      const trimmed = String(text || "").trim();
      if (!trimmed) return null;
      if (cache[trimmed]) return cache[trimmed];
      return lookupCrossBorderDictionary(trimmed);
    },
    [cache]
  );

  return (
    <TranslationContext.Provider
      value={{
        bilingualEnabled,
        toggleBilingual,
        getTranslation,
        requestTranslations,
        translateImmediate,
        translating,
      }}
    >
      {children}
    </TranslationContext.Provider>
  );
}

export function useTranslationContext(): TranslationContextValue {
  const ctx = useContext(TranslationContext);
  if (!ctx) {
    return {
      bilingualEnabled: false,
      toggleBilingual: () => {},
      getTranslation: () => null,
      requestTranslations: () => {},
      translateImmediate: async () => ({}),
      translating: false,
    };
  }
  return ctx;
}

/**
 * Batch-requests Chinese translations for a list of strings whenever `bilingualEnabled` is true.
 */
export function useBilingualTranslations(
  texts: Array<string | null | undefined>,
  lang: "en" | "de" | "auto" = "auto"
) {
  const { bilingualEnabled, getTranslation, requestTranslations } =
    useTranslationContext();

  const uniqueTexts: string[] = [];
  const seen = new Set<string>();
  for (const raw of texts) {
    const clean = String(raw || "").trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    uniqueTexts.push(clean);
    if (uniqueTexts.length >= 260) break;
  }
  const signature = uniqueTexts.join("\u001f");

  useEffect(() => {
    if (!bilingualEnabled || !signature) return;
    requestTranslations(signature.split("\u001f"), lang);
  }, [bilingualEnabled, signature, lang, requestTranslations]);

  return { bilingualEnabled, getTranslation };
}

/**
 * Renders Chinese translation as primary text with subtle original English/German below
 * when global bilingual mode is enabled, or clean original text when disabled.
 */
export function BilingualText({
  text,
  lang = "auto",
  primaryClassName = "text-[#111827]",
  originalClassName = "text-[10.5px] text-[#9CA3AF]",
  inline = false,
  autoRequest = false,
}: {
  text: string;
  lang?: "en" | "de" | "auto";
  primaryClassName?: string;
  originalClassName?: string;
  inline?: boolean;
  autoRequest?: boolean;
}) {
  const { bilingualEnabled, getTranslation, requestTranslations } =
    useTranslationContext();
  const clean = String(text || "").trim();

  useEffect(() => {
    if (autoRequest && bilingualEnabled && clean) {
      requestTranslations([clean], lang);
    }
  }, [autoRequest, bilingualEnabled, clean, lang, requestTranslations]);

  if (!clean) return null;
  const zh = bilingualEnabled ? getTranslation(clean) : null;
  const showTranslated = Boolean(zh && zh !== clean);

  if (!showTranslated) {
    return <span className={primaryClassName}>{clean}</span>;
  }

  if (inline) {
    return (
      <span className="inline-flex flex-wrap items-baseline gap-1.5">
        <span className={primaryClassName}>{zh}</span>
        <span className={originalClassName}>{clean}</span>
      </span>
    );
  }

  return (
    <span className="block min-w-0">
      <span className={`block ${primaryClassName}`}>{zh}</span>
      <span className={`mt-0.5 block truncate ${originalClassName}`} title={clean}>
        {clean}
      </span>
    </span>
  );
}
