"use client";

import { useCallback, useEffect, useState } from "react";
import {
  X,
  KeyRound,
  Check,
  Loader2,
  Trash2,
  Store,
  Sparkles,
  Globe,
  Wifi,
  RefreshCw,
  Server,
  Copy,
  ShieldCheck,
} from "lucide-react";
import {
  AI_PROVIDER_PRESETS,
  type AiConfigSummary,
  type AiProviderId,
} from "@/lib/ai-config";

export interface AiGuardClientStatus {
  dateKey: string;
  todayCount: number;
  costSafeLock: boolean;
  lastCallFeature?: string;
  lastCallModel?: string;
  lastCallAt?: string;
}

export interface SettingsStatus {
  localScrapers?: {
    enabled: boolean;
    amazonUrl: string;
    googleUrl: string;
    tiktokEnabled?: boolean;
    tiktokUrl?: string;
  };
  spApi: {
    configured: boolean;
    source: "db" | "env" | "none";
    maskedClientId: string;
    maskedClientSecret: string;
    maskedRefreshToken: string;
  };
  ai: AiConfigSummary;
  aiGuard?: AiGuardClientStatus;
  proxy?: {
    configured: boolean;
    url: string;
    source: "db" | "env" | "none";
  };
}

interface PortHealthItem {
  id: string;
  name: string;
  port: number;
  url: string;
  online: boolean;
  latencyMs: number;
  statusText: string;
  detail?: string;
  launchCommand: string;
}

interface Props {
  open: boolean;
  status: SettingsStatus;
  onClose: () => void;
  onSaved: (nextStatus: SettingsStatus) => void;
}

const AI_PROVIDER_LIST: AiProviderId[] = ["gemini", "openai", "custom"];

const PROXY_PORT_PRESETS: Array<{ label: string; url: string }> = [
  { label: "Clash 7890", url: "http://127.0.0.1:7890" },
  { label: "Clash Verge 7897", url: "http://127.0.0.1:7897" },
  { label: "Surge 6152", url: "http://127.0.0.1:6152" },
  { label: "V2Ray 1087", url: "http://127.0.0.1:1087" },
];

