import { createSignedToken, verifySignedToken } from "@loker/signed-token";
import { getEnv, isSecureDeployment } from "./env";

/** Proof that the phone reported a position near the site, kept briefly. */
export const GEO_COOKIE = "loker_geo";
export const GEO_TTL_SECONDS = 5 * 60;
const GEO_PURPOSE = "geo";

export function createGeoToken(now: Date): string {
  return createSignedToken({
    purpose: GEO_PURPOSE,
    subject: "near",
    secret: getEnv().PRESENCE_SECRET,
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
    purpose: GEO_PURPOSE,
    secret: getEnv().PRESENCE_SECRET,
    now,
  });
  return result.ok ? result.expiresAt : null;
}

export function geoCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isSecureDeployment(),
    path: "/",
    maxAge: GEO_TTL_SECONDS,
  };
}
