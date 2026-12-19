"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Link2,
  CloudCheck,
  ImagePlus,
  ClipboardPaste,
  X,
  Package,
} from "lucide-react";
import {
  evaluateResearch,
  STATUS_LABELS,
  TARGET_SITE_LABELS,
  type CompetitorInput,
  type CompetitorSnapshotLike,
  type ResearchFormInput,
  type ResearchStatus,
  type StrategyTrack,
  type TargetSite,
} from "@/lib/evaluation";
import { normalizeCompetitorSite } from "@/lib/competitor-utils";
import type { SerializedResearch } from "@/lib/research-serializer";
import { ProductThumbnail, StatusBadge } from "./Badges";
import { CustomSelect } from "./CustomSelect";
import { BlockOffSite } from "./BlockOffSite";
import { BlockOnSite } from "./BlockOnSite";
import { BlockProfit } from "./BlockProfit";
import { BlockCompliance } from "./BlockCompliance";
import { EvaluationPanel } from "./EvaluationPanel";
import {
  useWorkbenchToc,
  WorkbenchTocBar,
  WorkbenchTocSidebar,
} from "./WorkbenchTocTree";

interface Props {
  mode: "create" | "edit";
  initialData?: SerializedResearch;
}

const DEFAULT_FORM: ResearchFormInput = {
  name: "",
  imageUrl: "",
  targetSite: "UK_DE",
  status: "RESEARCHING",
  dataOrigin: "手动调研",
  fbaSizeTier: "",
  ukKeyword: "",
  deKeyword: "",
  trendStatus: "STEADY",
  peakMonths: "",
  daysToPeak: null,
  offsiteSources: [],
  offsiteMaxPriceGbp: null,
  offsiteMaxPriceEur: null,
  offsiteNotes: "",
  trendData: null,
  trendFiveYearClass: "",
  ukReturnRatePct: 5,
  deReturnRatePct: 10,
  usValidated: false,
  usTrendSummary: "",
  complianceVacuumFlag: false,
  painPoints: "",
  vocRawReviewsText: "",
  aiMarketSummary: "",
  aiPackagingAdvice: [],
  aiCompliancePrecheck: [],
  aiBundleAnalysis: null,
  competitors: [],
  sourcingUrl: "",
  purchasePriceRmb: 25,
  packagingCostRmb: 2.5,
  qcLaborCostRmb: 1.2,
  lengthCm: 20,
  widthCm: 10,
  heightCm: 8,
  weightG: 350,
  shippingRateRmbPerKg: 18,
  airFreightRateRmbPerKg: 48,
  strategyTrack: "SEA_LONG_TERM",
  airFreightPricePerKg: 58,
  eventWindowDays: 45,
  packingSecondsPerUnit: 60,
  snapshots: [],
  peakSeasonStartDate: "",
  supplierLeadTimeDays: 7,
  ukTargetPriceGbp: 22.99,
  ukExchangeRate: 9.2,
  deTargetPriceEur: 25.99,
  deExchangeRate: 7.8,
  commissionRate: 15,
  ukFbaFeeGbp: 3.4,
  deFbaFeeEur: 3.95,
  fbaFeeAutoSync: true,
  adRate: 12,
  attrHasBattery: false,
  attrFoodOrChild: false,
  attrHasBrandOrDesign: false,
  patentChecked: false,
  ukcaChecked: false,
  ceEprChecked: false,
};