export function ApiSettingsModal({ open, status, onClose, onSaved }: Props) {
  const [spClientId, setSpClientId] = useState("");
  const [spClientSecret, setSpClientSecret] = useState("");
  const [spRefreshToken, setSpRefreshToken] = useState("");

  // Zero-Cost Local Open-Source Scrapers + Live Port Health
  const [localScrapersEnabled, setLocalScrapersEnabled] = useState(true);
  const [localAmazonUrl, setLocalAmazonUrl] = useState("http://localhost:8001");
  const [localGoogleUrl, setLocalGoogleUrl] = useState("http://localhost:8002");
  const [localTiktokEnabled, setLocalTiktokEnabled] = useState(false);
  const [localTiktokUrl, setLocalTiktokUrl] = useState("http://localhost:8003");
  const [savingLocalScrapers, setSavingLocalScrapers] = useState(false);
  const [ports, setPorts] = useState<PortHealthItem[]>([]);
  const [checkingPorts, setCheckingPorts] = useState(false);
  const [copiedCmdId, setCopiedCmdId] = useState<string | null>(null);

  // Local HTTP Proxy state
  const [proxyInput, setProxyInput] = useState("");
  const [savingProxy, setSavingProxy] = useState(false);

  // AI Engine state (AQ. + AIza direct native endpoint, default gemini-4-hydrogen)
  const [aiProvider, setAiProvider] = useState<AiProviderId>("gemini");
  const [aiApiKey, setAiApiKey] = useState("");
  const [aiBaseUrl, setAiBaseUrl] = useState("");
  const [aiModel, setAiModel] = useState("gemini-4-hydrogen");
  const [syncedTextModels, setSyncedTextModels] = useState<string[] | null>(
    null
  );
  const [syncingModels, setSyncingModels] = useState(false);

  const [savingAi, setSavingAi] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [savingSp, setSavingSp] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const checkPortsHealth = useCallback(async () => {
    setCheckingPorts(true);
    try {
      const res = await fetch("/api/system/ports", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { ports?: PortHealthItem[] };
        setPorts(Array.isArray(data.ports) ? data.ports : []);
      }
    } catch {
      // Ignore transient check failure
    } finally {
      setCheckingPorts(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setLocalScrapersEnabled(status.localScrapers?.enabled ?? true);
      setLocalAmazonUrl(
        status.localScrapers?.amazonUrl || "http://localhost:8001"
      );
      setLocalGoogleUrl(
        status.localScrapers?.googleUrl || "http://localhost:8002"
      );
      setLocalTiktokEnabled(status.localScrapers?.tiktokEnabled ?? false);
      setLocalTiktokUrl(
        status.localScrapers?.tiktokUrl || "http://localhost:8003"
      );
      setSpClientId("");
      setSpClientSecret("");
      setSpRefreshToken("");
      setProxyInput(status.proxy?.url || "");
      const initProvider = status.ai?.provider || "gemini";
      const preset = AI_PROVIDER_PRESETS[initProvider];
      setAiProvider(initProvider);
      setAiApiKey("");
      setAiBaseUrl(status.ai?.baseUrl || preset.defaultBaseUrl);
      setAiModel(status.ai?.model || preset.defaultModel);
      setFeedback(null);
      void checkPortsHealth();
    }
  }, [open, status.ai, status.proxy, status.localScrapers, checkPortsHealth]);

  if (!open) return null;

  const activePreset = AI_PROVIDER_PRESETS[aiProvider];
  const modelOptions =
    aiProvider === "gemini" && syncedTextModels
      ? syncedTextModels
      : activePreset.modelPresets;

  const handleProviderChange = (nextProvider: AiProviderId) => {
    setAiProvider(nextProvider);
    const preset = AI_PROVIDER_PRESETS[nextProvider];
    setAiModel(preset.defaultModel);
    setAiBaseUrl(preset.defaultBaseUrl);
  };

  const handleCopyCommand = async (id: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmdId(id);
      setTimeout(() => setCopiedCmdId(null), 2000);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleSyncLatestModels = async () => {
    setSyncingModels(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/settings/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          aiApiKey: aiApiKey.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        httpStatus?: number;
        textModels?: string[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setFeedback({
          type: "error",
          text: data.error || `同步最新模型列表失败（HTTP ${data.httpStatus ?? res.status}）`,
        });
        return;
      }
      if (Array.isArray(data.textModels) && data.textModels.length > 0) {
        setSyncedTextModels(data.textModels);
      }
      setFeedback({
        type: "success",
        text: `已同步最新 Gemini 4 可用模型：${(data.textModels || []).join("、")}（默认锁定低成本 gemini-4-hydrogen）。`,
      });
    } catch {
      setFeedback({
        type: "error",
        text: "请求 /api/settings/models 异常，请检查网络或代理设置。",
      });
    } finally {
      setSyncingModels(false);
    }
  };

  const persistSettings = async (
    payload: Record<string, unknown>,
    successMsg: string
  ) => {
    setFeedback(null);
    const res = await fetch("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      setFeedback({ type: "error", text: data.error || "保存失败" });
      return false;
    }
    onSaved(data as SettingsStatus);
    window.dispatchEvent(new CustomEvent("erp-settings-updated", { detail: data }));
    setFeedback({ type: "success", text: successMsg });
    return true;
  };

  const handleSaveLocalScrapers = async () => {
    setSavingLocalScrapers(true);
    try {
      const ok = await persistSettings(
        {
          localScrapersEnabled,
          localAmazonUrl: localAmazonUrl.trim() || "http://localhost:8001",
          localGoogleUrl: localGoogleUrl.trim() || "http://localhost:8002",
          localTiktokEnabled,
          localTiktokUrl: localTiktokUrl.trim() || "http://localhost:8003",
        },
        "本地开源采集服务地址已保存，正在刷新端口状态..."
      );
      if (ok) {
        await checkPortsHealth();
      }
    } catch {
      setFeedback({ type: "error", text: "保存本地开源采集配置失败" });
    } finally {
      setSavingLocalScrapers(false);
    }
  };

  const handleSaveProxy = async () => {
    setSavingProxy(true);
    try {
      await persistSettings(
        { proxyUrl: proxyInput.trim() },
        proxyInput.trim()
          ? `已保存本地网络代理（${proxyInput.trim()}），所有 Gemini / Google RSS / 翻译接口立即生效。`
          : "已清除本地代理配置，恢复直连模式。"
      );
    } catch {
      setFeedback({ type: "error", text: "网络异常，保存代理配置失败" });
    } finally {
      setSavingProxy(false);
    }
  };

  const handleClearProxy = async () => {
    setSavingProxy(true);
    try {
      const ok = await persistSettings(
        { clearProxy: true },
        "已清除本地网络代理配置。"
      );
      if (ok) setProxyInput("");
    } catch {
      setFeedback({ type: "error", text: "清除代理配置失败" });
    } finally {
      setSavingProxy(false);
    }
  };

  const handleSaveAi = async () => {
    if (!aiApiKey.trim() && !status.ai?.configured) {
      setFeedback({
        type: "error",
        text: "请先输入对应 AI 服务商的 API Key（支持新版 AQ. 与 AIza 开头密钥）再保存。",
      });
      return;
    }
    setSavingAi(true);
    try {
      const ok = await persistSettings(
        {
          aiProvider,
          aiApiKey: aiApiKey.trim() || undefined,
          aiBaseUrl: activePreset.needsBaseUrl ? aiBaseUrl.trim() : "",
          aiModel: aiModel.trim() || activePreset.defaultModel,
        },
        `已保存 ${activePreset.label} 配置（当前默认模型：${
          aiModel.trim() || activePreset.defaultModel
        }，仅在手动点击「✨ 消耗 AI 分析」时触发）。`
      );
      if (ok) setAiApiKey("");
    } catch {
      setFeedback({ type: "error", text: "网络异常，保存 AI 配置失败" });
    } finally {
      setSavingAi(false);
    }
  };

  const handleTestAi = async () => {
    if (!aiApiKey.trim() && !status.ai?.configured) {
      setFeedback({
        type: "error",
        text: "请先输入 API Key（支持新版 AQ. 开头密钥）后再测试连通性。",
      });
      return;
    }
    setTestingAi(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/settings/test-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          aiProvider,
          aiApiKey: aiApiKey.trim() || undefined,
          aiBaseUrl: activePreset.needsBaseUrl ? aiBaseUrl.trim() : "",
          aiModel: aiModel.trim() || activePreset.defaultModel,
          proxyUrl: proxyInput.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        httpStatus?: number;
        message?: string;
        detail?: string;
      };
      const statusBadge =
        typeof data.httpStatus === "number" && data.httpStatus > 0
          ? `[HTTP ${data.httpStatus}] `
          : data.httpStatus === 0
          ? "[网络层超时/拒绝] "
          : "";
      setFeedback({
        type: data.ok ? "success" : "error",
        text: `${statusBadge}${data.message || (data.ok ? "连接成功！" : "连接失败")}${
          !data.ok && data.detail && !String(data.message || "").includes(data.detail.slice(0, 24))
            ? `（接口原文：${data.detail}）`
            : ""
        }`,
      });
    } catch {
      setFeedback({
        type: "error",
        text: "测试请求发送失败，请确认本地 Next.js 服务正在运行。",
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handleClearAi = async () => {
    setSavingAi(true);
    try {
      const ok = await persistSettings(
        { clearAi: true },
        "已清除本地保存的 AI API 配置。"
      );
      if (ok) {
        setAiApiKey("");
        setAiProvider("gemini");
        setAiModel("gemini-4-hydrogen");
        setAiBaseUrl("");
      }
    } catch {
      setFeedback({ type: "error", text: "清除 AI 配置失败" });
    } finally {
      setSavingAi(false);
    }
  };

  const handleSaveSp = async () => {
    if (!spClientId.trim() || !spClientSecret.trim() || !spRefreshToken.trim()) {
      setFeedback({
        type: "error",
        text: "请完整填写 Client ID、Client Secret 和 Refresh Token 后再保存。",
      });
      return;
    }
    setSavingSp(true);
    try {
      const ok = await persistSettings(
        {
          spClientId: spClientId.trim(),
          spClientSecret: spClientSecret.trim(),
          spRefreshToken: spRefreshToken.trim(),
        },
        "Amazon SP-API 凭证已保存至本地 SQLite。"
      );
      if (ok) {
        setSpClientId("");
        setSpClientSecret("");
        setSpRefreshToken("");
      }
    } catch {
      setFeedback({ type: "error", text: "保存 SP-API 凭证失败" });
    } finally {
      setSavingSp(false);
    }
  };

  const handleClearSp = async () => {
    setSavingSp(true);
    try {
      await persistSettings({ clearSpApi: true }, "已清除本地保存的 SP-API 凭证。");
    } catch {
      setFeedback({ type: "error", text: "清除 SP-API 凭证失败" });
    } finally {
      setSavingSp(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/25 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F3F4F6] text-[#111827]">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#111827]">
                API 与零成本开源服务设置
              </h3>
              <p className="text-xs text-[#6B7280]">
                全面切换零成本开源与免 Key 接口（已彻底移除 SearchApi 付费依赖）；所有密钥仅存于本地 SQLite
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#9CA3AF] hover:bg-[#F3F4F6] hover:text-[#111827] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {/* 1. Local Port Health Monitor (3000 / 8001 / 8002) & Zero-Cost Open-Source Scrapers */}
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/30 p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Server className="h-4 w-4 text-emerald-700" />
                <span className="text-sm font-semibold text-[#111827]">
                  本地端口健康检查 &amp; 开源采集服务（免 Key · 0 成本）
                </span>
              </div>
              <button
                type="button"
                onClick={() => void checkPortsHealth()}
                disabled={checkingPorts}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-medium text-[#374151] hover:bg-[#F9FAFB] cursor-pointer disabled:opacity-50"
              >
                {checkingPorts ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RefreshCw className="h-3 w-3" />
                )}
                <span>重新检测端口</span>
              </button>
            </div>

            {/* Live Port Cards (3000 / 8001 / 8002) */}
            <div className="space-y-2">
              {ports.map((p) => (
                <div
                  key={p.id}
                  className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          p.online ? "bg-emerald-500" : "bg-red-500"
                        }`}
                      />
                      <span className="font-medium text-[#111827] truncate">
                        {p.name}
                      </span>
                      <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 font-mono text-[10.5px] text-[#374151] tabular-nums">
                        :{p.port}
                      </span>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10.5px] font-medium tabular-nums ${
                        p.online
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-red-50 text-red-700"
                      }`}
                    >
                      {p.online ? `🟢 ${p.statusText} (${p.latencyMs}ms)` : `🔴 ${p.statusText}`}
                    </span>
                  </div>
                  {!p.online && p.id !== "nextjs" && (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1.5">
                      <code className="truncate font-mono text-[10.5px] text-[#374151]">
                        {p.launchCommand}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopyCommand(p.id, p.launchCommand)}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-[#E5E7EB] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer"
                      >
                        {copiedCmdId === p.id ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-600" />
                            <span>已复制</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span>复制启动命令</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#374151]">
                  本地 Amazon 开源服务地址（8001）
                </label>
                <input
                  type="text"
                  value={localAmazonUrl}
                  onChange={(e) => setLocalAmazonUrl(e.target.value)}
                  placeholder="http://localhost:8001"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 font-mono text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#374151]">
                  本地 Google 开源服务地址（8002）
                </label>
                <input
                  type="text"
                  value={localGoogleUrl}
                  onChange={(e) => setLocalGoogleUrl(e.target.value)}
                  placeholder="http://localhost:8002"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 font-mono text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2 rounded-lg border border-[#E5E7EB] bg-white p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#374151] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={localTiktokEnabled}
                      onChange={(e) => setLocalTiktokEnabled(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-[#D1D5DB] text-[#111827]"
                    />
                    <span>启用本地 TikTok 解析服务（8003 · 可选，仅手动触发，不自动爬取）</span>
                  </label>
                  <span className="text-[10.5px] text-[#6B7280]">
                    未启动时单条链接自动走官方 oEmbed
                  </span>
                </div>
                <input
                  type="text"
                  value={localTiktokUrl}
                  onChange={(e) => setLocalTiktokUrl(e.target.value)}
                  placeholder="http://localhost:8003（对接 Douyin_TikTok_Download_API / TikTok-Api）"
                  className="w-full rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-1.5 font-mono text-xs text-[#111827] focus:border-[#111827] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-[#374151] cursor-pointer">
                <input
                  type="checkbox"
                  checked={localScrapersEnabled}
                  onChange={(e) => setLocalScrapersEnabled(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-[#D1D5DB] text-[#111827]"
                />
                <span>启用本地开源采集端口（同时保留官方免 Key RSS / 联想词 / 免费翻译 / Chrome 插件）</span>
              </label>
              <button
                type="button"
                onClick={() => void handleSaveLocalScrapers()}
                disabled={savingLocalScrapers}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#111827] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#374151] cursor-pointer disabled:opacity-50"
              >
                {savingLocalScrapers && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>保存端口配置</span>
              </button>
            </div>
          </div>

          {/* 2. Local Network Proxy Configuration */}
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-[#111827]" />
                <span className="text-sm font-semibold text-[#111827]">
                  本地网络代理配置（HTTPS_PROXY）
                </span>
              </div>
              {status.proxy?.configured ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                  <Check className="h-3 w-3" />
                  已启用：{status.proxy.url}
                </span>
              ) : (
                <span className="text-[11px] text-[#6B7280]">
                  未配置（直连模式）
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-[#6B7280]">常用端口：</span>
              {PROXY_PORT_PRESETS.map((preset) => (
                <button
                  key={preset.url}
                  type="button"
                  onClick={() => setProxyInput(preset.url)}
                  className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium transition cursor-pointer ${
                    proxyInput.trim() === preset.url
                      ? "border-[#111827] bg-[#111827] text-white"
                      : "border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F3F4F6]"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={proxyInput}
                onChange={(e) => setProxyInput(e.target.value)}
                placeholder="例如：http://127.0.0.1:7890"
                className="flex-1 rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 font-mono text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
              />
              {status.proxy?.configured && (
                <button
                  type="button"
                  onClick={() => void handleClearProxy()}
                  disabled={savingProxy}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs font-medium text-[#6B7280] hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleSaveProxy()}
                disabled={savingProxy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#374151] cursor-pointer disabled:opacity-50"
              >
                {savingProxy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>保存代理</span>
              </button>
            </div>
          </div>

          {/* 3. AI Engine Configuration (AQ. Direct Native Endpoint + Default gemini-4-hydrogen) */}
          <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#0071E3]" />
                <span className="text-sm font-semibold text-[#111827]">
                  AI 深度分析引擎（仅手动按钮触发）
                </span>
              </div>
              {status.ai?.configured ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                  <Check className="h-3 w-3" />
                  {status.ai.providerLabel} · {status.ai.model}（{status.ai.maskedApiKey}）
                </span>
              ) : (
                <span className="text-[11px] text-[#6B7280]">未配置</span>
              )}
            </div>

            <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3 py-2 text-[11px] text-[#4B5563] flex items-start gap-2">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 mt-0.5" />
              <span>
                高频翻译、热词联想、RSS、汇率均已彻底脱离 Gemini 走零成本接口。Gemini 仅在您手动点击「✨ 消耗 AI 分析」按钮时触发，默认使用免费层友好且单价最低的{" "}
                <strong className="text-[#111827]">gemini-4-hydrogen</strong>。
              </span>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#374151]">
                AI 服务商（Provider）
              </label>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                {AI_PROVIDER_LIST.map((provId) => {
                  const p = AI_PROVIDER_PRESETS[provId];
                  const selected = aiProvider === provId;
                  return (
                    <button
                      key={provId}
                      type="button"
                      onClick={() => handleProviderChange(provId)}
                      className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition cursor-pointer ${
                        selected
                          ? "border-[#111827] bg-[#111827] text-white"
                          : "border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F3F4F6]"
                      }`}
                    >
                      {p.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#374151]">
                API Key（完整支持新版 <code className="font-mono">AQ.</code> 与{" "}
                <code className="font-mono">AIza</code> 密钥，直连 Google 原生端点）
              </label>
              <input
                type="password"
                value={aiApiKey}
                onChange={(e) => setAiApiKey(e.target.value)}
                placeholder={
                  status.ai?.configured && status.ai.provider === aiProvider
                    ? `已保存 ${status.ai.maskedApiKey}（留空则保持原密钥不变）`
                    : activePreset.keyPlaceholder
                }
                className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 font-mono text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
              />
            </div>

            {activePreset.needsBaseUrl && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[#374151]">
                  接口地址（Base URL）
                </label>
                <input
                  type="text"
                  value={aiBaseUrl}
                  onChange={(e) => setAiBaseUrl(e.target.value)}
                  placeholder={activePreset.defaultBaseUrl}
                  className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-2 font-mono text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-medium text-[#374151]">
                  深度分析模型（默认锁定 <code className="font-mono">gemini-4-hydrogen</code>）
                </label>
                {aiProvider === "gemini" && (
                  <button
                    type="button"
                    onClick={() => void handleSyncLatestModels()}
                    disabled={syncingModels}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2 py-0.5 text-[11px] font-medium text-[#374151] hover:bg-[#F3F4F6] cursor-pointer disabled:opacity-50"
                  >
                    {syncingModels ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3 w-3" />
                    )}
                    <span>同步可用模型</span>
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {modelOptions.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setAiModel(m)}
                    className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-medium transition cursor-pointer ${
                      aiModel === m
                        ? "border-[#111827] bg-[#111827] text-white"
                        : "border-[#E5E7EB] bg-white text-[#374151] hover:bg-[#F3F4F6]"
                    }`}
                  >
                    {m}
                    {m === "gemini-4-hydrogen" ? " (推荐免费层)" : m === "gemini-4-neon" || m === "gemini-4-carbon" ? " (高配)" : ""}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={aiModel}
                onChange={(e) => setAiModel(e.target.value)}
                placeholder={activePreset.defaultModel}
                className="w-full rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 font-mono text-xs text-[#111827] focus:border-[#111827] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleTestAi()}
                  disabled={testingAi || savingAi}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-medium text-[#111827] hover:bg-[#F3F4F6] cursor-pointer disabled:opacity-50"
                >
                  {testingAi ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wifi className="h-3.5 w-3.5 text-[#0071E3]" />
                  )}
                  <span>{testingAi ? "测试直连中..." : "测试连通性（返回 HTTP 状态码）"}</span>
                </button>
                {status.ai?.configured && (
                  <button
                    type="button"
                    onClick={() => void handleClearAi()}
                    disabled={savingAi}
                    className="inline-flex items-center gap-1 rounded-xl border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-medium text-[#6B7280] hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>清除</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => void handleSaveAi()}
                disabled={savingAi}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#111827] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#374151] cursor-pointer disabled:opacity-50"
              >
                {savingAi && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>保存 AI 配置</span>
              </button>
            </div>
          </div>

          {/* 4. Amazon SP-API (Optional post-registration) */}
          <details className="rounded-xl border border-[#E5E7EB] bg-[#F9FAFB] p-4">
            <summary className="flex cursor-pointer items-center justify-between text-xs font-semibold text-[#374151]">
              <span className="inline-flex items-center gap-2">
                <Store className="h-4 w-4 text-[#6B7280]" />
                Amazon SP-API 卖家凭证（后续下店后可选配置）
              </span>
              <span className="text-[11px] font-normal text-[#6B7280]">
                {status.spApi.configured ? "已配置" : "未下店无需填写"}
              </span>
            </summary>
            <div className="mt-3 space-y-2.5">
              <input
                type="text"
                value={spClientId}
                onChange={(e) => setSpClientId(e.target.value)}
                placeholder={status.spApi.maskedClientId || "LWA Client ID"}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 font-mono text-xs"
              />
              <input
                type="password"
                value={spClientSecret}
                onChange={(e) => setSpClientSecret(e.target.value)}
                placeholder={status.spApi.maskedClientSecret || "LWA Client Secret"}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 font-mono text-xs"
              />
              <input
                type="password"
                value={spRefreshToken}
                onChange={(e) => setSpRefreshToken(e.target.value)}
                placeholder={status.spApi.maskedRefreshToken || "SP-API Refresh Token"}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 font-mono text-xs"
              />
              <div className="flex justify-end gap-2">
                {status.spApi.configured && (
                  <button
                    type="button"
                    onClick={() => void handleClearSp()}
                    disabled={savingSp}
                    className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs text-[#6B7280] hover:text-red-600 cursor-pointer"
                  >
                    清除凭证
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSaveSp()}
                  disabled={savingSp}
                  className="rounded-lg bg-[#111827] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#374151] cursor-pointer disabled:opacity-50"
                >
                  保存 SP-API
                </button>
              </div>
            </div>
          </details>

          {feedback && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed ${
                feedback.type === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-red-200 bg-red-50 text-red-700"
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
