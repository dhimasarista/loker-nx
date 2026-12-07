import type { NextRequest } from "next/server";
import { handleCreateIo } from "@/lib/server/io-handlers";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function POST(request: NextRequest): Promise<Response> {
  return handleCreateIo(request);
}
