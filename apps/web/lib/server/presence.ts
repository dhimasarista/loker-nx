import { createSignedToken, verifySignedToken } from "@loker/signed-token";
import { getEnv, isSecureDeployment } from "./env";

export const PRESENCE_COOKIE = "loker_presence";
export const PRESENCE_TTL_SECONDS = 10 * 60;
export const KIOSK_QR_TTL_SECONDS = 45;
export const KIOSK_QR_REFRESH_SECONDS = 20;
/** One kiosk per site; its id becomes the presence subject. */
export const KIOSK_ID = "kiosk-1";

export type Presence = {
  readonly kioskId: string;
  readonly expiresAt: string;
};

export function createKioskQrToken(now: Date): {
  token: string;
  expiresAt: string;
} {
  const token = createSignedToken({
    purpose: "kiosk_qr",
    subject: KIOSK_ID,
    secret: getEnv().QR_SECRET,
    now,
    ttlSeconds: KIOSK_QR_TTL_SECONDS,
  });
  const expiresAt = new Date(
    now.getTime() + KIOSK_QR_TTL_SECONDS * 1000,
  ).toISOString();
  return { token, expiresAt };
}

/** The kiosk id inside a valid QR token, or null. */
export function verifyKioskQrToken(token: string, now: Date): string | null {
  const result = verifySignedToken(token, {
    purpose: "kiosk_qr",
    secret: getEnv().QR_SECRET,
    now,
  });
  return result.ok ? result.subject : null;
}

export function createPresenceToken(kioskId: string, now: Date): string {
  return createSignedToken({
    purpose: "presence",
    subject: kioskId,
    secret: getEnv().QR_SECRET,
    now,
    ttlSeconds: PRESENCE_TTL_SECONDS,
  });
}

export function verifyPresence(
  token: string | undefined,
  now: Date,
): Presence | null {
  if (!token) return null;
  const result = verifySignedToken(token, {
    purpose: "presence",
    secret: getEnv().QR_SECRET,
    now,
  });
  return result.ok
    ? { kioskId: result.subject, expiresAt: result.expiresAt }
    : null;
}

export function presenceCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isSecureDeployment(),
    path: "/",
    maxAge: PRESENCE_TTL_SECONDS,
  };
}

/** Proof that the phone reported a position near the site, kept briefly. */
export const GEO_COOKIE = "loker_geo";
export const GEO_TTL_SECONDS = 5 * 60;

export function createGeoToken(now: Date): string {
  return createSignedToken({
    purpose: "geo",
    subject: "near",
    secret: getEnv().QR_SECRET,
    now,
    ttlSeconds: GEO_TTL_SECONDS,
  });
}

/** The expiry of a valid geo token, or null. */
export function verifyGeoToken(
  token: string | undefined,
  now: Date,
): string | null {
  if (!token) return null;
  const result = verifySignedToken(token, {
    purpose: "geo",
    secret: getEnv().QR_SECRET,
    now,
  });
  return result.ok ? result.expiresAt : null;
}

export function geoCookieOptions() {
  return { ...presenceCookieOptions(), maxAge: GEO_TTL_SECONDS };
}
