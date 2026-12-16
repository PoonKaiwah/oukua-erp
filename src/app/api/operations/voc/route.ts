import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { invokeConfiguredAiJson } from "@/lib/ai-forecast";

export const dynamic = "force-dynamic";

type VocCategoryKey =
  | "DAMAGE"
  | "MISSING_PARTS"
  | "MANUAL_CONFUSION"
  | "SIZE_DEVIATION"
  | "OTHER";

interface VocAiOutput {
  classifications?: Array<{
    index?: number;
    category?: string;
    summary?: string;
  }>;
  packagingImprovements?: Array<{
    title?: string;
    action?: string;
    bomSuggestion?: string;
  }>;
  ukBullets?: string[];
  deBullets?: string[];
}

function classifyByDeterministicRules(text: string): {
  category: VocCategoryKey;
  summary: string;
} {
  const s = text.toLowerCase();
  if (
    /broken|damage|crack|dent|smash|scratch|leak|bent|kaputt|beschädigt|defekt|zerbrochen|undicht|破损|裂|碎|压扁|漏水|划痕/.test(
      s
    )
  ) {
    return { category: "DAMAGE", summary: "运输破损或包装防护不足导致外观/密封受损" };
  }
  if (
    /missing|incomplete|without|forgot|no screw|no lid|fehlt|fehlende|unvollständig|ohne|缺失|少配件|缺件|漏发/.test(
      s
    )
  ) {
    return { category: "MISSING_PARTS", summary: "出货漏装配件或缺少必要安装件" };
  }
  if (
    /instruction|manual|guide|unclear|confusing|anleitung|gebrauchsanweisung|unverständlich|nicht auf deutsch|说明书|看不懂|没德语|安装困难/.test(
      s
    )
  ) {
    return { category: "MANUAL_CONFUSION", summary: "说明书图文不清或缺少德语/英语本地化指引" };
  }
  if (
    /size|small|large|tight|loose|fit|dimension|short|größe|klein|groß|passt nicht|maße|尺寸|偏小|偏大|不合身|误差/.test(
      s
    )
  ) {
    return { category: "SIZE_DEVIATION", summary: "实物尺寸与描述存在偏差或适配规格未写明" };
  }
  return { category: "OTHER", summary: "材质手感或使用体验未达预期" };
}

