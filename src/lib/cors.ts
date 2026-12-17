import { NextRequest, NextResponse } from "next/server";

const ALLOWED_EXACT_ORIGINS = new Set([
  "https://www.amazon.co.uk",
  "https://www.amazon.de",
  "https://amazon.co.uk",
  "https://amazon.de",
  "https://www.idealo.de",
  "https://idealo.de",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
]);

export function buildCorsHeaders(request: NextRequest): Record<string, string> {
  const origin = request.headers.get("origin") || "";
  let allowOrigin = "https://www.amazon.co.uk";

  if (
    ALLOWED_EXACT_ORIGINS.has(origin) ||
    origin.startsWith("chrome-extension://")
  ) {
    allowOrigin = origin;
  } else if (!origin) {
    allowOrigin = "*";
  }

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

export function corsPreflightResponse(request: NextRequest): NextResponse {
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(request),
  });
}
