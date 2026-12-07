import { getDb } from "./db";
import { getEnv } from "./env";
import { NO_STORE, apiError } from "./http";
import { isKioskAuthorized } from "./kiosk-auth";
import { KIOSK_QR_REFRESH_SECONDS, createKioskQrToken } from "./presence";
import { buildSnapshot } from "./snapshot";
import { eventStreamResponse } from "./sse";

export type KioskQrResponse = {
  readonly url: string;
  readonly expiresAt: string;
  readonly refreshSeconds: number;
};

function unauthorized(): Response {
  return apiError("unauthorized", "Token kiosk tidak valid");
}

/** PUBLIC_BASE_URL when set, otherwise the origin the kiosk called. */
export function publicBaseUrl(request: Request): string {
  const configured = getEnv().PUBLIC_BASE_URL;
  return (configured ?? new URL(request.url).origin).replace(/\/+$/, "");
}

export function handleKioskQr(request: Request): Response {
  if (!isKioskAuthorized(request.headers)) return unauthorized();
  const { token, expiresAt } = createKioskQrToken(new Date());
  const body: KioskQrResponse = {
    url: `${publicBaseUrl(request)}/scan?t=${encodeURIComponent(token)}`,
    expiresAt,
    refreshSeconds: KIOSK_QR_REFRESH_SECONDS,
  };
  return Response.json(body, { headers: NO_STORE });
}

export function handleKioskLockers(request: Request): Response {
  if (!isKioskAuthorized(request.headers)) return unauthorized();
  const snapshot = buildSnapshot(getDb(), new Date(), getEnv().WIFI_NAME);
  return Response.json(snapshot, { headers: NO_STORE });
}

export function handleKioskEvents(request: Request): Response {
  if (!isKioskAuthorized(request.headers)) return unauthorized();
  return eventStreamResponse(request, {
    client: "kiosk",
    mayReplay: true,
    redact: true,
  });
}
