import { NextRequest, NextResponse } from "next/server";
import { fetchTextWithOptionalProxy } from "@/lib/proxy-fetch";
import { translateBatchServer } from "@/lib/translate-server";
import {
  fetchLocalTikTokHashtag,
  fetchLocalTikTokVideo,
  type LocalTikTokVideoPayload,
} from "@/lib/local-scrapers";
import {
  buildSignalHotKeywords,
  classifyNicheCategory,
} from "@/lib/blue-ocean-signals-server";
import type { BlueOceanSignalItem } from "@/lib/blue-ocean-signals";

export const dynamic = "force-dynamic";

/**
 * TikTok 手动解析接口（STRICTLY POST-only on-demand manual trigger;
 * NEVER called by homepage auto-refresh or 12h scheduled fetch).
 */

function formatDateTime(ms = Date.now()): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(Math.max(0, Math.round(n)));
}

function extractHashtags(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const matches = String(text || "").match(/#([A-Za-z0-9ÄÖÜäöüß_]+)/g) || [];
  for (const m of matches) {
    const clean = m.slice(1).trim();
    if (clean.length < 2) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 12) break;
  }
  return out;
}

const GENERIC_TIKTOK_TAGS = new Set([
  "fyp",
  "foryou",
  "foryoupage",
  "viral",
  "trending",
  "tiktok",
  "tiktokmademebuyit",
  "amazonfinds",
  "amazonukfinds",
  "amazonmusthaves",
  "cleaningtok",
  "tiktokshop",
  "uk",
  "de",
  "deutschland",
  "werbung",
  "ad",
]);

function extractProductPhraseFromTikTok(title: string, hashtags: string[]): string {
  const withoutTags = title
    .replace(/#[A-Za-z0-9ÄÖÜäöüß_]+/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[|!?🔥⚡✅❌🏆👉👇💡★☆✨🎵]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const words = withoutTags
    .split(" ")
    .filter((w) => w.length >= 2 && !/^(the|and|for|this|that|with|you|your|my|der|die|das|und|mit|für)$/i.test(w));

  if (words.length >= 2) {
    return words.slice(0, 4).join(" ").slice(0, 42);
  }

  const usefulTag = hashtags.find((t) => !GENERIC_TIKTOK_TAGS.has(t.toLowerCase()));
  if (usefulTag) {
    return usefulTag
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/_/g, " ")
      .trim()
      .slice(0, 42);
  }

  return withoutTags.slice(0, 42);
}

function buildTikTokSignalItem(params: {
  id: string;
  url: string;
  title: string;
  author: string;
  site: "UK" | "DE";
  hashtags: string[];
  thumbnailUrl?: string;
  playCount?: number;
  diggCount?: number;
  commentCount?: number;
  createdAtMs?: number;
  sourceLabel: string;
}): BlueOceanSignalItem {
  const nowMs = Date.now();
  const publishedAtMs = params.createdAtMs || nowMs;
  const tagText = params.hashtags.map((t) => `#${t}`).join(" ");
  const niche = classifyNicheCategory(`${params.title} ${tagText}`);
  const hint = extractProductPhraseFromTikTok(params.title, params.hashtags);

  const usefulTagTerms = params.hashtags
    .filter((t) => !GENERIC_TIKTOK_TAGS.has(t.toLowerCase()))
    .map((t) =>
      t
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/_/g, " ")
        .trim()
    )
    .slice(0, 3);

  const hotKeywords = buildSignalHotKeywords({
    title: params.title,
    summary: tagText,
    site: params.site,
    ukHint: params.site === "UK" ? hint : usefulTagTerms[0] || "",
    deHint: params.site === "DE" ? hint : "",
    amazonPreview: usefulTagTerms,
    niche,
  });

  const plays = params.playCount || 0;
  const likes = params.diggCount || 0;
  const comments = params.commentCount || 0;

  let demandBadge = `🎵 @${params.author}`;
  if (plays > 0 && likes > 0) {
    demandBadge = `▶ ${formatCompactCount(plays)} · ♥ ${formatCompactCount(likes)}`;
  } else if (plays > 0) {
    demandBadge = `▶ ${formatCompactCount(plays)} 播放`;
  } else if (params.hashtags.length > 0) {
    demandBadge = `🎵 提取 ${params.hashtags.length} 个标签 · @${params.author}`;
  }

  const engagementBonus =
    plays > 0 ? Math.min(14, Math.round(Math.log10(plays + 10) * 2.5)) : 6;
  const score = Math.min(94, Math.max(76, 76 + engagementBonus));

  const metricSummary =
    plays > 0 || likes > 0 || comments > 0
      ? `播放 ${formatCompactCount(plays)} · 点赞 ${formatCompactCount(
          likes
        )} · 评论 ${formatCompactCount(comments)}。`
      : "已通过 TikTok 官方公开 oEmbed 接口免 Key 解析视频文案与标签。";

  const hashPreview =
    params.hashtags.length > 0
      ? `标签：${params.hashtags.slice(0, 6).map((t) => `#${t}`).join(" ")}`
      : "未检测到 #hashtag 标签";

  return {
    id: `tiktok-manual-${params.id.replace(/[^a-zA-Z0-9_-]+/g, "").slice(0, 48) || nowMs}`,
    channel: "TIKTOK_MANUAL",
    channelLabel: "🎵 TikTok 手动解析",
    nicheCategory: niche,
    site: params.site,
    sourceName: `${params.sourceLabel} · @${params.author}`,
    title: params.title,
    zhTitle: "",
    summary: `${metricSummary} ${hashPreview}`,
    zhSummary: "",
    url: params.url,
    publishedAtMs,
    publishedAtLabel: formatDateTime(publishedAtMs),
    blueOceanScore: score,
    demandBadge,
    supplyGapBadge: "社媒手动解析 · 适合立刻站内交叉验证",
    metricValue: plays || likes || nowMs,
    domainCategory: "TikTok 社媒爆款线索",
    tags: [
      `@${params.author}`,
      ...params.hashtags.slice(0, 4).map((t) => `#${t}`),
    ],
    ukProbeTerm: hotKeywords.ukKeywords[0] || hint,
    deProbeTerm: hotKeywords.deKeywords[0] || hint,
    hotKeywords,
    thumbnailUrl: params.thumbnailUrl,
    authorName: params.author,
  };
}

function isValidTikTokUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    const h = u.hostname.toLowerCase();
    return h === "tiktok.com" || h.endsWith(".tiktok.com");
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      url?: string;
      hashtag?: string;
      site?: "UK" | "DE";
    };

    const rawUrl = String(body?.url || "").trim();
    const rawHashtag = String(body?.hashtag || "").trim();
    const site: "UK" | "DE" = body?.site === "DE" ? "DE" : "UK";

    if (!rawUrl && !rawHashtag) {
      return NextResponse.json(
        { ok: false, error: "请粘贴一条 TikTok 视频链接，或输入一个标签（如 CleaningTok）。" },
        { status: 400 }
      );
    }

    // Mode A: Single Video URL Parsing (Local 8003 priority -> Official TikTok oEmbed fallback)
    if (rawUrl) {
      if (!isValidTikTokUrl(rawUrl)) {
        return NextResponse.json(
          {
            ok: false,
            error: "请输入有效的 TikTok 视频链接（例如 https://www.tiktok.com/@user/video/... 或 vm.tiktok.com/...）。",
          },
          { status: 400 }
        );
      }

      let item: BlueOceanSignalItem | null = null;
      let sourceEngine: "local_8003" | "tiktok_oembed" = "tiktok_oembed";

      // 1. Try local 8003 service first if enabled & online
      const localRes = await fetchLocalTikTokVideo(rawUrl);
      if (localRes.ok && localRes.video) {
        sourceEngine = "local_8003";
        item = buildTikTokSignalItem({
          id: localRes.video.id,
          url: localRes.video.url || rawUrl,
          title: localRes.video.title,
          author: localRes.video.author,
          site,
          hashtags: localRes.video.hashtags,
          thumbnailUrl: localRes.video.thumbnailUrl,
          playCount: localRes.video.playCount,
          diggCount: localRes.video.diggCount,
          commentCount: localRes.video.commentCount,
          createdAtMs: localRes.video.createdAtMs,
          sourceLabel: "TikTok 本地解析 (8003)",
        });
      }

      // 2. Fallback to official public TikTok oEmbed API (zero-key, proxy-aware)
      if (!item) {
        const oembedUrl = `https://www.tiktok.com/oembed?url=${encodeURIComponent(
          rawUrl
        )}`;
        const oRes = await fetchTextWithOptionalProxy(
          oembedUrl,
          {
            Accept: "application/json, text/plain, */*",
            "Accept-Language": site === "DE" ? "de-DE,de;q=0.9" : "en-GB,en;q=0.9",
          },
          9000
        );

        if (!oRes.ok || !oRes.text) {
          return NextResponse.json(
            {
              ok: false,
              error: `TikTok 官方 oEmbed 解析失败（${oRes.error || `HTTP ${oRes.status}`}）。请检查本地网络代理（HTTPS_PROXY）是否开启，或确认该视频为公开状态。`,
            },
            { status: 502 }
          );
        }

        try {
          const parsed = JSON.parse(oRes.text) as {
            title?: string;
            author_name?: string;
            author_unique_id?: string;
            thumbnail_url?: string;
            embed_product_id?: string;
          };
          const title = String(parsed.title || "").replace(/\s+/g, " ").trim();
          const author = String(
            parsed.author_name || parsed.author_unique_id || "TikTok Creator"
          ).trim();
          const hashtags = extractHashtags(title);
          if (!title) {
            return NextResponse.json(
              {
                ok: false,
                error: "TikTok oEmbed 返回内容为空，请确认链接指向具体的公开视频页。",
              },
              { status: 422 }
            );
          }

          sourceEngine = "tiktok_oembed";
          item = buildTikTokSignalItem({
            id: parsed.embed_product_id || rawUrl.slice(-24),
            url: rawUrl,
            title,
            author,
            site,
            hashtags,
            thumbnailUrl: parsed.thumbnail_url || undefined,
            sourceLabel: "TikTok 官方 oEmbed (免 Key)",
          });
        } catch {
          return NextResponse.json(
            {
              ok: false,
              error: "无法解析 TikTok oEmbed 返回的 JSON 数据，请确认视频链接格式正确。",
            },
            { status: 502 }
          );
        }
      }

      // Translate title to Chinese via zero-cost batch translator
      try {
        const tr = await translateBatchServer(
          [{ text: item.title, lang: site === "DE" ? "de" : "en" }],
          { maxItems: 5 }
        );
        item.zhTitle = tr.translations[item.title] || item.title;
      } catch {
        item.zhTitle = item.title;
      }

      return NextResponse.json({
        ok: true,
        mode: "video",
        sourceEngine,
        items: [item],
        hotKeywords: item.hotKeywords,
        notice:
          sourceEngine === "local_8003"
            ? "已通过本地 8003 TikTok 服务完成手动解析，可点击右侧「AI 深度联想与站内交叉验证」。"
            : "已通过 TikTok 官方公开 oEmbed 免 Key 解析文案、作者、标签与封面，可立即进行站内交叉验证。",
      });
    }

    // Mode B: Manual Hashtag Pull (Strictly requires local 8003 service online)
    const cleanTag = rawHashtag.replace(/^#+/, "").trim();
    if (cleanTag.length < 2) {
      return NextResponse.json(
        { ok: false, error: "标签名称至少需要 2 个字符（例如 CleaningTok、amazonukfinds）。" },
        { status: 400 }
      );
    }

    const hashRes = await fetchLocalTikTokHashtag({
      hashtag: cleanTag,
      site,
      count: 8,
    });

    if (!hashRes.ok || hashRes.videos.length === 0) {
      return NextResponse.json({
        ok: false,
        mode: "hashtag",
        needsLocalService: true,
        localUrl: hashRes.localUrl,
        launchCommand:
          "docker run -p 8003:80 evil0ctal/douyin_tiktok_download_api:latest",
        error: !hashRes.enabled
          ? `手动拉取标签 #${cleanTag} 需在右上角「API 设置」中启用本地 TikTok 解析服务（${hashRes.localUrl}）。若只需解析单条 TikTok 视频，直接粘贴视频链接即可免 Key 解析。`
          : `未检测到本地 TikTok 开源服务（${hashRes.localUrl}）在线（${
              hashRes.error || "连接失败"
            }）。请先通过 Docker 启动本地 8003 服务后再拉取 #${cleanTag}，或直接粘贴单条 TikTok 视频链接免 Key 解析。`,
      });
    }

    const items: BlueOceanSignalItem[] = hashRes.videos.map(
      (v: LocalTikTokVideoPayload) =>
        buildTikTokSignalItem({
          id: v.id,
          url: v.url,
          title: v.title,
          author: v.author,
          site,
          hashtags: v.hashtags.length > 0 ? v.hashtags : [cleanTag],
          thumbnailUrl: v.thumbnailUrl,
          playCount: v.playCount,
          diggCount: v.diggCount,
          commentCount: v.commentCount,
          createdAtMs: v.createdAtMs,
          sourceLabel: `TikTok #${cleanTag} 本地解析 (8003)`,
        })
    );

    try {
      const tr = await translateBatchServer(
        items.map((it) => ({ text: it.title, lang: site === "DE" ? "de" : "en" })),
        { maxItems: 10 }
      );
      for (const it of items) {
        it.zhTitle = tr.translations[it.title] || it.title;
      }
    } catch {
      for (const it of items) it.zhTitle = it.title;
    }

    return NextResponse.json({
      ok: true,
      mode: "hashtag",
      sourceEngine: "local_8003",
      items,
      hotKeywords: items[0]?.hotKeywords,
      notice: `已手动拉取 #${cleanTag} 共 ${items.length} 条 TikTok 线索（来自本地 8003 服务），已置顶展示。`,
    });
  } catch (error) {
    console.error("POST /api/trends/tiktok-parse error:", error);
    return NextResponse.json(
      { ok: false, error: "TikTok 手动解析出现异常，请稍后重试。" },
      { status: 500 }
    );
  }
}
