import { spawn } from "node:child_process";
import { prisma } from "./prisma";

export const PROXY_SETTING_KEY = "HTTPS_PROXY";

const DEFAULT_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,application/json;q=0.8,*/*;q=0.7",
  "Accept-Language": "en-GB,en;q=0.9",
  "Cache-Control": "no-cache",
  Pragma: "no-cache",
  "Sec-Ch-Ua":
    '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
  "Sec-Ch-Ua-Mobile": "?0",
  "Sec-Ch-Ua-Platform": '"macOS"',
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Site": "none",
  "Sec-Fetch-User": "?1",
  "Upgrade-Insecure-Requests": "1",
};

const MAX_PROXY_BODY_BYTES = 16_000_000;
const STATUS_MARKER = "\n__ERP_CURL_STATUS__:";

let cachedDbProxy: { value: string; expiresAt: number } | null = null;

export function invalidateProxyCache(): void {
  cachedDbProxy = null;
}

/**
 * Normalize user-entered proxy string (e.g., "127.0.0.1:7890" -> "http://127.0.0.1:7890").
 * Supports HTTP, HTTPS, and SOCKS5 proxies cleanly.
 */
export function normalizeProxyUrl(raw: string): {
  url: string;
  error?: string;
} {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return { url: "" };

  const withScheme = /^(https?|socks5h?|socks4a?):\/\//i.test(trimmed)
    ? trimmed
    : `http://${trimmed}`;

  try {
    const parsed = new URL(withScheme);
    if (!parsed.hostname) {
      return { url: "", error: "代理地址格式无效，示例：http://127.0.0.1:7890" };
    }
    const authPart =
      parsed.username || parsed.password
        ? `${parsed.username}${parsed.password ? `:${parsed.password}` : ""}@`
        : "";
    const portPart = parsed.port ? `:${parsed.port}` : "";
    return { url: `${parsed.protocol}//${authPart}${parsed.hostname}${portPart}` };
  } catch {
    return { url: "", error: "代理地址格式无效，示例：http://127.0.0.1:7890" };
  }
}

function getEnvProxyUrl(): string {
  return (
    process.env.HTTPS_PROXY?.trim() ||
    process.env.https_proxy?.trim() ||
    process.env.HTTP_PROXY?.trim() ||
    process.env.http_proxy?.trim() ||
    process.env.ALL_PROXY?.trim() ||
    process.env.all_proxy?.trim() ||
    ""
  );
}

/**
 * Synchronous check returning last-cached DB proxy or process env proxy.
 */
export function getConfiguredProxyUrl(): string {
  if (cachedDbProxy && cachedDbProxy.expiresAt > Date.now() && cachedDbProxy.value) {
    return cachedDbProxy.value;
  }
  return getEnvProxyUrl();
}

/**
 * Resolve effective local proxy URL from SQLite AppSetting (`HTTPS_PROXY`) first,
 * falling back to environment variables (`HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY`).
 */
export async function resolveEffectiveProxyUrl(): Promise<{
  url: string;
  source: "db" | "env" | "none";
}> {
  if (cachedDbProxy && cachedDbProxy.expiresAt > Date.now()) {
    if (cachedDbProxy.value) {
      return { url: cachedDbProxy.value, source: "db" };
    }
    const envUrl = getEnvProxyUrl();
    return envUrl ? { url: envUrl, source: "env" } : { url: "", source: "none" };
  }

  try {
    const row = await prisma.appSetting.findUnique({
      where: { key: PROXY_SETTING_KEY },
    });
    const dbVal = row?.value?.trim() || "";
    cachedDbProxy = { value: dbVal, expiresAt: Date.now() + 2000 };
    if (dbVal) {
      return { url: dbVal, source: "db" };
    }
  } catch {
    // Ignore DB read errors and fall back to env
  }

  const envUrl = getEnvProxyUrl();
  return envUrl ? { url: envUrl, source: "env" } : { url: "", source: "none" };
}

/**
 * Execute a proxied HTTP/HTTPS request via native curl binary (no shell, safe argv array,
 * body piped via stdin) — reliably handles HTTP/2, TLS 1.3, HTTP CONNECT, and SOCKS5 on macOS.
 */
