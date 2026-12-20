import type { NextRequest } from "next/server";
import { getDb } from "@/lib/server/db";
import { hmiStatusForIp } from "@/lib/server/hmi-status";
import { NO_STORE, clientIp, rateLimitedResponse } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Public, no session: the HMI polls it. Locker labels and states only. */
export function GET(request: NextRequest): Response {
  const reply = hmiStatusForIp(getDb(), clientIp(request.headers), new Date());
  if (!reply.ok) return rateLimitedResponse(reply.retryAfterMs);
  return Response.json(reply.status, { headers: NO_STORE });
}
