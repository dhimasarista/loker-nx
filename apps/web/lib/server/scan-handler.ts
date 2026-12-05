import { RATE_LIMITS, hitRateLimit } from "@loker/core";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "./db";
import { NO_STORE, clientIp } from "./http";
import {
  PRESENCE_COOKIE,
  createPresenceToken,
  presenceCookieOptions,
  verifyKioskQrToken,
} from "./presence";
import { userFromCookies } from "./session";

export const SCAN_EXPIRED_LOCATION = "/login?qr=expired";
export const SCAN_LOGIN_LOCATION = "/login?next=/app/dashboard";
export const SCAN_DASHBOARD_LOCATION = "/app/dashboard";

/** Relative Location keeps the phone on whatever host it used. */
function redirect(location: string): NextResponse {
  return new NextResponse(null, {
    status: 303,
    headers: { Location: location, ...NO_STORE },
  });
}

/**
 * GET /scan?t=: a valid kiosk QR token sets the presence cookie (even when
 * not logged in yet) and sends the phone on to the dashboard or login.
 */
export function handleScan(request: NextRequest): Response {
  const now = new Date();
  const limit = hitRateLimit(
    getDb(),
    `scan:${clientIp(request.headers)}`,
    RATE_LIMITS.scan,
    now,
  );
  if (!limit.allowed) {
    return new Response("Terlalu banyak percobaan, coba lagi sebentar.", {
      status: 429,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)),
        ...NO_STORE,
      },
    });
  }
  const token = request.nextUrl.searchParams.get("t") ?? "";
  const kioskId = token ? verifyKioskQrToken(token, now) : null;
  if (!kioskId) return redirect(SCAN_EXPIRED_LOCATION);

  const user = userFromCookies(request.cookies);
  const response = redirect(
    user ? SCAN_DASHBOARD_LOCATION : SCAN_LOGIN_LOCATION,
  );
  response.cookies.set(
    PRESENCE_COOKIE,
    createPresenceToken(kioskId, now),
    presenceCookieOptions(),
  );
  return response;
}
