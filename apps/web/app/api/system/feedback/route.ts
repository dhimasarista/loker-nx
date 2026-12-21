import type { NextRequest } from "next/server";
import { handleGetFeedback } from "@/lib/server/feedback-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: NextRequest): Response {
  return handleGetFeedback(request);
}
