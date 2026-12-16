import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  analyzeFbaSizeAndThreshold,
  calculateSeaFreightGate,
} from "@/lib/erp-rules-engine";
import { PRODUCT_FULL_INCLUDE, serializeProduct } from "@/lib/product-server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [productsRaw, batches] = await Promise.all([
      prisma.product.findMany({
        where: { status: { in: ["PREPARING", "ACTIVE", "CLEARANCE"] } },
        orderBy: [{ updatedAt: "desc" }],
        include: PRODUCT_FULL_INCLUDE,
      }),
      prisma.seaFreightBatch.findMany({
        orderBy: { createdAt: "desc" },
        include: {
          items: {
            include: {
              product: {
                select: { id: true, localSku: true, nameCn: true, imageUrl: true },
              },
            },
          },
        },
      }),
    ]);

    const now = new Date();
    const schedules = productsRaw.map((row) => {
      const p = serializeProduct(row);
      const ukGate = calculateSeaFreightGate({
        marketplace: "UK",
        peakSeasonStartDate: p.peakSeasonStartDate,
        supplierLeadTimeDays: p.supplierLeadTimeDays,
        currentStock: p.ukFbaStock,
        dailySales: p.ukDailySales,
        now,
      });
      const deGate = calculateSeaFreightGate({
        marketplace: "DE",
        peakSeasonStartDate: p.peakSeasonStartDate,
        supplierLeadTimeDays: p.supplierLeadTimeDays,
        currentStock: p.deFbaStock,
        dailySales: p.deDailySales,
        now,
      });

      return {
        productId: p.id,
        localSku: p.localSku,
        nameCn: p.nameCn,
        imageUrl: p.imageUrl,
        status: p.status,
        peakSeasonStartDate: p.peakSeasonStartDate,
        supplierLeadTimeDays: p.supplierLeadTimeDays,
        chargeableWeightKg: p.fbaAnalysis.chargeableWeightKg,
        estimatedHeadFreight: p.estimatedHeadFreight,
        uk: ukGate,
        de: deGate,
      };
    });

    return NextResponse.json({ schedules, batches });
  } catch (error) {
    console.error("GET /api/operations/sea-freight error:", error);
    return NextResponse.json(
      { error: "读取海运排期与头程批次失败" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/operations/sea-freight
 * Creates a new Sea Freight batch and deterministically allocates total freight + extra fees
 * across SKUs proportional to each SKU's total chargeable weight (max(grossWeight, L*W*H/5000) * qty).
 */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      marketplace?: string;
      carrierName?: string;
      freightRateRmbPerKg?: number;
      extraFeeRmb?: number;
      departureDate?: string;
      estimatedTransitDays?: number;
      fbaBufferDays?: number;
      note?: string;
      syncToProductFreight?: boolean;
      items?: Array<{ productId: string; quantity: number }>;
    };

    const marketplace =
      String(body.marketplace || "UK").toUpperCase() === "DE" ? "DE" : "UK";
    const rawItems = (Array.isArray(body.items) ? body.items : []).filter(
      (i) => i.productId && Number(i.quantity) > 0
    );

    if (rawItems.length === 0) {
      return NextResponse.json(
        { error: "请至少选择 1 个本地 SKU 并填写补货件数" },
        { status: 400 }
      );
    }

    const freightRateRmbPerKg = Math.max(
      1,
      Number(body.freightRateRmbPerKg) || 18
    );
    const extraFeeRmb = Math.max(0, Number(body.extraFeeRmb) || 0);
    const estimatedTransitDays = Math.max(
      7,
      Math.round(
        Number(body.estimatedTransitDays) || (marketplace === "DE" ? 42 : 38)
      )
    );
    const fbaBufferDays = Math.max(
      3,
      Math.round(Number(body.fbaBufferDays) || 14)
    );

    const products = await prisma.product.findMany({
      where: { id: { in: rawItems.map((i) => i.productId) } },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    const computedLines = rawItems
      .map((item) => {
        const prod = productMap.get(item.productId);
        if (!prod) return null;
        const qty = Math.max(1, Math.round(Number(item.quantity)));
        const sizeInfo = analyzeFbaSizeAndThreshold({
          lengthCm: prod.packageLengthCm,
          widthCm: prod.packageWidthCm,
          heightCm: prod.packageHeightCm,
          grossWeightG: prod.grossWeightG,
        });
        const unitKg = Math.max(0.05, sizeInfo.chargeableWeightKg || 0.3);
        const totalKg = Math.round(unitKg * qty * 100) / 100;
        return { productId: prod.id, qty, unitKg, totalKg };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (computedLines.length === 0) {
      return NextResponse.json(
        { error: "未匹配到有效本地 SKU" },
        { status: 400 }
      );
    }

    const batchTotalKg = computedLines.reduce((s, l) => s + l.totalKg, 0);
    const batchBaseFreight = batchTotalKg * freightRateRmbPerKg;
    const batchGrandTotal = batchBaseFreight + extraFeeRmb;

    const todayTag = new Date().toISOString().slice(0, 7).replace("-", "");
    const batchCount = await prisma.seaFreightBatch.count();
    const batchCode = `SEA-${marketplace}-${todayTag}-${String(
      batchCount + 1
    ).padStart(2, "0")}`;

    const created = await prisma.$transaction(async (tx) => {
      const batch = await tx.seaFreightBatch.create({
        data: {
          batchCode,
          marketplace,
          carrierName: String(body.carrierName || "海运普船专线").trim(),
          freightRateRmbPerKg,
          extraFeeRmb,
          departureDate:
            String(body.departureDate || "").trim() ||
            new Date().toISOString().slice(0, 10),
          estimatedTransitDays,
          fbaBufferDays,
          status: "PLANNING",
          note: String(body.note || "").trim(),
          items: {
            create: computedLines.map((line) => {
              const weightShare =
                batchTotalKg > 0 ? line.totalKg / batchTotalKg : 1 / computedLines.length;
              const allocatedTotalFreightRmb =
                Math.round(batchGrandTotal * weightShare * 100) / 100;
              const allocatedUnitFreightRmb =
                Math.round((allocatedTotalFreightRmb / line.qty) * 100) / 100;

              return {
                productId: line.productId,
                quantity: line.qty,
                unitChargeableWeightKg: line.unitKg,
                totalChargeableWeightKg: line.totalKg,
                allocatedUnitFreightRmb,
                allocatedTotalFreightRmb,
              };
            }),
          },
        },
        include: {
          items: {
            include: {
              product: {
                select: { id: true, localSku: true, nameCn: true, imageUrl: true },
              },
            },
          },
        },
      });

      // Optionally sync allocated unit sea freight back to Product.estimatedHeadFreight
      if (body.syncToProductFreight !== false) {
        for (const it of batch.items) {
          await tx.product.update({
            where: { id: it.productId },
            data: { estimatedHeadFreight: it.allocatedUnitFreightRmb },
          });
        }
      }

      return batch;
    });

    return NextResponse.json({ ok: true, batch: created }, { status: 201 });
  } catch (error) {
    console.error("POST /api/operations/sea-freight error:", error);
    return NextResponse.json({ error: "创建海运批次失败" }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      type?: "batch_status" | "sku_schedule";
      batchId?: string;
      status?: string;
      productId?: string;
      peakSeasonStartDate?: string;
      supplierLeadTimeDays?: number;
      ukFbaStock?: number;
      deFbaStock?: number;
      ukDailySales?: number;
      deDailySales?: number;
    };

    if (body.type === "batch_status" && body.batchId) {
      const st = ["PLANNING", "IN_TRANSIT", "ARRIVED"].includes(
        String(body.status || "")
      )
        ? String(body.status)
        : "PLANNING";
      const updated = await prisma.seaFreightBatch.update({
        where: { id: body.batchId },
        data: { status: st },
      });
      return NextResponse.json({ ok: true, batch: updated });
    }

    if (body.type === "sku_schedule" && body.productId) {
      await prisma.product.update({
        where: { id: body.productId },
        data: {
          peakSeasonStartDate:
            body.peakSeasonStartDate !== undefined
              ? String(body.peakSeasonStartDate || "").trim() || null
              : undefined,
          supplierLeadTimeDays:
            body.supplierLeadTimeDays !== undefined
              ? Math.max(1, Math.round(Number(body.supplierLeadTimeDays) || 7))
              : undefined,
          ukFbaStock:
            body.ukFbaStock !== undefined
              ? Math.max(0, Math.round(Number(body.ukFbaStock) || 0))
              : undefined,
          deFbaStock:
            body.deFbaStock !== undefined
              ? Math.max(0, Math.round(Number(body.deFbaStock) || 0))
              : undefined,
          ukDailySales:
            body.ukDailySales !== undefined
              ? Math.max(0, Number(body.ukDailySales) || 0)
              : undefined,
          deDailySales:
            body.deDailySales !== undefined
              ? Math.max(0, Number(body.deDailySales) || 0)
              : undefined,
        },
      });
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "无效的更新请求参数" }, { status: 400 });
  } catch (error) {
    console.error("PUT /api/operations/sea-freight error:", error);
    return NextResponse.json({ error: "更新海运排期失败" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const batchId = request.nextUrl.searchParams.get("batchId")?.trim() || "";
    if (!batchId) {
      return NextResponse.json({ error: "缺少批次 ID" }, { status: 400 });
    }
    await prisma.seaFreightBatch.deleteMany({ where: { id: batchId } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("DELETE /api/operations/sea-freight error:", error);
    return NextResponse.json({ error: "删除海运批次失败" }, { status: 500 });
  }
}