function normalizeVocCategory(raw: unknown): VocCategoryKey {
  const s = String(raw || "").trim().toUpperCase();
  if (
    s === "DAMAGE" ||
    s === "MISSING_PARTS" ||
    s === "MANUAL_CONFUSION" ||
    s === "SIZE_DEVIATION"
  ) {
    return s;
  }
  return "OTHER";
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function GET(request: NextRequest) {
  try {
    const productId = request.nextUrl.searchParams.get("productId")?.trim();
    const where = productId ? { productId } : {};

    const [reviews, reports, products] = await Promise.all([
      prisma.vocReview.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 100,
        include: {
          product: { select: { id: true, localSku: true, nameCn: true } },
        },
      }),
      prisma.vocAnalysisReport.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
      prisma.product.findMany({
        orderBy: { updatedAt: "desc" },
        select: { id: true, localSku: true, nameCn: true, packagingNote: true },
      }),
    ]);

    return NextResponse.json({
      reviews,
      reports: reports.map((r) => ({
        id: r.id,
        productId: r.productId,
        marketplace: r.marketplace,
        reviewCount: r.reviewCount,
        categoryBreakdown: safeParseJson<Record<string, number>>(
          r.categoryBreakdownJson,
          {}
        ),
        packagingImprovements: safeParseJson<
          Array<{ title: string; action: string; bomSuggestion?: string }>
        >(r.packagingImprovementsJson, []),
        ukBullets: safeParseJson<string[]>(r.ukBulletsJson, []),
        deBullets: safeParseJson<string[]>(r.deBulletsJson, []),
        modelUsed: r.modelUsed,
        syncedToProductAt: r.syncedToProductAt?.toISOString() ?? null,
        createdAt: r.createdAt.toISOString(),
      })),
      products,
    });
  } catch (error) {
    console.error("GET /api/operations/voc error:", error);
    return NextResponse.json({ error: "加载 VOC 差评数据失败" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      action?: "analyze" | "sync_to_product";
      productId?: string;
      reportId?: string;
    };

    const action = body.action || "analyze";

    // -----------------------------------------------------------------------
    // Action B: One-click sync AI packaging improvements to SKU's packagingNote & painPointsNote
    // -----------------------------------------------------------------------
    if (action === "sync_to_product") {
      const reportId = String(body.reportId || "").trim();
      const targetProductId = String(body.productId || "").trim();
      if (!reportId || !targetProductId) {
        return NextResponse.json(
          { error: "请选择要同步的目标本地 SKU 与 VOC 分析报告" },
          { status: 400 }
        );
      }

      const [report, product] = await Promise.all([
        prisma.vocAnalysisReport.findUnique({ where: { id: reportId } }),
        prisma.product.findUnique({ where: { id: targetProductId } }),
      ]);
      if (!report || !product) {
        return NextResponse.json(
          { error: "未找到对应的分析报告或本地 SKU" },
          { status: 404 }
        );
      }

      const improvements = safeParseJson<
        Array<{ title: string; action: string; bomSuggestion?: string }>
      >(report.packagingImprovementsJson, []);

      const summaryLines = improvements.map(
        (imp, idx) =>
          `${idx + 1}. [AI_SUGGESTED] ${imp.title}：${imp.action}${
            imp.bomSuggestion ? `（包材建议：${imp.bomSuggestion}）` : ""
          }`
      );
      const stamp = new Date().toISOString().slice(0, 10);
      const blockText = `【VOC 自包装改款同步 ${stamp}】\n${summaryLines.join("\n")}`;

      const nextPackagingNote = product.packagingNote
        ? `${product.packagingNote}\n\n${blockText}`
        : blockText;
      const nextPainNote = product.painPointsNote
        ? `${product.painPointsNote}\n\n${blockText}`
        : blockText;

      await prisma.$transaction([
        prisma.product.update({
          where: { id: targetProductId },
          data: {
            packagingNote: nextPackagingNote,
            painPointsNote: nextPainNote,
          },
        }),
        prisma.vocAnalysisReport.update({
          where: { id: reportId },
          data: { syncedToProductAt: new Date(), productId: targetProductId },
        }),
      ]);

      return NextResponse.json({
        ok: true,
        message: `已将 ${improvements.length} 条自包装改进建议同步至本地 SKU「${product.localSku}」的包材备注与痛点档案。`,
      });
    }

    // -----------------------------------------------------------------------
    // Action A: Classify stored 1–3 star reviews & generate packaging + UK/DE bullets
    // -----------------------------------------------------------------------
    const productId = String(body.productId || "").trim() || null;
    const reviews = await prisma.vocReview.findMany({
      where: productId ? { productId } : {},
      orderBy: { createdAt: "desc" },
      take: 30,
    });

    if (reviews.length === 0) {
      return NextResponse.json(
        { error: "暂无待分析的差评记录，请先粘贴差评或通过插件推送后再分析。" },
        { status: 400 }
      );
    }

    const product = productId
      ? await prisma.product.findUnique({ where: { id: productId } })
      : null;

    const reviewLines = reviews
      .map(
        (r, i) =>
          `[${i}] (${r.marketplace} ${r.rating}★) ${r.title ? `${r.title} - ` : ""}${r.content}`
      )
      .join("\n");

    const prompt = `你是亚马逊英国站（UK）与德国站（DE）资深产品改良与自包装优化专家。
目标产品：${product ? `${product.localSku} ${product.nameCn}` : "英德跨站调研选品"}。

以下是真实收集的 ${reviews.length} 条 1–3 星买家差评：
${reviewLines}

请严格按以下要求输出纯 JSON（所有包装改进建议均作为 AI 辅助建议）：
1. 将每条差评归入以下 5 类之一：DAMAGE（运输破损）、MISSING_PARTS（配件缺失）、MANUAL_CONFUSION（说明书看不懂）、SIZE_DEVIATION（尺寸偏差）、OTHER（其他）。
2. 输出 3–4 条可落地的【国内自包装改款与质检改进建议】（具体到飞机盒厚度、气泡袋、配件清点卡、英德双语图文说明卡等）。
3. 输出英国站（en-GB）与德国站（de-DE）各 5 条直击上述差评痛点的亚马逊 Listing 五点卖点（Bullet Points）草稿。

严格返回 JSON：
{
  "classifications": [{ "index": 0, "category": "DAMAGE", "summary": "15字内归因摘要" }],
  "packagingImprovements": [{ "title": "防摔加厚内衬升级", "action": "具体国内自包装执行动作", "bomSuggestion": "对应包材耗材建议" }],
  "ukBullets": ["【TITLE】English UK bullet 1", "...共5条"],
  "deBullets": ["【TITEL】Deutsch DE Bullet 1", "...共5条"]
}`;

    const aiRes = await invokeConfiguredAiJson<VocAiOutput>(prompt, 38000);

    const breakdown: Record<VocCategoryKey, number> = {
      DAMAGE: 0,
      MISSING_PARTS: 0,
      MANUAL_CONFUSION: 0,
      SIZE_DEVIATION: 0,
      OTHER: 0,
    };

    const reviewUpdates: Array<{
      id: string;
      category: VocCategoryKey;
      aiSummary: string;
    }> = [];

    reviews.forEach((rev, idx) => {
      const aiMatch = aiRes.ok
        ? aiRes.data?.classifications?.find((c) => Number(c.index) === idx)
        : undefined;
      if (aiMatch) {
        const cat = normalizeVocCategory(aiMatch.category);
        breakdown[cat] += 1;
        reviewUpdates.push({
          id: rev.id,
          category: cat,
          aiSummary: String(aiMatch.summary || "").trim().slice(0, 140),
        });
      } else {
        const rule = classifyByDeterministicRules(`${rev.title} ${rev.content}`);
        breakdown[rule.category] += 1;
        reviewUpdates.push({
          id: rev.id,
          category: rule.category,
          aiSummary: rule.summary,
        });
      }
    });

    let packagingImprovements =
      aiRes.ok && Array.isArray(aiRes.data?.packagingImprovements)
        ? aiRes.data.packagingImprovements
            .filter((p) => p?.title && p?.action)
            .map((p) => ({
              title: String(p.title).trim(),
              action: String(p.action).trim(),
              bomSuggestion: String(p.bomSuggestion || "").trim(),
            }))
        : [];

    if (packagingImprovements.length === 0) {
      if (breakdown.DAMAGE > 0) {
        packagingImprovements.push({
          title: "升级五层抗压飞机盒 + 加厚双层气泡袋",
          action: "国内打包环节增加 60cm 跌落抽检，易碎/易刮面加套加厚珍珠棉或双层气泡袋防海运挤压。",
          bomSuggestion: "三层/五层加硬飞机盒 + 加厚气泡袋",
        });
      }
      if (breakdown.MISSING_PARTS > 0) {
        packagingImprovements.push({
          title: "建立独立配件自封袋 + 打包前称重复核",
          action: "小配件统一装入独立透明自封袋，打包工位设置电子秤 ±10g 异常报警，杜绝漏装。",
          bomSuggestion: "PE 配件自封袋 + 装箱清点小卡",
        });
      }
      if (breakdown.MANUAL_CONFUSION > 0) {
        packagingImprovements.push({
          title: "补充英德双语大字图文快速上手卡",
          action: "在盒内最上层放置 A5 铜版纸英德双语步骤图卡（en-GB / de-DE）并附二维码安装视频。",
          bomSuggestion: "英德双语图文说明卡（157g 铜版纸）",
        });
      }
      if (breakdown.SIZE_DEVIATION > 0 || packagingImprovements.length < 2) {
        packagingImprovements.push({
          title: "外盒与详情页同步标注公制毫米尺寸与适配边界",
          action: "出货前按批次抽检实测尺寸（误差控制在 ±2mm），并在包装盒背面清晰标注 cm/mm 规格。",
          bomSuggestion: "含公制尺寸参数的自定义贴纸",
        });
      }
    }

    const ukBullets =
      aiRes.ok && Array.isArray(aiRes.data?.ukBullets) && aiRes.data.ukBullets.length > 0
        ? aiRes.data.ukBullets.map((b) => String(b).trim()).filter(Boolean)
        : [
            "REINFORCED PROTECTIVE PACKAGING – Shipped in crush-resistant inner packaging with bubble wrap protection to arrive scratch-free and ready to use.",
            "COMPLETE KIT, QUALITY CHECKED – Every unit is weight-verified before dispatch so all fittings and spare parts are guaranteed in the box.",
            "CLEAR ENGLISH & GERMAN QUICK-START GUIDE – Step-by-step illustrated instructions make setup effortless in under 2 minutes.",
            "PRECISE METRIC DIMENSIONS – Exact cm/mm sizing clearly marked to ensure an accurate fit for UK households without guesswork.",
            "BUILT FOR DAILY DURABILITY – Upgraded thickened material engineered to eliminate cracking, leaking, or premature wear.",
          ];

    const deBullets =
      aiRes.ok && Array.isArray(aiRes.data?.deBullets) && aiRes.data.deBullets.length > 0
        ? aiRes.data.deBullets.map((b) => String(b).trim()).filter(Boolean)
        : [
            "BRUCHSICHERE SCHUTZVERPACKUNG – Stoßfeste Umverpackung und Luftpolsterschutz sorgen für eine unbeschädigte Lieferung ohne Kratzer oder Dellen.",
            "VOLLSTÄNDIGES SET & GEWICHTSKONTROLLE – Jede Sendung wird vor dem Versand gewogen und geprüft, damit kein Zubehörteil fehlt.",
            "VERSTÄNDLICHE DEUTSCHE ANLEITUNG – Bebilderte Schritt-für-Schritt-Kurzanleitung auf Deutsch und Englisch für eine mühelose Montage.",
            "EXAKTE MILLIMETER-MASSANGABEN – Präzise geprüfte Abmessungen in cm/mm verhindern Fehlkäufe und garantieren eine perfekte Passform.",
            "LANGLEBIGE QUALITÄT FÜR DEN ALLTAG – Verstärktes Material und verbesserte Verarbeitung gegen Risse, Undichtigkeit und Verschleiß.",
          ];

    const modelLabel = aiRes.ok
      ? `${aiRes.providerLabel || "AI"} · ${aiRes.model || ""}`
      : "规则引擎兜底归类（未连接 AI 或调用超时）";

    const savedReport = await prisma.$transaction(async (tx) => {
      for (const u of reviewUpdates) {
        await tx.vocReview.update({
          where: { id: u.id },
          data: { category: u.category, aiSummary: u.aiSummary },
        });
      }
      return tx.vocAnalysisReport.create({
        data: {
          productId,
          marketplace: "UK_DE",
          reviewCount: reviews.length,
          categoryBreakdownJson: JSON.stringify(breakdown),
          packagingImprovementsJson: JSON.stringify(packagingImprovements),
          ukBulletsJson: JSON.stringify(ukBullets),
          deBulletsJson: JSON.stringify(deBullets),
          modelUsed: modelLabel,
        },
      });
    });

    return NextResponse.json({
      ok: true,
      aiUsed: aiRes.ok,
      modelUsed: modelLabel,
      report: {
        id: savedReport.id,
        productId: savedReport.productId,
        reviewCount: savedReport.reviewCount,
        categoryBreakdown: breakdown,
        packagingImprovements,
        ukBullets,
        deBullets,
        modelUsed: modelLabel,
        syncedToProductAt: null,
        createdAt: savedReport.createdAt.toISOString(),
      },
    });
  } catch (error) {
    console.error("POST /api/operations/voc error:", error);
    return NextResponse.json({ error: "VOC 分析执行失败" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const id = request.nextUrl.searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json({ error: "缺少差评 ID" }, { status: 400 });
    }
    await prisma.vocReview.deleteMany({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/operations/voc error:", error);
    return NextResponse.json({ error: "删除差评记录失败" }, { status: 500 });
  }
}