function runCurlViaProxy(params: {
  targetUrl: string;
  method: "GET" | "POST";
  headers: Record<string, string>;
  proxyUrl: string;
  bodyStr?: string;
  timeoutMs: number;
}): Promise<{ ok: boolean; status: number; text: string; error?: string }> {
  const { targetUrl, method, headers, proxyUrl, bodyStr, timeoutMs } = params;
  const maxTimeSec = Math.max(3, Math.ceil(timeoutMs / 1000));

  const args: string[] = [
    "-sS",
    "-L",
    "--max-redirs",
    "3",
    "--connect-timeout",
    String(Math.min(8, maxTimeSec)),
    "--max-time",
    String(maxTimeSec),
    "-x",
    proxyUrl,
    "-X",
    method,
    "-w",
    `${STATUS_MARKER}%{http_code}`,
  ];

  for (const [k, v] of Object.entries(headers)) {
    if (!k || v === undefined || v === null) continue;
    args.push("-H", `${k}: ${v}`);
  }

  if (method === "POST" && bodyStr !== undefined) {
    args.push("--data-binary", "@-");
  }

  args.push(targetUrl);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: {
      ok: boolean;
      status: number;
      text: string;
      error?: string;
    }) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    const child = spawn("curl", args, {
      stdio: ["pipe", "pipe", "pipe"],
    });

    const outChunks: Buffer[] = [];
    let outBytes = 0;
    const errChunks: Buffer[] = [];

    const guardTimer = setTimeout(() => {
      child.kill("SIGKILL");
      finish({ ok: false, status: 0, text: "", error: "proxy_timeout" });
    }, timeoutMs + 2500);

    child.stdout.on("data", (chunk: Buffer) => {
      if (outBytes < MAX_PROXY_BODY_BYTES) {
        outChunks.push(chunk);
        outBytes += chunk.length;
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      if (errChunks.length < 16) errChunks.push(chunk);
    });

    child.on("error", (err) => {
      clearTimeout(guardTimer);
      finish({ ok: false, status: 0, text: "", error: err.message });
    });

    child.on("close", (code) => {
      clearTimeout(guardTimer);
      const rawOut = Buffer.concat(outChunks).toString("utf8");
      const rawErr = Buffer.concat(errChunks).toString("utf8").trim();

      const markerIdx = rawOut.lastIndexOf(STATUS_MARKER);
      if (markerIdx >= 0) {
        const body = rawOut.slice(0, markerIdx);
        const statusStr = rawOut.slice(markerIdx + STATUS_MARKER.length).trim();
        const status = Number.parseInt(statusStr, 10) || 0;
        if (status > 0) {
          finish({
            ok: status >= 200 && status < 300,
            status,
            text: body,
          });
          return;
        }
      }

      const errHint =
        rawErr ||
        (code === 28
          ? "proxy_timeout"
          : code === 7
          ? "ECONNREFUSED (代理端口未监听)"
          : `curl_exit_${code}`);
      finish({
        ok: false,
        status: 0,
        text: "",
        error: errHint,
      });
    });

    if (method === "POST" && bodyStr !== undefined) {
      child.stdin.write(bodyStr, "utf8");
    }
    child.stdin.end();
  });
}

/**
 * Fetch remote URL text/JSON with complete desktop Chrome headers and optional
 * HTTPS_PROXY / HTTP_PROXY / SOCKS5 tunneling.
 */
export async function fetchTextWithOptionalProxy(
  targetUrl: string,
  extraHeaders: Record<string, string> = {},
  timeoutMs = 7000
): Promise<{ ok: boolean; status: number; text: string; error?: string }> {
  const { url: proxyUrlStr } = await resolveEffectiveProxyUrl();
  const headers = { ...DEFAULT_HEADERS, ...extraHeaders };

  const tryDirectFetch = async (directTimeoutMs: number) => {
    try {
      const res = await fetch(targetUrl, {
        method: "GET",
        headers,
        redirect: "follow",
        signal: AbortSignal.timeout(directTimeoutMs),
      });
      const text = await res.text();
      return { ok: res.ok, status: res.status, text };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        text: "",
        error: err instanceof Error ? err.message : "network_error",
      };
    }
  };

  if (!proxyUrlStr) {
    return tryDirectFetch(timeoutMs);
  }

  const proxied = await runCurlViaProxy({
    targetUrl,
    method: "GET",
    headers,
    proxyUrl: proxyUrlStr,
    timeoutMs,
  });

  // If the local proxy timed out, dropped TLS, or refused connection (status === 0),
  // gracefully retry direct connection so globally reachable endpoints (Amazon suggest,
  // exchange rates, etc.) stay fast and resilient even when a VPN node stalls.
  if (!proxied.ok && proxied.status === 0) {
    const direct = await tryDirectFetch(Math.min(timeoutMs, 5000));
    if (direct.ok || direct.status > 0) {
      return direct;
    }
  }

  return proxied;
}

/**
 * POST JSON payload with optional proxy tunneling (reads SQLite AppSetting first, then env).
 */
