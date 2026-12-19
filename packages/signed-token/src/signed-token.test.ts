import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createSignedToken, verifySignedToken } from "./index.js";

const SECRET = "x".repeat(32);
const OTHER_SECRET = "y".repeat(32);
const NOW = new Date("2026-12-05T10:00:00.000Z");
const secondsLater = (s: number) => new Date(NOW.getTime() + s * 1000);

function geoToken(
  overrides: Partial<Parameters<typeof createSignedToken>[0]> = {},
) {
  return createSignedToken({
    purpose: "geo",
    subject: "near",
    secret: SECRET,
    now: NOW,
    ttlSeconds: 45,
    ...overrides,
  });
}

describe("signed tokens", () => {
  it("round-trips the subject and expiry", () => {
    const result = verifySignedToken(geoToken(), {
      purpose: "geo",
      secret: SECRET,
      now: secondsLater(44),
    });
    expect(result).toEqual({
      ok: true,
      subject: "near",
      expiresAt: "2026-12-05T10:00:45.000Z",
    });
  });

  it("is URL safe", () => {
    expect(geoToken()).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  });

  it("expires at ttlSeconds", () => {
    const result = verifySignedToken(geoToken(), {
      purpose: "geo",
      secret: SECRET,
      now: secondsLater(45),
    });
    expect(result).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects a token signed with another secret", () => {
    const result = verifySignedToken(geoToken({ secret: OTHER_SECRET }), {
      purpose: "geo",
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects a tampered payload", () => {
    const [, signature] = geoToken().split(".");
    const forged = Buffer.from(
      JSON.stringify({ v: 1, p: "geo", s: "near", exp: 9e12 }),
    ).toString("base64url");
    const result = verifySignedToken(`${forged}.${signature}`, {
      purpose: "geo",
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("does not accept a token made for another purpose", () => {
    const result = verifySignedToken(geoToken(), {
      purpose: "other",
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "wrong_purpose" });
  });

  it("accepts any non-empty purpose string", () => {
    const other = geoToken({ purpose: "other" });
    expect(
      verifySignedToken(other, { purpose: "other", secret: SECRET, now: NOW })
        .ok,
    ).toBe(true);
    expect(
      verifySignedToken(other, { purpose: "geo", secret: SECRET, now: NOW }),
    ).toEqual({ ok: false, reason: "wrong_purpose" });
  });

  it("rejects a correctly signed payload with an empty purpose", () => {
    const payload = Buffer.from(
      JSON.stringify({ v: 1, p: "", s: "near", exp: 9e12 }),
    ).toString("base64url");
    const signature = createHmac("sha256", SECRET)
      .update(payload)
      .digest("base64url");
    const result = verifySignedToken(`${payload}.${signature}`, {
      purpose: "",
      secret: SECRET,
      now: NOW,
    });
    expect(result).toEqual({ ok: false, reason: "malformed" });
  });

  it.each(["", "abc", "a.b.c", "!!!.???", ".", "a."])(
    "rejects malformed token %j",
    (token) => {
      const result = verifySignedToken(token, {
        purpose: "geo",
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
      purpose: "geo",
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
      purpose: "geo",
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
    [{ purpose: "" }, /purpose/],
  ])("rejects bad create options %o", (overrides, message) => {
    expect(() => geoToken(overrides)).toThrow(message);
  });

  it("rejects a short secret on verify", () => {
    expect(() =>
      verifySignedToken(geoToken(), {
        purpose: "geo",
        secret: "short",
        now: NOW,
      }),
    ).toThrow(/secret/);
  });
});
