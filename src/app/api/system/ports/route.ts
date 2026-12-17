import { NextResponse } from "next/server";
import {
  getLocalScrapersConfig,
  probeLocalScraperHealth,
} from "@/lib/local-scrapers";

export const dynamic = "force-dynamic";

function extractPort(urlStr: string, fallbackPort: number): number {
  try {
    const u = new URL(urlStr);
    if (u.port) return Number(u.port);
    return u.protocol === "https:" ? 443 : 80;
  } catch {
    return fallbackPort;
  }
}

export async function GET() {
  try {
    const cfg = await getLocalScrapersConfig();
    const [amazonProbe, googleProbe, tiktokProbe] = await Promise.all([
      probeLocalScraperHealth("amazon", cfg.amazonUrl),
      probeLocalScraperHealth("google", cfg.googleUrl),
      probeLocalScraperHealth("tiktok", cfg.tiktokUrl),
    ]);

    const appPort = Number(process.env.PORT || 3000);
    const amazonPort = extractPort(cfg.amazonUrl, 8001);
    const googlePort = extractPort(cfg.googleUrl, 8002);
    const tiktokPort = extractPort(cfg.tiktokUrl, 8003);

    return NextResponse.json({
      checkedAt: new Date().toISOString(),
      ports: [
        {
          id: "nextjs",
          name: "欧跨 ERP 主服务 (Next.js)",
          port: appPort,
          url: `http://localhost:${appPort}`,
          online: true,
          latencyMs: 1,
          statusText: "运行中",
          launchCommand: "npm run dev",
        },
        {
          id: "amazon",
          name: "Amazon 英德开源采集 (omkarcloud/amazon-scraper)",
          port: amazonPort,
          url: cfg.amazonUrl,
          online: amazonProbe.ok,
          latencyMs: amazonProbe.latencyMs,
          statusText: amazonProbe.ok ? "在线就绪" : "未启动",
          detail: amazonProbe.message,
          launchCommand:
            "docker run -p 8001:8000 ghcr.io/omkarcloud/amazon-scraper:latest",
        },
        {
          id: "google",
          name: "Google 趋势与购物开源服务 (omkarcloud/google-scraper)",
          port: googlePort,
          url: cfg.googleUrl,
          online: googleProbe.ok,
          latencyMs: googleProbe.latencyMs,
          statusText: googleProbe.ok ? "在线就绪" : "未启动",
          detail: googleProbe.message,
          launchCommand:
            "docker run -p 8002:8000 ghcr.io/omkarcloud/google-scraper:latest",
        },
        {
          id: "tiktok",
          name: "TikTok 本地解析服务（可选 · 仅手动触发）",
          port: tiktokPort,
          url: cfg.tiktokUrl,
          online: tiktokProbe.ok,
          latencyMs: tiktokProbe.latencyMs,
          statusText: tiktokProbe.ok
            ? "在线就绪"
            : cfg.tiktokEnabled
            ? "未启动（已开启开关）"
            : "可选未启动（支持 oEmbed 兜底）",
          detail: tiktokProbe.message,
          launchCommand:
            "docker run -p 8003:80 evil0ctal/douyin_tiktok_download_api:latest",
        },
      ],
    });
  } catch (error) {
    console.error("GET /api/system/ports error:", error);
    return NextResponse.json(
      { error: "本地端口健康检查异常" },
      { status: 500 }
    );
  }
}
