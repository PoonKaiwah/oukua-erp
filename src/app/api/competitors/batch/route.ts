import { NextRequest } from "next/server";
import { corsPreflightResponse } from "@/lib/cors";
import { handleCompetitorsBatchIngest } from "@/lib/competitor-ingest";

export const dynamic = "force-dynamic";

export async function OPTIONS(request: NextRequest) {
  return corsPreflightResponse(request);
}

export async function POST(request: NextRequest) {
  return handleCompetitorsBatchIngest(request);
}
