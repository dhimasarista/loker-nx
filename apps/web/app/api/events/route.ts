import type { NextRequest } from "next/server";
import { apiError } from "@/lib/server/http";
import { userFromCookies } from "@/lib/server/session";
import { eventStreamResponse } from "@/lib/server/sse";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: NextRequest): Response {
  if (!userFromCookies(request.cookies)) {
    return apiError("unauthorized", "Silakan masuk dulu");
  }
  return eventStreamResponse(request);
}
