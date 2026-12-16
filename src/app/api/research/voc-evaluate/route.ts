import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { invokeConfiguredAiJson } from "@/lib/ai-forecast";
import { buildStatutoryCompliancePrecheck } from "@/lib/erp-rules-engine";
import type {
  AiPackagingAdviceItem,
  CompliancePrecheckItem,
} from "@/lib/evaluation";

export const dynamic = "force-dynamic";

interface SelectionVocAiOutput {
  marketEvaluation?: string;
  packagingInnovations?: Array<{
    title?: string;
    action?: string;
    bomSuggestion?: string;
    estimatedCostRmb?: number;
  }>;
  aiComplianceSuggestions?: Array<{
    marketplace?: string;
    title?: string;
    reason?: string;
  }>;
}

function splitReviewLines(rawText: string): string[] {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) return [];
  const blocks = trimmed
    .split(/\n{2,}|^-{3,}$/m)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4);
  if (blocks.length > 1) return blocks.slice(0, 35);
  return trimmed
    .split(/\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 4)
    .slice(0, 35);
}

function buildDeterministicFallback(params: {
  name: string;
  targetSite: string;
  reviewLines: string[];
  competitorCount: number;
  avgRating: number;
  top3MonopolyPct: number;
}): {
  marketEvaluation: string;
  packagingInnovations: AiPackagingAdviceItem[];
  aiComplianceSuggestions: CompliancePrecheckItem[];
} {
  const joined = params.reviewLines.join(" ").toLowerCase();
  const hasDamage =
    /broken|damage|crack|dent|smash|scratch|leak|bent|kaputt|beschädigt|defekt|zerbrochen|undicht|破损|裂|碎|压扁|漏水|划痕/.test(
      joined
    );
  const hasMissing =
    /missing|incomplete|without|screw|lid|fehlt|unvollständig|缺失|少配件|缺件|漏发/.test(
      joined
    );
  const hasManual =
    /instruction|manual|guide|unclear|confusing|anleitung|deutsch|说明书|看不懂|没德语|安装/.test(
      joined
    );
  const hasSize =
    /size|small|large|tight|loose|fit|dimension|größe|klein|groß|passt nicht|尺寸|偏小|偏大|误差/.test(
      joined
    );

  const packagingInnovations: AiPackagingAdviceItem[] = [];
  if (hasDamage || packagingInnovations.length === 0) {
    packagingInnovations.push({
      title: "防摔抗压瓦楞飞机盒 + 双层气泡袋防护",
      action:
        "针对海运颠簸与 FBA 暴力分拣痛点，国内自包装环节采用加硬 E 坑飞机盒，内衬加厚气泡袋或珍珠棉护角，打包前抽检 60cm 六面跌落。",
      bomSuggestion: "加硬飞机盒 + 加厚气泡袋",
      estimatedCostRmb: 2.2,
      requirementType: "AI_SUGGESTED",
    });
  }
  if (hasMissing) {
    packagingInnovations.push({
      title: "配件独立自封袋 + 出货称重复核机制",
      action:
        "将螺丝、密封圈等小配件单独封装入透明自封袋并附装箱清点卡，国内装箱工位增加 ±10g 电子秤复核，彻底杜绝少件差评。",
      bomSuggestion: "PE 配件自封袋 + 配件清点卡",
      estimatedCostRmb: 0.35,
      requirementType: "AI_SUGGESTED",
    });
  }
  if (hasManual) {
    packagingInnovations.push({
      title: "英德双语大字图文快速上手卡（en-GB / de-DE）",
      action:
        "在彩盒开盖第一视角放置 157g 铜版纸英德双语图解说明卡，并附带安装步骤二维码，显著降低德国买家的退货率。",
      bomSuggestion: "A5 英德双语图文卡片",
      estimatedCostRmb: 0.45,
      requirementType: "AI_SUGGESTED",
    });
  }
  if (hasSize || packagingInnovations.length < 3) {
    packagingInnovations.push({
      title: "外盒与标签清晰标注公制 mm/cm 尺寸与适配范围",
      action:
        "在包装背面及详情页首图同步展示精确厘米/毫米规格与英德常见家用场景适配对照，减少买错尺寸导致的退货损耗。",
      bomSuggestion: "公制规格参数自粘标签",
      estimatedCostRmb: 0.15,
      requirementType: "AI_SUGGESTED",
    });
  }

  const aiComplianceSuggestions: CompliancePrecheckItem[] = [
    {
      itemCode: "AI_LOCALIZED_WARNING",
      marketplace: params.targetSite === "UK" ? "UK" : "DE",
      title: "补充德语/英语警示语、回收标（Triman/Grüner Punkt 核验）与批次号",
      reason:
        "德国站抽查对德语安全提示与包装材质编码要求严苛，建议在国内自包装贴标阶段一次性印制齐全。",
      requirementType: "AI_SUGGESTED",
    },
    {
      itemCode: "AI_PACKAGING_DROP_TEST",
      marketplace: "BOTH",
      title: "发货前留存国内自包装跌落测试与重量实测照片档案",
      reason:
        "用于应对亚马逊 FBA 破损索赔（SAFE-T/FBA 赔偿）及防止体积重抛重导致的运费跳档。",
      requirementType: "AI_SUGGESTED",
    },
  ];

  const painSummary = [
    hasDamage ? "运输破损/包装偏薄" : null,
    hasMissing ? "配件漏装缺失" : null,
    hasManual ? "缺少英德双语清晰说明" : null,
    hasSize ? "尺寸描述与实物适配偏差" : null,
  ].filter(Boolean);

  const marketEvaluation = `基于 ${params.competitorCount} 款站内竞品（均分 ${params.avgRating.toFixed(
    2
  )}★，Top 3 垄断度 ${params.top3MonopolyPct.toFixed(1)}%）及 ${
    params.reviewLines.length
  } 条 1–3 星差评样本：${
    painSummary.length > 0
      ? `竞品差评高度集中在「${painSummary.join("、")}」，通过国内自包装微创新与细节质检可低成本形成差异化口碑护城河。`
      : `建议结合竞品评分断层，在国内自包装防护、英德双语图文体验及公制规格透明化上做微创新切入。`
  }`;

  return {
    marketEvaluation,
    packagingInnovations: packagingInnovations.slice(0, 4),
    aiComplianceSuggestions,
  };
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      researchId?: string;
      name?: string;
      targetSite?: string;
      ukKeyword?: string;
      deKeyword?: string;
      attrHasBattery?: boolean;
      attrFoodOrChild?: boolean;
      attrHasBrandOrDesign?: boolean;
      rawReviewsText?: string;
      competitorCount?: number;
      avgRating?: number;
      top3MonopolyPct?: number;
      ukMarginPct?: number;
      deMarginPct?: number;
    };

    const researchId = String(body.researchId || "").trim() || null;
    const name = String(body.name || "").trim() || "未命名选品";
    const targetSite = String(body.targetSite || "UK_DE").toUpperCase();
    const rawReviewsText = String(body.rawReviewsText || "").trim();

    // Load Chrome Extension pushed reviews tied to this researchId (if any)
    const extReviews = researchId
      ? await prisma.vocReview.findMany({
          where: { researchId },
          orderBy: { createdAt: "desc" },
          take: 30,
        })
      : [];

    const manualLines = splitReviewLines(rawReviewsText);
    const combinedReviews = [
      ...extReviews.map(
        (r) =>
          `[${r.marketplace} ${r.rating}★${r.asin ? ` ${r.asin}` : ""}] ${
            r.title ? `${r.title} - ` : ""
          }${r.content}`
      ),
      ...manualLines,
    ]
      .slice(0, 15)
      .map((l) => l.slice(0, 110));

    // 1. Deterministic STATUTORY compliance checklist (SKILL.md §3 — NEVER delegated solely to LLM)
    const statutoryChecklist: CompliancePrecheckItem[] =
      buildStatutoryCompliancePrecheck({
        targetSite,
        attrHasBattery: Boolean(body.attrHasBattery),
        attrFoodOrChild: Boolean(body.attrFoodOrChild),
        attrHasBrandOrDesign: Boolean(body.attrHasBrandOrDesign),
      });

    // 2. Upgraded AI Prompt: Market Evaluation + Domestic Self-Packaging Micro-Innovations + AI Compliance Hints
    const compCount = Number(body.competitorCount) || 0;
    const avgRating = Number(body.avgRating) || 0;
    const top3MonopolyPct = Number(body.top3MonopolyPct) || 0;

    const prompt = `你是亚马逊英国站（UK）与德国站（DE）资深跨境选品、自包装微创新与欧洲合规顾问。
请基于以下选品档案与竞品 1–3 星差评样本，输出结构化 JSON 评估报告：

【选品信息】
- 产品名称：${name}
- 目标站点：${targetSite}
- 英国词 (en-GB)：${body.ukKeyword || "未填"}
- 德国词 (de-DE)：${body.deKeyword || "未填"}
- 物理属性：${body.attrHasBattery ? "带电/含电池；" : ""}${
      body.attrFoodOrChild ? "接触食物/皮肤/儿童；" : ""
    }${body.attrHasBrandOrDesign ? "特殊外观/品牌元素；" : "常规普货"}
- 站内竞品概况：样本 ${compCount} 款，平均评分 ${avgRating.toFixed(
      2
    )}★，Top 3 品牌垄断度 ${top3MonopolyPct.toFixed(1)}%

【竞品 1–3 星差评痛点样本（共 ${combinedReviews.length} 条）】
${
  combinedReviews.length > 0
    ? combinedReviews.map((l, i) => `${i + 1}. ${l}`).join("\n")
    : "（暂未粘贴具体差评文本，请结合该类目在亚马逊英国与德国站的典型 1–3 星退货痛点分析）"
}

【严格输出要求】
1. marketEvaluation：2–3 句精炼中文市场切入与差评痛点研判（不编造具体金额或税率）。
2. packagingInnovations：3–4 条可立即在国内打包环节落地的「国内自包装微创新建议」（具体到飞机盒/气泡袋/配件自封袋/英德双语说明卡/尺寸标识贴纸等），附带对应包材建议 bomSuggestion 及参考单件增本 estimatedCostRmb（数字）。
3. aiComplianceSuggestions：2–3 条除法定硬性法规（UKCA/CE/VerpackG/WEEE/欧英代）之外的「AI 辅助实操建议」（例如德语警示语细节、防摔测试留证、商标风险排查等），禁止冒充法定红线。

严格返回纯 JSON：
{
  "marketEvaluation": "...",
  "packagingInnovations": [
    { "title": "...", "action": "...", "bomSuggestion": "...", "estimatedCostRmb": 1.5 }
  ],
  "aiComplianceSuggestions": [
    { "marketplace": "DE", "title": "...", "reason": "..." }
  ]
}`;

    const aiRes = await invokeConfiguredAiJson<SelectionVocAiOutput>(prompt, {
      timeoutMs: 36000,
      taskProfile: "fast",
      featureName: "VOC 差评与自包装改款",
      manualTrigger: true,
    });

    const fallback = buildDeterministicFallback({
      name,
      targetSite,
      reviewLines: combinedReviews,
      competitorCount: compCount,
      avgRating,
      top3MonopolyPct,
    });

    const marketEvaluation =
      aiRes.ok && aiRes.data?.marketEvaluation?.trim()
        ? aiRes.data.marketEvaluation.trim()
        : fallback.marketEvaluation;

    const packagingInnovations: AiPackagingAdviceItem[] =
      aiRes.ok &&
      Array.isArray(aiRes.data?.packagingInnovations) &&
      aiRes.data.packagingInnovations.length > 0
        ? aiRes.data.packagingInnovations
            .filter((x) => x?.title && x?.action)
            .slice(0, 4)
            .map((x) => ({
              title: String(x.title).trim(),
              action: String(x.action).trim(),
              bomSuggestion: String(x.bomSuggestion || "").trim(),
              estimatedCostRmb:
                Number.isFinite(Number(x.estimatedCostRmb)) &&
                Number(x.estimatedCostRmb) >= 0
                  ? Math.round(Number(x.estimatedCostRmb) * 100) / 100
                  : undefined,
              requirementType: "AI_SUGGESTED" as const,
            }))
        : fallback.packagingInnovations;

    const aiSuggestions: CompliancePrecheckItem[] =
      aiRes.ok &&
      Array.isArray(aiRes.data?.aiComplianceSuggestions) &&
      aiRes.data.aiComplianceSuggestions.length > 0
        ? aiRes.data.aiComplianceSuggestions
            .filter((x) => x?.title)
            .slice(0, 4)
            .map((x, idx) => ({
              itemCode: `AI_ADVICE_${idx + 1}`,
              marketplace:
                x.marketplace === "UK" || x.marketplace === "DE"
                  ? x.marketplace
                  : "BOTH",
              title: String(x.title).trim(),
              reason: String(x.reason || "").trim(),
              requirementType: "AI_SUGGESTED" as const,
            }))
        : fallback.aiComplianceSuggestions;

    // Strictly separate STATUTORY first, followed by AI_SUGGESTED
    const compliancePrecheck: CompliancePrecheckItem[] = [
      ...statutoryChecklist,
      ...aiSuggestions,
    ];

    const painPointsText = [
      marketEvaluation,
      ...packagingInnovations.map(
        (p, idx) => `${idx + 1}. [自包装改款] ${p.title}：${p.action}`
      ),
    ].join("\n");

    // Persist directly to ProductResearch when researchId exists
    if (researchId) {
      const exists = await prisma.productResearch.findUnique({
        where: { id: researchId },
        select: { id: true },
      });
      if (exists) {
        await prisma.productResearch.update({
          where: { id: researchId },
          data: {
            vocRawReviewsText: rawReviewsText,
            aiMarketSummary: marketEvaluation,
            aiPackagingAdviceJson: JSON.stringify(packagingInnovations),
            aiCompliancePrecheckJson: JSON.stringify(compliancePrecheck),
            painPoints: painPointsText,
          },
        });
      }
    }

    const modelUsed = aiRes.ok
      ? `${aiRes.providerLabel || "AI"} · ${aiRes.model || ""}`
      : "规则引擎兜底生成（未配置 AI 或调用超时）";

    return NextResponse.json({
      ok: true,
      aiUsed: aiRes.ok,
      modelUsed,
      extensionReviewCount: extReviews.length,
      totalReviewsAnalyzed: combinedReviews.length,
      marketEvaluation,
      packagingInnovations,
      compliancePrecheck,
      painPointsText,
    });
  } catch (error) {
    console.error("POST /api/research/voc-evaluate error:", error);
    return NextResponse.json(
      { error: "生成竞品差评与自包装改款评估失败" },
      { status: 500 }
    );
  }
}