export async function postJsonWithOptionalProxy(
  targetUrl: string,
  payload: unknown,
  extraHeaders: Record<string, string> = {},
  timeoutMs = 25000,
  proxyOverride?: string
): Promise<{
  ok: boolean;
  status: number;
  text: string;
  proxyUsed: boolean;
  error?: string;
}> {
  const resolvedProxy =
    proxyOverride !== undefined
      ? { url: proxyOverride }
      : await resolveEffectiveProxyUrl();
  const proxyUrlStr = resolvedProxy.url;
  const bodyStr = JSON.stringify(payload);
  const headers: Record<string, string> = {
    "User-Agent": DEFAULT_HEADERS["User-Agent"],
    Accept: "application/json",
    "Content-Type": "application/json",
    ...extraHeaders,
  };

  if (!proxyUrlStr) {
    try {
      const res = await fetch(targetUrl, {
        method: "POST",
        headers,
        body: bodyStr,
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      return { ok: res.ok, status: res.status, text, proxyUsed: false };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        text: "",
        proxyUsed: false,
        error: err instanceof Error ? err.message : "network_error",
      };
    }
  }

  const res = await runCurlViaProxy({
    targetUrl,
    method: "POST",
    headers,
    proxyUrl: proxyUrlStr,
    bodyStr,
    timeoutMs,
  });
  return { ...res, proxyUsed: true };
}

/**
 * Fetch binary payload (e.g. PNG/JPEG image stream) with optional proxy tunneling.
 */
export async function fetchBinaryWithOptionalProxy(
  targetUrl: string,
  extraHeaders: Record<string, string> = {},
  timeoutMs = 40000
): Promise<{
  ok: boolean;
  status: number;
  buffer: Buffer;
  contentType: string;
  proxyUsed: boolean;
  error?: string;
}> {
  const { url: proxyUrlStr } = await resolveEffectiveProxyUrl();
  const headers: Record<string, string> = {
    "User-Agent": DEFAULT_HEADERS["User-Agent"],
    Accept: "image/png,image/jpeg,image/webp,image/*,*/*;q=0.8",
    ...extraHeaders,
  };

  if (!proxyUrlStr) {
    try {
      const res = await fetch(targetUrl, {
        method: "GET",
        headers,
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
      const arr = await res.arrayBuffer();
      return {
        ok: res.ok,
        status: res.status,
        buffer: Buffer.from(arr),
        contentType: res.headers.get("content-type") || "image/png",
        proxyUsed: false,
      };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        buffer: Buffer.alloc(0),
        contentType: "",
        proxyUsed: false,
        error: err instanceof Error ? err.message : "network_error",
      };
    }
  }

  const maxTimeSec = Math.max(5, Math.ceil(timeoutMs / 1000));
  const markerBuf = Buffer.from(STATUS_MARKER, "utf8");
  const args: string[] = [
    "-sS",
    "-L",
    "--max-redirs",
    "5",
    "--connect-timeout",
    String(Math.min(10, maxTimeSec)),
    "--max-time",
    String(maxTimeSec),
    "-x",
    proxyUrlStr,
    "-w",
    `${STATUS_MARKER}%{http_code}|%{content_type}`,
  ];
  for (const [k, v] of Object.entries(headers)) {
    args.push("-H", `${k}: ${v}`);
  }
  args.push(targetUrl);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: {
      ok: boolean;
      status: number;
      buffer: Buffer;
      contentType: string;
      proxyUsed: boolean;
      error?: string;
    }) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const child = spawn("curl", args, { stdio: ["ignore", "pipe", "pipe"] });
    const outChunks: Buffer[] = [];
    let outBytes = 0;
    const errChunks: Buffer[] = [];

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish({
        ok: false,
        status: 0,
        buffer: Buffer.alloc(0),
        contentType: "",
        proxyUsed: true,
        error: "proxy_timeout",
      });
    }, timeoutMs + 2500);

    child.stdout.on("data", (chunk: Buffer) => {
      if (outBytes < MAX_PROXY_BODY_BYTES) {
        outChunks.push(chunk);
        outBytes += chunk.length;
      }
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (errChunks.length < 16) errChunks.push(chunk);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      finish({
        ok: false,
        status: 0,
        buffer: Buffer.alloc(0),
        contentType: "",
        proxyUsed: true,
        error: err.message,
      });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const rawBuf = Buffer.concat(outChunks);
      const idx = rawBuf.lastIndexOf(markerBuf);
      if (idx >= 0) {
        const bodyBuf = rawBuf.subarray(0, idx);
        const metaStr = rawBuf
          .subarray(idx + markerBuf.length)
          .toString("utf8")
          .trim();
        const [statusPart, ctPart] = metaStr.split("|");
        const status = Number.parseInt(statusPart || "0", 10) || 0;
        finish({
          ok: status >= 200 && status < 300,
          status,
          buffer: bodyBuf,
          contentType: (ctPart || "image/png").trim(),
          proxyUsed: true,
        });
        return;
      }
      finish({
        ok: false,
        status: 0,
        buffer: Buffer.alloc(0),
        contentType: "",
        proxyUsed: true,
        error: Buffer.concat(errChunks).toString("utf8").trim() || `curl_exit_${code}`,
      });
    });
  });
}
