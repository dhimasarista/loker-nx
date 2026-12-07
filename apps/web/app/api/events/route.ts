import type { NextRequest } from "next/server";
import { apiError } from "@/lib/server/http";
import { MUST_CHANGE_MESSAGE, userFromCookies } from "@/lib/server/session";
import { eventStreamResponse } from "@/lib/server/sse";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: NextRequest): Response {
  const user = userFromCookies(request.cookies);
  if (!user) return apiError("unauthorized", "Silakan masuk dulu");
  if (user.mustChangePassword) {
    return apiError("forbidden", MUST_CHANGE_MESSAGE);
  }
  const isAdmin = user.role === "admin";
  return eventStreamResponse(request, {
    client: user.id,
    mayReplay: isAdmin,
    redact: !isAdmin,
  });
}
