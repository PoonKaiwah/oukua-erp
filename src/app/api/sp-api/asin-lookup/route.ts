import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const MARKETPLACE_IDS = {
  UK: "A1F83G8C2ARO7P",
  DE: "A1PA6795UKMFR9",
} as const;

const FBA_CALCULATOR_URLS = {
  UK: "https://sellercentral.amazon.co.uk/hz/fba/profitabilitycalculator/index",
  DE: "https://sellercentral.amazon.de/hz/fba/profitabilitycalculator/index",
} as const;

function convertLengthToCm(val: number, unit: string): number {
  const u = (unit || "").toLowerCase();
  if (u.includes("inch")) return Math.round(val * 2.54 * 10) / 10;
  if (u.includes("mm") || u.includes("milli")) return Math.round((val / 10) * 10) / 10;
  if (u === "m" || u === "meters") return Math.round(val * 100 * 10) / 10;
  return Math.round(val * 10) / 10;
}

function convertWeightToG(val: number, unit: string): number {
  const u = (unit || "").toLowerCase();
  if (u.includes("pound") || u === "lb" || u === "lbs") {
    return Math.round(val * 453.592);
  }
  if (u.includes("ounce") || u === "oz") {
    return Math.round(val * 28.3495);
  }
  if (u.includes("kilo") || u === "kg") {
    return Math.round(val * 1000);
  }
  return Math.round(val);
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      asin?: string;
      site?: string;
      price?: number;
    };

    const asin = String(body?.asin || "").trim().toUpperCase();
    const site: "UK" | "DE" =
      String(body?.site || "UK").toUpperCase() === "DE" ? "DE" : "UK";

    if (!asin || !/^[A-Z0-9]{10}$/.test(asin)) {
      return NextResponse.json(
        {
          configured: true,
          error: "请先输入有效的 10 位亚马逊 ASIN（例如 B0C7UK1001）",
        },
        { status: 400 }
      );
    }

    const rows = await prisma.appSetting.findMany({
      where: {
        key: {
          in: [
            "AMAZON_SP_CLIENT_ID",
            "AMAZON_SP_CLIENT_SECRET",
            "AMAZON_SP_REFRESH_TOKEN",
          ],
        },
      },
    });
    const map = new Map(rows.map((r) => [r.key, r.value.trim()]));

    const clientId =
      map.get("AMAZON_SP_CLIENT_ID") ||
      process.env.AMAZON_SP_CLIENT_ID?.trim() ||
      "";
    const clientSecret =
      map.get("AMAZON_SP_CLIENT_SECRET") ||
      process.env.AMAZON_SP_CLIENT_SECRET?.trim() ||
      "";
    const refreshToken =
      map.get("AMAZON_SP_REFRESH_TOKEN") ||
      process.env.AMAZON_SP_REFRESH_TOKEN?.trim() ||
      "";

    if (!clientId || !clientSecret || !refreshToken) {
      return NextResponse.json({
        configured: false,
        message:
          "尚未配置 Amazon SP-API 卖家凭证。请先点击右上角「API 设置」填写您自家卖家账号的 Client ID、Client Secret 与 Refresh Token，或直接打开亚马逊官方免费 FBA 计算器查询录入。",
        calculatorUrl: FBA_CALCULATOR_URLS[site],
      });
    }

    // 1. Exchange LWA Refresh Token for Access Token
    const tokenRes = await fetch("https://api.amazon.com/auth/o2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
      }),
      signal: AbortSignal.timeout(12000),
    });

    const tokenJson = (await tokenRes.json()) as {
      access_token?: string;
      error_description?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      return NextResponse.json(
        {
          configured: true,
          error: `Amazon LWA 鉴权失败：${
            tokenJson.error_description || tokenRes.status
          }。请核对 API 设置中的 SP-API 凭证。`,
        },
        { status: 401 }
      );
    }

    const accessToken = tokenJson.access_token;
    const marketplaceId = MARKETPLACE_IDS[site];
    const currency = site === "DE" ? "EUR" : "GBP";

    // 2. Call EU SP-API Catalog Items 2022-04-01
    const catalogUrl = `https://sellingpartnerapi-eu.amazon.com/catalog/2022-04-01/items/${asin}?marketplaceIds=${marketplaceId}&includedData=dimensions,summaries`;
    const catalogRes = await fetch(catalogUrl, {
      headers: {
        "x-amz-access-token": accessToken,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(12000),
    });

    if (!catalogRes.ok) {
      const errText = await catalogRes.text();
      return NextResponse.json(
        {
          configured: true,
          error: `SP-API 查询 ASIN 失败 (HTTP ${catalogRes.status})：${errText.slice(0, 140)}`,
        },
        { status: 502 }
      );
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const catalog = (await catalogRes.json()) as any;
    const summary = catalog?.summaries?.[0] ?? {};
    const dims = catalog?.dimensions?.[0]?.package ?? catalog?.dimensions?.[0]?.item ?? {};

    const lengthCm = dims?.length?.value
      ? convertLengthToCm(Number(dims.length.value), dims.length.unit)
      : 0;
    const widthCm = dims?.width?.value
      ? convertLengthToCm(Number(dims.width.value), dims.width.unit)
      : 0;
    const heightCm = dims?.height?.value
      ? convertLengthToCm(Number(dims.height.value), dims.height.unit)
      : 0;
    const weightG = dims?.weight?.value
      ? convertWeightToG(Number(dims.weight.value), dims.weight.unit)
      : 0;

    // 3. Estimate FBA fee using Product Fees v0
    const queryPrice =
      Number(body.price) > 0 ? Number(body.price) : site === "DE" ? 24.99 : 21.99;
    let fbaFee = 0;

    try {
      const feeRes = await fetch(
        `https://sellingpartnerapi-eu.amazon.com/products/fees/v0/items/${asin}/feesEstimate`,
        {
          method: "POST",
          headers: {
            "x-amz-access-token": accessToken,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            FeesEstimateRequest: {
              MarketplaceId: marketplaceId,
              IsAmazonFulfilled: true,
              PriceToEstimateFees: {
                ListingPrice: { CurrencyCode: currency, Amount: queryPrice },
              },
              Identifier: `erp-${asin}`,
            },
          }),
          signal: AbortSignal.timeout(12000),
        }
      );
      if (feeRes.ok) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const feeJson = (await feeRes.json()) as any;
        const details: Array<{ FeeType?: string; FinalFee?: { Amount?: number } }> =
          feeJson?.payload?.FeesEstimateResult?.FeesEstimate?.FeeDetailList ?? [];
        const fbaDetail = details.find((d) => d.FeeType === "FBAFees");
        if (fbaDetail?.FinalFee?.Amount) {
          fbaFee = Math.round(Number(fbaDetail.FinalFee.Amount) * 100) / 100;
        }
      }
    } catch {
      // Non-fatal: still return catalog dimensions & title
    }

    return NextResponse.json({
      configured: true,
      data: {
        asin,
        site,
        currency,
        brand: String(summary?.brand || ""),
        title: String(summary?.itemName || ""),
        weightG,
        lengthCm,
        widthCm,
        heightCm,
        fbaFee,
      },
    });
  } catch (error) {
    console.error("POST /api/sp-api/asin-lookup error:", error);
    return NextResponse.json(
      {
        configured: true,
        error: "调用 Amazon SP-API 超时或网络异常，请检查网络或手动录入。",
      },
      { status: 502 }
    );
  }
}