function toFormState(data?: SerializedResearch): ResearchFormInput {
  if (!data) return DEFAULT_FORM;
  return {
    id: data.id,
    name: data.name,
    imageUrl: data.imageUrl,
    targetSite: data.targetSite,
    status: data.status,
    dataOrigin: data.dataOrigin || "手动调研",
    fbaSizeTier: data.fbaSizeTier || "",
    ukKeyword: data.ukKeyword,
    deKeyword: data.deKeyword,
    trendStatus: data.trendStatus,
    peakMonths: data.peakMonths,
    daysToPeak: data.daysToPeak,
    offsiteSources: data.offsiteSources,
    offsiteMaxPriceGbp: data.offsiteMaxPriceGbp,
    offsiteMaxPriceEur: data.offsiteMaxPriceEur,
    offsiteNotes: data.offsiteNotes,
    trendData: data.trendData ?? null,
    trendFiveYearClass: data.trendFiveYearClass || "",
    ukReturnRatePct: data.ukReturnRatePct ?? 5,
    deReturnRatePct: data.deReturnRatePct ?? 10,
    usValidated: Boolean(data.usValidated),
    usTrendSummary: data.usTrendSummary || "",
    complianceVacuumFlag: Boolean(data.complianceVacuumFlag),
    painPoints: data.painPoints,
    vocRawReviewsText: data.vocRawReviewsText || "",
    aiMarketSummary: data.aiMarketSummary || "",
    aiPackagingAdvice: data.aiPackagingAdvice ?? [],
    aiCompliancePrecheck: data.aiCompliancePrecheck ?? [],
    aiBundleAnalysis: data.aiBundleAnalysis ?? null,
    competitors: data.competitors,
    sourcingUrl: data.sourcingUrl || "",
    purchasePriceRmb: data.purchasePriceRmb,
    packagingCostRmb:
      data.packagingCostRmb === undefined || data.packagingCostRmb === null
        ? 2.5
        : data.packagingCostRmb,
    qcLaborCostRmb:
      data.qcLaborCostRmb === undefined || data.qcLaborCostRmb === null
        ? 1.2
        : data.qcLaborCostRmb,
    lengthCm: data.lengthCm,
    widthCm: data.widthCm,
    heightCm: data.heightCm,
    weightG: data.weightG,
    shippingRateRmbPerKg: data.shippingRateRmbPerKg,
    airFreightRateRmbPerKg: data.airFreightRateRmbPerKg ?? 48,
    strategyTrack: data.strategyTrack ?? "SEA_LONG_TERM",
    airFreightPricePerKg: data.airFreightPricePerKg ?? 58,
    eventWindowDays: data.eventWindowDays ?? 45,
    packingSecondsPerUnit: data.packingSecondsPerUnit ?? 60,
    snapshots: data.snapshots ?? [],
    calibrationPriors: data.calibrationPriors,
    peakSeasonStartDate: data.peakSeasonStartDate || "",
    supplierLeadTimeDays: data.supplierLeadTimeDays ?? 7,
    ukTargetPriceGbp: data.ukTargetPriceGbp,
    ukExchangeRate: data.ukExchangeRate,
    deTargetPriceEur: data.deTargetPriceEur,
    deExchangeRate: data.deExchangeRate,
    commissionRate: data.commissionRate,
    ukFbaFeeGbp: data.ukFbaFeeGbp,
    deFbaFeeEur: data.deFbaFeeEur,
    fbaFeeAutoSync: data.fbaFeeAutoSync,
    adRate: data.adRate,
    attrHasBattery: Boolean(data.attrHasBattery),
    attrFoodOrChild: Boolean(data.attrFoodOrChild),
    attrHasBrandOrDesign: Boolean(data.attrHasBrandOrDesign),
    patentChecked: data.patentChecked,
    ukcaChecked: data.ukcaChecked,
    ceEprChecked: data.ceEprChecked,
  };
}

function buildCompetitorRowSig(c: CompetitorInput): string {
  const site = normalizeCompetitorSite(c.site, c.currency);
  return `${site}:${c.asin.toUpperCase()}:${c.price}:${c.monthlySales}:${c.weightG}:${c.lengthCm}:${c.fbaFee}:${c.reviewsCount}:${c.rating}:${Math.max(1, c.sellersCount ?? 1)}`;
}

function buildCompetitorSigMap(list: CompetitorInput[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const c of list) {
    const site = normalizeCompetitorSite(c.site, c.currency);
    map.set(`${site}:${c.asin.toUpperCase()}`, buildCompetitorRowSig(c));
  }
  return map;
}

function buildCompetitorListSig(list: CompetitorInput[]): string {
  return list.map(buildCompetitorRowSig).sort().join("|");
}

