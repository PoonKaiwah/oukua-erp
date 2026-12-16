import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { invokeConfiguredAiJson } from "@/lib/ai-forecast";
import { compressSamplesForAiPrompt } from "@/lib/ai-guard";
import type { BundleAnalysisPayload, BundleSchemeItem } from "@/lib/evaluation";

export const dynamic = "force-dynamic";

function buildDeterministicBundleFallback(params: {
  productName: string;
  ukKeyword: string;
  deKeyword: string;
  reviewsSample: string[];
}): BundleAnalysisPayload {
  const hay = `${params.productName} ${params.ukKeyword} ${params.deKeyword}`.toLowerCase();
  const isSealOrWindow = /draught|seal|strip|dichtung|window|door|门缝|密封|窗/.test(hay);
  const isKitchenOrBottle = /bottle|flask|kitchen|cup|lunch|水壶|厨房|餐/.test(hay);
  const isLightOrElec = /light|lamp|led|usb|灯|感应/.test(hay);

  const scheme1: BundleSchemeItem = isSealOrWindow
    ? {
        id: "bundle-1",
        schemeTitle: "防比价省心安装套装（主品 + 除胶铲 + 酒精清洁片）",
        targetPainPoint: "解决老胶难清理、表面油灰导致粘贴不牢脱落差评",
        accessories: [
          { name: "塑料防刮除胶铲（含替换刀片）", specNote: "清除旧胶不伤门框漆面", unitCostRmb: 1.4, quantityPerUnit: 1 },
          { name: "75% 无纺布助粘酒精清洁片", specNote: "10片装独立铝箔袋", unitCostRmb: 0.9, quantityPerUnit: 1 },
        ],
        addedCostRmb: 2.3,
        estimatedUkPriceUpliftGbp: 2.5,
        estimatedDePriceUpliftEur: 3.0,
        positioningCopy: "一站式免购辅助工具，开箱直接清理并一次贴牢，彻底摆脱纯条状公模低价内卷。",
      }
    : isKitchenOrBottle
    ? {
        id: "bundle-1",
        schemeTitle: "长效洁净防漏套装（主品 + 硅胶杯刷 + 替换防漏密封圈）",
        targetPainPoint: "解决瓶底难清洗异味与硅胶圈老化漏水高频 1–3 星差评",
        accessories: [
          { name: "长柄软硅胶防刮清洗刷", specNote: "食品级耐高温刷头", unitCostRmb: 2.2, quantityPerUnit: 1 },
          { name: "备用食品级硅胶密封圈（2个装）", specNote: "独立 OPP 袋标注 Replacement", unitCostRmb: 0.8, quantityPerUnit: 1 },
        ],
        addedCostRmb: 3.0,
        estimatedUkPriceUpliftGbp: 3.0,
        estimatedDePriceUpliftEur: 3.5,
        positioningCopy: "主品+易损密封圈+清洗刷组合，强化德国买家看重的“耐用可维护”价值感。",
      }
    : isLightOrElec
    ? {
        id: "bundle-1",
        schemeTitle: "免伤墙升级安装套装（主品 + 3M 加厚引磁片 + 备用充电短线）",
        targetPainPoint: "解决胶贴不牢掉落与多根灯具轮流充电不便痛点",
        accessories: [
          { name: "3M VHB 加厚备用引磁片（4片装）", specNote: "增强木质/瓷砖墙面附着力", unitCostRmb: 1.3, quantityPerUnit: 1 },
          { name: "一拖三 USB-C 同步编织充电线", specNote: "一次充满多只感应灯", unitCostRmb: 2.8, quantityPerUnit: 1 },
        ],
        addedCostRmb: 4.1,
        estimatedUkPriceUpliftGbp: 3.5,
        estimatedDePriceUpliftEur: 4.0,
        positioningCopy: "解决多只套装充电麻烦的隐性痛点，直击同款公模做不到的场景组合溢价。",
      }
    : {
        id: "bundle-1",
        schemeTitle: "高频易损配件增值套装（主品 + 备用消耗件 + 收纳袋）",
        targetPainPoint: "针对竞品差评中的配件易损、收纳散乱及缺少安装辅助工具",
        accessories: [
          { name: "高频易损替换小配件（2件备用）", specNote: "1688 独立小袋分装随盒附赠", unitCostRmb: 1.8, quantityPerUnit: 1 },
          { name: "加厚防尘无纺布/磨砂收纳袋", specNote: "提升礼赠与居家收纳质感", unitCostRmb: 1.1, quantityPerUnit: 1 },
        ],
        addedCostRmb: 2.9,
        estimatedUkPriceUpliftGbp: 2.5,
        estimatedDePriceUpliftEur: 3.0,
        positioningCopy: "用 ¥2.9 低成本配件实现差异化多件组合，切断买家直接同款比价路径。",
      };

  const scheme2: BundleSchemeItem = {
    id: "bundle-2",
    schemeTitle: "英德本土化零差评礼盒套装（主品 + 精印英德图文安装卡 + 防损缓冲内托）",
    targetPainPoint: "解决德国站高频“无德语说明/不会安装/运输压坏彩盒” 1–3 星差评",
    accessories: [
      { name: "英德双语大字图文安装卡片（含二维码视频）", specNote: "300g 铜版纸双面彩色印刷", unitCostRmb: 0.45, quantityPerUnit: 1 },
      { name: "加厚防潮保护内袋 + 边角缓冲护垫", specNote: "降低 FBA 暴力分拣导致退货率", unitCostRmb: 0.95, quantityPerUnit: 1 },
    ],
    addedCostRmb: 1.4,
    estimatedUkPriceUpliftGbp: 1.5,
    estimatedDePriceUpliftEur: 2.0,
    positioningCopy: "不到 ¥1.5 的本土化说明书与防护投入，显著压低德国站 10% 退货损耗并拉高星级。",
  };

  return {
    painCategories: [
      {
        category: "尺寸/安装适配偏差与缺少辅助工具",
        shareHint: "约 34%",
        evidence:
          params.reviewsSample[0]?.slice(0, 90) ||
          "买家常因安装前清洁不到位或缺少匹配小工具导致使用体验打折。",
        sourcing1688Fix:
          "1688 拿货后自包装内置清晰厘米/英寸对照卡及低成本安装小配件（如除胶片/酒精片/备用垫片）。",
      },
      {
        category: "缺少地道德语说明书（DE 站高发差评）",
        shareHint: "约 26%",
        evidence:
          params.reviewsSample[1]?.slice(0, 90) ||
          "德国买家对仅附带英文或机翻德语说明书极为敏感，极易直接给 1–2 星并退货。",
        sourcing1688Fix:
          "国内手工打包时放入 300g 铜版纸英德双语图文快速上手卡（约 ¥0.45/张）。",
      },
      {
        category: "核心小配件易损/易丢失",
        shareHint: "约 22%",
        evidence:
          "单个易损卡扣、密封圈或固定件损坏会导致整套商品报废差评。",
        sourcing1688Fix:
          "在 1688 同源配件厂单独采购易损件，每盒多配 1–2 个备用件并在主图醒目标注 Spare Parts Included。",
      },
      {
        category: "外包装单薄导致 FBA 物流破损",
        shareHint: "约 18%",
        evidence:
          "单层薄盒在跨海运输及亚马逊分拣中易压瘪，触发高退货率。",
        sourcing1688Fix:
          "切换特硬 E 坑飞机盒 + 内层气泡防护，并保持总尺寸不突破当前 FBA 运费档位上限。",
      },
    ],
    bundleSchemes: [scheme1, scheme2],
    analyzedAt: new Date().toISOString(),
    model: "builtin-voc-bundle",
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      researchId?: string;
      productName?: string;
      ukKeyword?: string;
      deKeyword?: string;
      extraReviewsText?: string;
    };

    const researchId = String(body?.researchId || "").trim();
    const record = researchId
      ? await prisma.productResearch.findUnique({
          where: { id: researchId },
          include: {
            competitors: { orderBy: { monthlySales: "desc" }, take: 15 },
            vocReviews: { orderBy: { createdAt: "desc" }, take: 30 },
          },
        })
      : null;

    const productName = String(body?.productName || record?.name || "").trim();
    const ukKeyword = String(body?.ukKeyword || record?.ukKeyword || "").trim();
    const deKeyword = String(body?.deKeyword || record?.deKeyword || "").trim();

    // Gather all 1–3 star critical reviews from Competitor.criticalReviewsJson, VocReview, and manual text
    const reviewSnippets: string[] = [];
    const extraText = String(
      body?.extraReviewsText || record?.vocRawReviewsText || ""
    ).trim();
    if (extraText) {
      extraText
        .split(/\n+/)
        .map((l) => l.trim())
        .filter((l) => l.length >= 8)
        .slice(0, 20)
        .forEach((l) => reviewSnippets.push(l));
    }

    if (record) {
      for (const vr of record.vocReviews) {
        if (vr.rating <= 3 && vr.content) {
          reviewSnippets.push(`[${vr.marketplace} ${vr.rating}★] ${vr.title ? `${vr.title}: ` : ""}${vr.content.slice(0, 220)}`);
        }
      }
      for (const c of record.competitors) {
        try {
          const arr = JSON.parse(c.criticalReviewsJson || "[]");
          if (Array.isArray(arr)) {
            for (const line of arr.slice(0, 8)) {
              const s = String(line || "").trim();
              if (s.length >= 6) reviewSnippets.push(`[${c.site} ${c.asin}] ${s.slice(0, 220)}`);
            }
          }
        } catch {}
      }
    }

    const compressedComps = compressSamplesForAiPrompt(
      (record?.competitors || []).map((c) => ({
        title: c.title,
        price: c.price,
        currency: c.currency,
        monthlySales: c.monthlySales,
        rating: c.rating,
        reviewsCount: c.reviewsCount,
        listingDate: c.listingDate,
        painSummary: c.rating > 0 && c.rating < 4.2 ? "低星待改良" : "",
        site: c.site,
        asin: c.asin,
      })),
      { maxSamples: 15, maxChars: 1300 }
    );

    const dedupedReviews = Array.from(new Set(reviewSnippets))
      .slice(0, 15)
      .map((r) => r.slice(0, 110));

    const prompt = `你是亚马逊英德站产品开发与自包装防比价 Bundle 专家。
课题:${productName || ukKeyword || deKeyword} | UK词:${ukKeyword || "-"} | DE词:${deKeyword || "-"}
精简竞品(${compressedComps.selectedCount}条):
${compressedComps.linesText}
1-3星差评(${dedupedReviews.length}条):
${dedupedReviews.length > 0 ? dedupedReviews.map((r, i) => `${i + 1}. ${r}`).join("\n") : "（无原始差评，按该品类英德高发痛点推演）"}

任务: 1)归纳3-4类痛点及1688改款方案; 2)设计2套「主品+1~2低成本小配件」防比价Bundle套装。
严格返回纯 JSON:
{
  "painCategories": [{ "category": "痛点", "shareHint": "约35%", "evidence": "依据", "sourcing1688Fix": "1688改款或配件动作" }],
  "bundleSchemes": [{
    "id": "bundle-1",
    "schemeTitle": "防比价组合套装名",
    "targetPainPoint": "直击痛点",
    "accessories": [{ "name": "配件名", "specNote": "规格", "unitCostRmb": 1.5, "quantityPerUnit": 1 }],
    "addedCostRmb": 2.4,
    "estimatedUkPriceUpliftGbp": 2.5,
    "estimatedDePriceUpliftEur": 3.0,
    "positioningCopy": "防比价提转化逻辑"
  }]
}`;

    const aiRes = await invokeConfiguredAiJson<BundleAnalysisPayload>(prompt, {
      timeoutMs: 50000,
      taskProfile: "deep",
      featureName: "差评拆解与防比价套装",
      manualTrigger: true,
    });

    let result: BundleAnalysisPayload;
    let notice = "";

    if (
      aiRes.ok &&
      aiRes.data &&
      Array.isArray(aiRes.data.bundleSchemes) &&
      aiRes.data.bundleSchemes.length > 0
    ) {
      result = {
        painCategories: Array.isArray(aiRes.data.painCategories)
          ? aiRes.data.painCategories.slice(0, 5)
          : [],
        bundleSchemes: aiRes.data.bundleSchemes.slice(0, 2).map((s, idx) => {
          const accs = Array.isArray(s.accessories)
            ? s.accessories.map((a) => ({
                name: String(a.name || "配套小配件").trim(),
                specNote: String(a.specNote || "").trim(),
                unitCostRmb: Math.max(0, Number(a.unitCostRmb) || 1),
                quantityPerUnit: Math.max(1, Number(a.quantityPerUnit) || 1),
              }))
            : [];
          const computedAdded =
            Math.round(
              accs.reduce((sum, a) => sum + a.unitCostRmb * a.quantityPerUnit, 0) * 100
            ) / 100;
          return {
            id: s.id || `bundle-${idx + 1}`,
            schemeTitle: String(s.schemeTitle || `防比价组合方案 ${idx + 1}`).trim(),
            targetPainPoint: String(s.targetPainPoint || "").trim(),
            accessories: accs,
            addedCostRmb: computedAdded > 0 ? computedAdded : Math.max(0, Number(s.addedCostRmb) || 2),
            estimatedUkPriceUpliftGbp: Math.max(0.5, Number(s.estimatedUkPriceUpliftGbp) || 2),
            estimatedDePriceUpliftEur: Math.max(0.5, Number(s.estimatedDePriceUpliftEur) || 2.5),
            positioningCopy: String(s.positioningCopy || "").trim(),
          };
        }),
        analyzedAt: new Date().toISOString(),
        model: aiRes.model || "gemini-4-neon",
      };
      notice = `已由 ${result.model} 完成 ${dedupedReviews.length} 条差评痛点拆解并生成 ${result.bundleSchemes.length} 套防比价 Bundle 方案。`;
    } else {
      result = buildDeterministicBundleFallback({
        productName,
        ukKeyword,
        deKeyword,
        reviewsSample: dedupedReviews,
      });
      notice = aiRes.error
        ? `AI 接口暂不可用（${aiRes.error}），已基于英德品类差评规则库生成 2 套可落地的防比价 Bundle 方案。`
        : "已基于英德品类差评规则库生成 2 套防比价 Bundle 方案。";
    }

    if (record) {
      await prisma.productResearch.update({
        where: { id: record.id },
        data: {
          aiBundleSchemesJson: JSON.stringify(result),
        },
      });
    }

    return NextResponse.json({
      ok: true,
      reviewCountUsed: dedupedReviews.length,
      notice,
      data: result,
    });
  } catch (error) {
    console.error("POST /api/research/bundle-analyze error:", error);
    return NextResponse.json(
      { error: "分析竞品差评与生成防比价 Bundle 方案失败，请稍后重试。" },
      { status: 500 }
    );
  }
}
