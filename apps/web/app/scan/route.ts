import type { NextRequest } from "next/server";
import { handleScan } from "@/lib/server/scan-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: NextRequest): Response {
  return handleScan(request);
}
