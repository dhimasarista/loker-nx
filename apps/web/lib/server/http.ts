import type { ApiError, ApiErrorCode } from "@loker/contracts";
import type { Failure } from "@loker/core";

export const ERROR_STATUS: Readonly<Record<ApiErrorCode, number>> = {
  validation_failed: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rate_limited: 429,
  device_offline: 503,
  door_open: 423,
  internal: 500,
};

export const NO_STORE = { "Cache-Control": "no-store" } as const;

export function apiError(
  code: ApiErrorCode,
  message: string,
  headers: Readonly<Record<string, string>> = {},
): Response {
  const body: ApiError = { error: { code, message } };
  return Response.json(body, {
    status: ERROR_STATUS[code],
    headers: { ...NO_STORE, ...headers },
  });
}

export function failureResponse(failure: Failure): Response {
  return apiError(failure.code, failure.message);
}

export function rateLimitedResponse(retryAfterMs: number): Response {
  return apiError("rate_limited", "Terlalu banyak percobaan, coba lagi nanti", {
    "Retry-After": String(Math.max(1, Math.ceil(retryAfterMs / 1000))),
  });
}

/**
 * CSRF guard for cookie-authenticated POSTs: the Origin header must be present
 * and its host must equal the Host header.
 */
export function isSameOrigin(headers: Headers): boolean {
  const origin = headers.get("origin");
  const host = headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** First x-forwarded-for hop, or "local" when absent. Rate-limit key only. */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded && forwarded.length > 0 ? forwarded : "local";
}