export function ResearchWorkbench({ mode, initialData }: Props) {
  const router = useRouter();
  const imageUploadRef = useRef<HTMLInputElement>(null);

  const [recordId, setRecordId] = useState<string | null>(
    initialData?.id ?? null
  );
  const [form, setForm] = useState<ResearchFormInput>(() =>
    toFormState(initialData)
  );
  const [linkedSku, setLinkedSku] = useState<string | null>(
    initialData?.product?.localSku ?? initialData?.product?.sku ?? null
  );
  const [linkedProductId, setLinkedProductId] = useState<string | null>(
    initialData?.product?.id ?? null
  );
  const [approveModalOpen, setApproveModalOpen] = useState(false);
  const [approveSkuInput, setApproveSkuInput] = useState("");
  const [approveModalError, setApproveModalError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [refreshingCompetitors, setRefreshingCompetitors] = useState(false);
  const [reportOpen, setReportOpen] = useState(true);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [autoSyncLabel, setAutoSyncLabel] = useState<string | null>(null);
  const [rateSyncNote, setRateSyncNote] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [pushedSiteSignal, setPushedSiteSignal] = useState<{
    site: "ALL" | "UK" | "DE";
    nonce: number;
  } | null>(null);

  const formRef = useRef<ResearchFormInput>(form);
  formRef.current = form;
  const editSeqRef = useRef(0);
  const userEditedRatesRef = useRef(false);
  const isLocalMutatingRef = useRef(false);
  const lastCompetitorSigRef = useRef<string>(
    buildCompetitorListSig(initialData?.competitors ?? [])
  );
  const lastCompetitorMapRef = useRef<Map<string, string>>(
    buildCompetitorSigMap(initialData?.competitors ?? [])
  );

  const evaluation = useMemo(() => evaluateResearch(form), [form]);
  const toc = useWorkbenchToc(form, evaluation);

  // Auto-fill latest GBP & EUR exchange rates when creating a brand-new research
  useEffect(() => {
    if (mode !== "create" || recordId) return;
    let active = true;
    fetch("/api/exchange-rates", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data || userEditedRatesRef.current) return;
        const gbp = Number(data.gbpToCny);
        const eur = Number(data.eurToCny);
        if (Number.isFinite(gbp) && gbp > 0 && Number.isFinite(eur) && eur > 0) {
          setForm((prev) => {
            const next = {
              ...prev,
              ukExchangeRate: gbp,
              deExchangeRate: eur,
            };
            formRef.current = next;
            return next;
          });
          setRateSyncNote(
            data.source === "live"
              ? `已自动填入实时汇率（${String(data.updatedAt || "").slice(11, 16) || "最新"}）`
              : "已使用参考汇率（9.20 / 7.80）"
          );
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mode, recordId]);

  const updateField = <K extends keyof ResearchFormInput>(
    key: K,
    value: ResearchFormInput[K]
  ) => {
    editSeqRef.current += 1;
    if (key === "ukExchangeRate" || key === "deExchangeRate") {
      userEditedRatesRef.current = true;
    }
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      formRef.current = next;
      return next;
    });
  };

  const showBanner = useCallback((type: "success" | "error", text: string) => {
    setBanner({ type, text });
    if (type === "success") {
      setTimeout(() => {
        setBanner((prev) => (prev?.text === text ? null : prev));
      }, 5000);
    }
  }, []);

  const persistSnapshotToDb = useCallback(
    async (nextForm: ResearchFormInput, silentLabel?: string) => {
      if (!recordId || !nextForm.name.trim()) return;
      isLocalMutatingRef.current = true;
      setAutoSyncLabel("正在写入 SQLite...");
      try {
        const res = await fetch(`/api/research/${recordId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(nextForm),
        });
        if (res.ok) {
          lastCompetitorSigRef.current = buildCompetitorListSig(
            nextForm.competitors
          );
          lastCompetitorMapRef.current = buildCompetitorSigMap(
            nextForm.competitors
          );
          setAutoSyncLabel(silentLabel || "已自动同步至本地 SQLite");
          router.refresh();
          setTimeout(() => {
            setAutoSyncLabel((prev) =>
              prev === (silentLabel || "已自动同步至本地 SQLite") ? null : prev
            );
          }, 3500);
        } else {
          setAutoSyncLabel(null);
        }
      } catch {
        setAutoSyncLabel(null);
      } finally {
        isLocalMutatingRef.current = false;
      }
    },
    [recordId, router]
  );

  // Silent 3s polling + window focus listener for Chrome Extension live pushes
  useEffect(() => {
    if (!recordId) return;
    let active = true;

    const checkForPushedCompetitors = async () => {
      if (!active || isLocalMutatingRef.current) return;
      try {
        const res = await fetch(`/api/research/${recordId}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = await res.json();
        const serverItem = json?.item as SerializedResearch | undefined;
        if (!serverItem || !active || isLocalMutatingRef.current) return;

        const incomingSig = buildCompetitorListSig(serverItem.competitors);

        if (incomingSig !== lastCompetitorSigRef.current) {
          const prevMap = lastCompetitorMapRef.current;
          const changedSites = new Set<"UK" | "DE">();
          for (const c of serverItem.competitors) {
            const site = normalizeCompetitorSite(c.site, c.currency);
            const key = `${site}:${c.asin.toUpperCase()}`;
            if (prevMap.get(key) !== buildCompetitorRowSig(c)) {
              changedSites.add(site);
            }
          }

          lastCompetitorSigRef.current = incomingSig;
          lastCompetitorMapRef.current = buildCompetitorSigMap(
            serverItem.competitors
          );
          // Strictly ONLY merge Block B competitors; never touch any form inputs being edited (Block A/C/D)
          setForm((prev) => {
            const next = {
              ...prev,
              competitors: serverItem.competitors,
            };
            formRef.current = next;
            return next;
          });

          let syncText = "已自动接收 Chrome 插件推送的竞品数据";
          if (changedSites.size === 1) {
            const targetSite = Array.from(changedSites)[0];
            setPushedSiteSignal({ site: targetSite, nonce: Date.now() });
            syncText = `已自动接收 Chrome 插件推送的${
              targetSite === "DE" ? "德国站 (DE)" : "英国站 (UK)"
            }竞品数据`;
          } else if (changedSites.size > 1) {
            setPushedSiteSignal({ site: "ALL", nonce: Date.now() });
          }

          setAutoSyncLabel(syncText);
          setTimeout(() => {
            setAutoSyncLabel((prev) => (prev === syncText ? null : prev));
          }, 4500);
        }
      } catch {
        // Silent background poll
      }
    };

    // No background setInterval polling: only sync pushed Chrome plugin competitors when user returns focus to this tab
    const onFocus = () => {
      void checkForPushedCompetitors();
    };

    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.removeEventListener("focus", onFocus);
    };
  }, [recordId]);

  const handlePatchAndPersist = useCallback(
    (patch: Partial<ResearchFormInput>, syncMessage?: string) => {
      setForm((prev) => {
        const next = { ...prev, ...patch };
        formRef.current = next;
        if (recordId) {
          void persistSnapshotToDb(next, syncMessage);
        }
        return next;
      });
    },
    [recordId, persistSnapshotToDb]
  );

  const uploadImageFile = useCallback(
    async (file: File, originLabel: string) => {
      setUploadingImage(true);
      try {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/upload", {
          method: "POST",
          body: fd,
        });
        const data = await res.json();
        if (!res.ok || !data.url) {
          showBanner("error", data.error || "图片上传失败");
          return;
        }
        handlePatchAndPersist(
          { imageUrl: data.url },
          `${originLabel}并同步至数据库`
        );
        showBanner("success", `${originLabel}成功（已保存至本地 public/uploads）。`);
      } catch {
        showBanner("error", "图片上传网络异常，请重试。");
      } finally {
        setUploadingImage(false);
      }
    },
    [handlePatchAndPersist, showBanner]
  );

  // Global Command+V / Ctrl+V image paste handler anywhere on workbench
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            event.preventDefault();
            const ext = item.type.split("/")[1] || "png";
            const file = new File([blob], `pasted-screenshot.${ext}`, {
              type: item.type,
            });
            void uploadImageFile(file, "已粘贴剪贴板截图作为参考图");
            return;
          }
        }
      }
    };

    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [uploadImageFile]);

  const handleLocalImageSelect = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await uploadImageFile(file, "已上传本地参考图");
    if (imageUploadRef.current) {
      imageUploadRef.current.value = "";
    }
  };

  const handleCompetitorsChange = (
    nextCompetitors: CompetitorInput[],
    syncMessage?: string,
    alreadyPersisted?: boolean
  ) => {
    if (alreadyPersisted) {
      lastCompetitorSigRef.current = buildCompetitorListSig(nextCompetitors);
      lastCompetitorMapRef.current = buildCompetitorSigMap(nextCompetitors);
      setForm((prev) => {
        const next = { ...prev, competitors: nextCompetitors };
        formRef.current = next;
        return next;
      });
      const label = syncMessage || "竞品数据已同步数据库";
      setAutoSyncLabel(label);
      router.refresh();
      setTimeout(() => {
        setAutoSyncLabel((prev) => (prev === label ? null : prev));
      }, 3500);
      return;
    }

    handlePatchAndPersist(
      { competitors: nextCompetitors },
      syncMessage || "竞品数据已自动写入数据库"
    );
  };

  const handleManualRefreshCompetitors = useCallback(async (): Promise<{
    ok: boolean;
    count: number;
    message: string;
  }> => {
    if (!recordId) {
      return {
        ok: false,
        count: form.competitors.length,
        message: "当前为新建课题，请先点击顶部「保存调研数据」后再从数据库刷新。",
      };
    }
    setRefreshingCompetitors(true);
    try {
      const res = await fetch(`/api/research/${recordId}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        return {
          ok: false,
          count: form.competitors.length,
          message: "刷新竞品列表失败，请稍后重试。",
        };
      }
      const json = await res.json();
      const serverItem = json?.item as SerializedResearch | undefined;
      if (!serverItem) {
        return {
          ok: false,
          count: form.competitors.length,
          message: "未获取到最新竞品数据。",
        };
      }

      lastCompetitorSigRef.current = buildCompetitorListSig(
        serverItem.competitors
      );
      lastCompetitorMapRef.current = buildCompetitorSigMap(
        serverItem.competitors
      );
      setForm((prev) => {
        const next = {
          ...prev,
          competitors: serverItem.competitors,
        };
        formRef.current = next;
        return next;
      });
      setAutoSyncLabel(`已从数据库刷新（共 ${serverItem.competitors.length} 条竞品）`);
      setTimeout(() => {
        setAutoSyncLabel((prev) =>
          prev?.startsWith("已从数据库刷新") ? null : prev
        );
      }, 3000);
      return {
        ok: true,
        count: serverItem.competitors.length,
        message: `已刷新最新竞品数据（共 ${serverItem.competitors.length} 条）。`,
      };
    } catch {
      return {
        ok: false,
        count: form.competitors.length,
        message: "网络异常，未能连接到本地 SQLite 服务。",
      };
    } finally {
      setRefreshingCompetitors(false);
    }
  }, [recordId, form.competitors.length]);

  const handleSave = async (): Promise<string | null> => {
    // Allow any active focused NumberInput to flush blur/clamping before reading latest snapshot
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));

    const latestForm = formRef.current;
    const seqAtSaveStart = editSeqRef.current;
    if (!latestForm.name.trim()) {
      showBanner("error", "请先填写产品名称后再保存。");
      return null;
    }

    isLocalMutatingRef.current = true;
    setSaving(true);
    setJustSaved(false);
    setBanner(null);
    try {
      const isExisting = Boolean(recordId);
      const url = isExisting ? `/api/research/${recordId}` : "/api/research";
      const method = isExisting ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(latestForm),
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("error", data.error || `保存失败（HTTP ${res.status}），请检查表单内容`);
        return null;
      }

      const saved: SerializedResearch = data.item;
      setRecordId(saved.id);
      lastCompetitorSigRef.current = buildCompetitorListSig(saved.competitors);
      lastCompetitorMapRef.current = buildCompetitorSigMap(saved.competitors);
      setLinkedSku(saved.product?.localSku ?? saved.product?.sku ?? null);
      setLinkedProductId(saved.product?.id ?? null);
      // Sync exact persisted state back to UI if user hasn't typed newer changes during save
      if (editSeqRef.current === seqAtSaveStart) {
        const synced = toFormState(saved);
        formRef.current = synced;
        setForm(synced);
      }
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 3200);
      showBanner(
        "success",
        `已保存全部参数并重算量化模型（${saved.evaluation.quantDecision.overallVerdictLabel} · UK ${saved.evaluation.profit.uk.marginPct.toFixed(
          1
        )}% / DE ${saved.evaluation.profit.de.marginPct.toFixed(1)}%）`
      );

      if (!isExisting) {
        router.replace(`/research/${saved.id}`);
      } else {
        router.refresh();
      }
      return saved.id;
    } catch (err) {
      showBanner(
        "error",
        `保存失败：${err instanceof Error ? err.message : "网络异常，请重试。"}`
      );
      return null;
    } finally {
      setSaving(false);
      isLocalMutatingRef.current = false;
    }
  };

  const handleApprove = async () => {
    if (!form.name.trim()) {
      showBanner("error", "请先填写产品名称后再确认立项。");
      return;
    }
    if (evaluation.onsite.sampleCount === 0) {
      showBanner("error", "请先在区块 B 录入或导入至少 1 条竞品样本后再立项。");
      return;
    }
    if (evaluation.isVetoed) {
      showBanner("error", "当前项目触发一票否决红线，请先解除红线问题后再立项。");
      return;
    }

    // Anti-duplicate shortcut if already approved & linked
    if (linkedSku && linkedProductId) {
      router.push(`/products?open=${encodeURIComponent(linkedProductId)}`);
      return;
    }

    setApproveModalError(null);
    setApproveSkuInput("");
    setApproveModalOpen(true);

    // Fetch next clean suggested local SKU in background
    fetch("/api/products", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.suggestedNextSku) {
          setApproveSkuInput((prev) => prev || String(data.suggestedNextSku));
        }
      })
      .catch(() => {});
  };

  const handleConfirmApproveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    setApproving(true);
    setApproveModalError(null);
    setBanner(null);
    try {
      let targetId = recordId;
      if (!targetId) {
        const createRes = await fetch("/api/research", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form),
        });
        const createData = await createRes.json();
        if (!createRes.ok) {
          setApproveModalError(createData.error || "创建记录失败");
          return;
        }
        targetId = createData.item.id;
        setRecordId(targetId);
      }

      const approveRes = await fetch(`/api/research/${targetId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          localSku: approveSkuInput.trim() || undefined,
        }),
      });
      const approveData = await approveRes.json();
      if (!approveRes.ok) {
        setApproveModalError(approveData.error || "确认立项失败");
        return;
      }

      const updated: SerializedResearch = approveData.item;
      setForm(toFormState(updated));
      const finalSku =
        updated.product?.localSku ?? updated.product?.sku ?? approveData.sku ?? null;
      const finalProdId =
        updated.product?.id ?? approveData.productId ?? null;
      setLinkedSku(finalSku);
      setLinkedProductId(finalProdId);
      setApproveModalOpen(false);
      showBanner(
        "success",
        approveData.message ||
          `立项成功！状态已更新为「已立项」，并已在商品中心生成本地 SKU（${
            finalSku || "已生成"
          }）。`
      );

      if (mode === "create" && targetId) {
        router.replace(`/research/${targetId}`);
      } else {
        router.refresh();
      }
    } catch {
      setApproveModalError("网络异常，确认立项失败，请重试。");
    } finally {
      setApproving(false);
    }
  };

  return (
    <div className="min-w-0 w-full">
      {/* Layer 2: Sticky Workbench Action Bar (sticks right below 56px global topbar) */}
      <div className="sticky top-[56px] z-30 border-b border-[#E5E7EB] bg-white/95 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/research"
              prefetch={false}
              onClick={() => router.refresh()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] hover:text-[#111827] transition"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回列表
            </Link>
            <div className="flex items-center gap-2.5 min-w-0">
              <h1 className="truncate text-base sm:text-lg font-semibold tracking-tight text-[#111827]">
                {mode === "create" && !recordId
                  ? "新建选品调研"
                  : form.name || "选品调研工作台"}
              </h1>
              <div className="shrink-0 flex items-center gap-1.5">
                <StatusBadge status={form.status} />
                {form.dataOrigin && (
                  <span
                    className={`hidden sm:inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                      form.dataOrigin === "大盘导入"
                        ? "border-[#BFDBFE] bg-[#F0F7FF] text-[#0071E3]"
                        : form.dataOrigin === "站外雷达"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-[#E5E7EB] bg-[#F9FAFB] text-[#6B7280]"
                    }`}
                  >
                    {form.dataOrigin}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 shrink-0">
            {/* Dual-Track Strategy Switcher (Sea Long-Term vs Policy/Event Air Fast-Track) */}
            <div
              role="group"
              aria-label="选品运营轨道切换"
              className="inline-flex items-center rounded-xl border border-[#E5E7EB] bg-[#F3F4F6] p-0.5 text-[11.5px]"
            >
              {(
                [
                  { key: "SEA_LONG_TERM" as StrategyTrack, label: "🚢 海运长线模式" },
                  {
                    key: "AIR_FAST_TRACK" as StrategyTrack,
                    label: "✈️ 政策/事件空运快反",
                  },
                ] as const
              ).map((opt) => {
                const active = (form.strategyTrack ?? "SEA_LONG_TERM") === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      if (active) return;
                      updateField("strategyTrack", opt.key);
                      if (recordId) {
                        void handlePatchAndPersist(
                          { strategyTrack: opt.key },
                          opt.key === "AIR_FAST_TRACK"
                            ? "已切换至「政策/事件空运快反」并重算模型"
                            : "已切换至「海运长线模式」并重算模型"
                        );
                      }
                    }}
                    className={`rounded-[9px] px-2.5 py-1 font-medium transition cursor-pointer ${
                      active
                        ? "bg-white text-[#111827] shadow-[0_1px_2px_rgba(0,0,0,0.06)] border border-[#E5E7EB]"
                        : "border border-transparent text-[#6B7280] hover:text-[#111827]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {justSaved ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                已保存全部参数并同步量化模型
              </span>
            ) : (
              autoSyncLabel && (
                <span className="hidden lg:inline-flex items-center gap-1.5 text-xs text-[#6B7280]">
                  <CloudCheck className="h-3.5 w-3.5 text-emerald-600" />
                  {autoSyncLabel}
                </span>
              )
            )}
            <Link
              href={
                recordId
                  ? `/products?tab=packaging&researchId=${encodeURIComponent(recordId)}`
                  : "/products?tab=packaging"
              }
              title="前往商品中心：基于 1688 裸品尺寸自动推荐外包装、FBA 分段省费方案与合规包材 BOM"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 text-xs font-medium text-[#374151] hover:border-[#D1D5DB] hover:bg-[#F9FAFB] hover:text-[#111827] transition"
            >
              <Package className="h-3.5 w-3.5 text-[#4B5563]" />
              <span>测算包材</span>
            </Link>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#111827] px-4 py-2 text-xs sm:text-sm font-medium text-white hover:bg-[#374151] transition disabled:opacity-60 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>{saving ? "保存中..." : "保存调研数据"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Narrow-screen (< xl) Compact Horizontal Sticky TOC Anchor Bar */}
      <WorkbenchTocBar
        sections={toc.sections}
        activeId={toc.activeId}
        onSelect={toc.scrollToNode}
      />

      {/* Global Viewport-Visible Save/Error Toast (always visible even when scrolled down to Block C/D) */}
      {banner && (
        <div className="fixed left-1/2 top-[120px] z-50 w-[min(92vw,540px)] -translate-x-1/2">
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs sm:text-sm shadow-[0_8px_24px_rgba(0,0,0,0.08)] backdrop-blur-md ${
              banner.type === "success"
                ? "border-emerald-200 bg-emerald-50/95 text-emerald-800"
                : "border-red-200 bg-red-50/95 text-red-800"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {banner.type === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
              )}
              <span className="leading-snug">{banner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="shrink-0 text-xs opacity-65 hover:opacity-100 cursor-pointer"
            >
              关闭
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area: Left Sticky TOC Tree (>= xl) + Adaptive Center Blocks + Right Floating Report */}
      <div
        className={`px-5 py-6 transition-[padding] duration-200 lg:pl-6 ${
          reportOpen ? "lg:pr-[396px]" : "lg:pr-6"
        }`}
      >
        <div className="flex items-start gap-5">
          {/* Wide-screen (>= xl) Left Sticky Quick TOC Tree */}
          <WorkbenchTocSidebar
            sections={toc.sections}
            activeId={toc.activeId}
            onSelect={toc.scrollToNode}
          />

          <div className="min-w-0 flex-1 space-y-7">
            {/* Basic Info Card with Local Upload & Global Clipboard Paste */}
            <section
              id="section-basic"
              className="scroll-mt-[176px] xl:scroll-mt-[132px] rounded-2xl border border-[#E5E7EB] bg-white p-6 sm:p-7"
            >
            <div className="flex flex-col gap-6 sm:flex-row">
              <div className="flex flex-col items-center gap-2 sm:w-40 shrink-0">
                <div className="relative group">
                  <ProductThumbnail
                    src={form.imageUrl}
                    alt={form.name || "参考图预览"}
                    className="h-32 w-32"
                  />
                  {uploadingImage && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 rounded-xl bg-white/85 backdrop-blur-[1px]">
                      <Loader2 className="h-5 w-5 animate-spin text-[#111827]" />
                      <span className="text-[10px] font-medium text-[#374151]">
                        上传中...
                      </span>
                    </div>
                  )}
                </div>

                <input
                  ref={imageUploadRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={handleLocalImageSelect}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => imageUploadRef.current?.click()}
                  disabled={uploadingImage}
                  className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1.5 text-[11px] font-medium text-[#374151] hover:bg-[#F3F4F6] hover:text-[#111827] transition cursor-pointer disabled:opacity-50"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  <span>上传本地图片</span>
                </button>

                <span className="inline-flex items-center gap-1 text-[10.5px] text-[#9CA3AF] text-center leading-tight">
                  <ClipboardPaste className="h-3 w-3 shrink-0" />
                  支持 Cmd+V 贴图
                </span>
              </div>

              <div className="flex-1 space-y-5">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                      产品名称 *
                    </label>
                    <input
                      type="text"
                      value={form.name}
                      onChange={(e) => updateField("name", e.target.value)}
                      placeholder="例如：750ml 不锈钢真空运动水壶"
                      className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-sm font-medium text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[#374151]">
                      <Link2 className="h-3.5 w-3.5 text-[#9CA3AF]" />
                      参考图片链接（也可点击左侧上传或直接粘贴截图）
                    </label>
                    <input
                      type="text"
                      value={form.imageUrl}
                      onChange={(e) => updateField("imageUrl", e.target.value)}
                      placeholder="粘贴图片链接 https://..."
                      className="w-full rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-2.5 text-sm text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                      目标站点
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {(["UK", "DE", "UK_DE"] as TargetSite[]).map((site) => {
                        const active = form.targetSite === site;
                        return (
                          <button
                            key={site}
                            type="button"
                            onClick={() => updateField("targetSite", site)}
                            className={`rounded-xl border px-2.5 py-2 text-xs font-medium transition cursor-pointer ${
                              active
                                ? "border-[#111827] bg-[#111827] text-white"
                                : "border-[#E5E7EB] bg-white text-[#4B5563] hover:bg-[#F9FAFB]"
                            }`}
                          >
                            {site === "UK_DE"
                              ? "英德双站"
                              : TARGET_SITE_LABELS[site].split(" ")[0]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                      当前状态
                    </label>
                    <CustomSelect<ResearchStatus>
                      ariaLabel="当前状态"
                      fullWidth
                      value={form.status}
                      onChange={(nextStatus) =>
                        updateField("status", nextStatus)
                      }
                      options={(
                        [
                          { value: "RESEARCHING", dotClassName: "bg-[#0071E3]" },
                          { value: "SAMPLED", dotClassName: "bg-amber-500" },
                          { value: "APPROVED", dotClassName: "bg-emerald-500" },
                          { value: "REJECTED", dotClassName: "bg-[#9CA3AF]" },
                        ] as { value: ResearchStatus; dotClassName: string }[]
                      ).map((item) => ({
                        value: item.value,
                        label: STATUS_LABELS[item.value],
                        dotClassName: item.dotClassName,
                      }))}
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Block A: Off-site Analysis */}
          <BlockOffSite
            researchId={recordId}
            form={form}
            onChange={updateField}
            onApplyTrendDataset={(patch, msg) =>
              handlePatchAndPersist(patch, msg)
            }
            onApplyOffsiteSignals={(patch, msg, alreadyPersisted) => {
              setForm((prev) => {
                const next = { ...prev, ...patch };
                formRef.current = next;
                return next;
              });
              if (!alreadyPersisted && recordId) {
                handlePatchAndPersist(patch, msg);
              } else {
                setAutoSyncLabel(msg || "站外信号已自动更新并同步数据库");
                router.refresh();
                setTimeout(() => {
                  setAutoSyncLabel((prev) =>
                    prev === (msg || "站外信号已自动更新并同步数据库")
                      ? null
                      : prev
                  );
                }, 3500);
              }
            }}
          />

          {/* Block B: On-site Competitor Analysis + Site-Isolated Tabs + VOC AI Packaging/Compliance Panel */}
          <BlockOnSite
            researchId={recordId}
            form={form}
            evaluation={evaluation}
            pushedSiteSignal={pushedSiteSignal}
            refreshing={refreshingCompetitors}
            onRefreshCompetitors={handleManualRefreshCompetitors}
            onChangeField={updateField}
            onAppliedVocResult={(patch, msg) => {
              setForm((prev) => {
                const next = { ...prev, ...patch };
                formRef.current = next;
                return next;
              });
              setAutoSyncLabel(msg);
              router.refresh();
              setTimeout(() => {
                setAutoSyncLabel((prev) => (prev === msg ? null : prev));
              }, 3500);
            }}
            onChangeCompetitors={handleCompetitorsChange}
            onSnapshotsUpdated={(nextSnapshots: CompetitorSnapshotLike[]) => {
              setForm((prev) => {
                const next = { ...prev, snapshots: nextSnapshots };
                formRef.current = next;
                return next;
              });
            }}
          />

          {/* Block C: Deterministic Profit Stress Matrix + FBA Threshold + Sea Freight Gate + Live Rates */}
          <BlockProfit
            form={form}
            onsite={evaluation.onsite}
            profit={evaluation.profit}
            seaFreight={evaluation.seaFreight}
            quantDecision={evaluation.quantDecision}
            initialRateSyncNote={rateSyncNote}
            onChange={updateField}
          />

            {/* Block D: UK/DE Smart Compliance Self-Check Wizard */}
            <BlockCompliance form={form} onChange={updateField} />
          </div>
        </div>
      </div>

      {/* Right Fixed Floating Collapsible Evaluation Report */}
      <EvaluationPanel
        evaluation={evaluation}
        status={form.status}
        linkedSku={linkedSku}
        linkedProductId={linkedProductId}
        approving={approving}
        open={reportOpen}
        onToggleOpen={() => setReportOpen((prev) => !prev)}
        onApprove={handleApprove}
      />

      {/* Approve & Create Local SKU Modal */}
      {approveModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 px-4 backdrop-blur-[2px]"
          onClick={() => !approving && setApproveModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold tracking-tight text-[#111827]">
              确认立项 · 同步至商品与包材中心及运营工作台
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[#6B7280]">
              系统将零重复录入自动继承：尺寸重量、1688 货源链接与采购价、预估包材 BOM、国内自包装改款建议、区分法定/AI建议的英德合规初筛清单、目标旺季首日与供应商交期（自动进入运营工作台海运排期看板）及 VOC 差评样本。
            </p>

            <form onSubmit={handleConfirmApproveModal} className="mt-4 space-y-4">
              <div>
                <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#374151]">
                  <span>初始本地 SKU 编码（留空自动生成）</span>
                  <span className="text-[11px] font-normal text-[#9CA3AF]">
                    创建后不可修改
                  </span>
                </label>
                <input
                  type="text"
                  value={approveSkuInput}
                  onChange={(e) =>
                    setApproveSkuInput(e.target.value.toUpperCase())
                  }
                  placeholder="例如：HOME-001"
                  className="w-full rounded-xl border border-gray-200 bg-[#F9FAFB] px-3.5 py-2.5 font-mono text-sm font-semibold uppercase text-[#111827] placeholder:font-sans placeholder:font-normal placeholder:text-[#9CA3AF] focus:border-[#111827] focus:bg-white focus:outline-none"
                />
              </div>

              {approveModalError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {approveModalError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={approving}
                  onClick={() => setApproveModalOpen(false)}
                  className="rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6] transition cursor-pointer disabled:opacity-50"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={approving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071E3] px-4 py-2 text-xs font-medium text-white hover:bg-[#0077ED] transition cursor-pointer disabled:opacity-60"
                >
                  {approving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{approving ? "正在立项入库..." : "确认立项并入库"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
