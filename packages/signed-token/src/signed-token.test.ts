import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createSignedToken, verifySignedToken } from "./index.js";

const SECRET = "x".repeat(32);
const OTHER_SECRET = "y".repeat(32);
const NOW = new Date("2026-12-05T10:00:00.000Z");
const secondsLater = (s: number) => new Date(NOW.getTime() + s * 1000);

function qrToken(
  overrides: Partial<Parameters<typeof createSignedToken>[0]> = {},
) {
  return createSignedToken({
    purpose: "kiosk_qr",
    subject: "kiosk-1",
    secret: SECRET,
    now: NOW,
    ttlSeconds: 45,
    ...overrides,
  });
}

describe("signed tokens", () => {
  it("round-trips the subject and expiry", () => {
    const result = verifySignedToken(qrToken(), {
      purpose: "kiosk_qr",
      secret: SECRET,
      now: secondsLater(44),
    });
    expect(result).toEqual({
      ok: true,
      subject: "kiosk-1",
      expiresAt: "2026-12-05T10:00:45.000Z",
    });
  });

  it("is URL safe", () => {
    expect(qrToken()).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });

  it("expires at ttlSeconds", () => {
    const result = verifySignedToken(qrToken(), {
      purpose: "kiosk_qr",
      secret: SECRET,
      now: secondsLater(45),
    });
    expect(result).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects a token signed with another secret", () => {
    const result = verifySignedToken(qrToken({ secret: OTHER_SECRET }), {
      purpose: "kiosk_qr",
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a tampered payload", () => {
    const [, signature] = qrToken().split(".");
    const forged = Buffer.from(
      JSON.stringify({ v: 1, p: "kiosk_qr", s: "kiosk-1", exp: 9e12 }),
    ).toString("base64url");
    const result = verifySignedToken(`${forged}.${signature}`, {
      purpose: "kiosk_qr",
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("does not accept a QR token as a presence token", () => {
    const result = verifySignedToken(qrToken(), {
      purpose: "presence",
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "wrong_purpose" });
  });

  it("round-trips a geo token and keeps it apart from the others", () => {
    const geo = createSignedToken({
      purpose: "geo",
      subject: "near",
      secret: SECRET,
      now: NOW,
      ttlSeconds: 300,
    });
    expect(
      verifySignedToken(geo, { purpose: "geo", secret: SECRET, now: NOW }).ok,
    ).toBe(true);
    expect(
      verifySignedToken(geo, {
        purpose: "presence",
        secret: SECRET,
        now: NOW,
      }),
    ).toEqual({ ok: false, reason: "wrong_purpose" });
  });

  it.each(["", "abc", "a.b.c", "!!!.???", ".", "a."])(
    "rejects malformed token %j",
    (token) => {
      const result = verifySignedToken(token, {
        purpose: "kiosk_qr",
        secret: SECRET,
        now: NOW,
      });
      expect(result).toEqual({ ok: false, reason: "malformed" });
    },
  );

  it("rejects a correctly signed payload with the wrong shape", () => {
    const payload = Buffer.from(JSON.stringify({ hello: 1 })).toString(
      "base64url",
    );
    const signature = createHmac("sha256", SECRET)
      .update(payload)
      .digest("base64url");
    const result = verifySignedToken(`${payload}.${signature}`, {
      purpose: "kiosk_qr",
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "malformed" });
  });

  it("rejects a correctly signed payload that is not JSON", () => {
    const payload = Buffer.from("not json").toString("base64url");
    const signature = createHmac("sha256", SECRET)
      .update(payload)
      .digest("base64url");
    const result = verifySignedToken(`${payload}.${signature}`, {
      purpose: "kiosk_qr",
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "malformed" });
  });

  it.each([
    [{ secret: "short" }, /secret/],
    [{ ttlSeconds: 0 }, /ttlSeconds/],
    [{ ttlSeconds: Number.NaN }, /ttlSeconds/],
    [{ subject: "" }, /subject/],
  ])("rejects bad create options %o", (overrides, message) => {
    expect(() => qrToken(overrides)).toThrow(message);
  });

  it("rejects a short secret on verify", () => {
    expect(() =>
      verifySignedToken(qrToken(), {
        purpose: "kiosk_qr",
        secret: "short",
        now: NOW,
      }),
    ).toThrow(/secret/);
  });
});
