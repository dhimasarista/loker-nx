import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * kiosk_qr: shown on the kiosk screen, lives ~45 s.
 * presence: cookie set after a scan, proves the user stood at the kiosk.
 * The purpose is signed, so one kind can never pass as the other.
 */
export type TokenPurpose = "kiosk_qr" | "presence" | "geo";

export const MIN_SECRET_LENGTH = 32;
const VERSION = 1;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

export type CreateSignedTokenOptions = {
  readonly purpose: TokenPurpose;
  readonly subject: string;
  readonly secret: string;
  readonly now: Date;
  readonly ttlSeconds: number;
};

export type VerifySignedTokenOptions = {
  readonly purpose: TokenPurpose;
  readonly secret: string;
  readonly now: Date;
};

export type VerifyFailureReason =
  "malformed" | "bad_signature" | "wrong_purpose" | "expired";

export type VerifyResult =
  | { readonly ok: true; readonly subject: string; readonly expiresAt: string }
  | { readonly ok: false; readonly reason: VerifyFailureReason };

type Payload = { v: number; p: TokenPurpose; s: string; exp: number };

export function createSignedToken(options: CreateSignedTokenOptions): string {
  assertSecret(options.secret);
  if (!Number.isFinite(options.ttlSeconds) || options.ttlSeconds <= 0) {
    throw new RangeError(`ttlSeconds must be > 0, got ${options.ttlSeconds}`);
  }
  if (options.subject.length === 0) {
    throw new RangeError("subject must not be empty");
  }
  const payload: Payload = {
    v: VERSION,
    p: options.purpose,
    s: options.subject,
    exp: options.now.getTime() + options.ttlSeconds * 1000,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body, options.secret)}`;
}

export function verifySignedToken(
  token: string,
  options: VerifySignedTokenOptions,
): VerifyResult {
  assertSecret(options.secret);
  const parts = token.split(".");
  const [body, signature] = parts;
  if (
    parts.length !== 2 ||
    !body ||
    !signature ||
    !BASE64URL.test(body) ||
    !BASE64URL.test(signature)
  ) {
    return { ok: false, reason: "malformed" };
  }
  if (!signatureMatches(sign(body, options.secret), signature)) {
    return { ok: false, reason: "bad_signature" };
  }
  const payload = decodePayload(body);
  if (!payload) return { ok: false, reason: "malformed" };
  if (payload.p !== options.purpose) {
    return { ok: false, reason: "wrong_purpose" };
  }
  if (options.now.getTime() >= payload.exp) {
    return { ok: false, reason: "expired" };
  }
  return {
    ok: true,
    subject: payload.s,
    expiresAt: new Date(payload.exp).toISOString(),
  };
}

function sign(body: string, secret: string): string {
  return createHmac("sha256", secret).update(body).digest("base64url");
}

function signatureMatches(expected: string, actual: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}

function decodePayload(body: string): Payload | null {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  return isPayload(value) ? value : null;
}

function isPayload(value: unknown): value is Payload {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    v.v === VERSION &&
    (v.p === "kiosk_qr" || v.p === "presence" || v.p === "geo") &&
    typeof v.s === "string" &&
    v.s.length > 0 &&
    typeof v.exp === "number" &&
    Number.isFinite(v.exp)
  );
}

function assertSecret(secret: string): void {
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new RangeError(
      `secret must be at least ${MIN_SECRET_LENGTH} characters`,
    );
  }
}
