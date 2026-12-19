import { afterEach, describe, expect, it, vi } from "vitest";
import { DEV_PRESENCE_SECRET, getEnv, isSecureDeployment } from "./env";
import { createGeoToken, geoCookieOptions, verifyGeoToken } from "./presence";

const SECRET = "s".repeat(32);

describe("getEnv", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("uses marked dev defaults outside production", () => {
    const env = getEnv({ NODE_ENV: "development" });
    expect(env.PRESENCE_SECRET).toBe(DEV_PRESENCE_SECRET);
    expect(env.SEED_LOCKERS).toBe(6);
  });

  it("refuses to start in production without secrets", () => {
    expect(() => getEnv({ NODE_ENV: "production" })).toThrow(/PRESENCE_SECRET/);
  });

  it("rejects secrets shorter than 32 characters", () => {
    expect(() =>
      getEnv({
        NODE_ENV: "production",
        PRESENCE_SECRET: "short",
      }),
    ).toThrow(/minimal 32/);
  });

  it("parses optional values and treats blanks as unset", () => {
    const env = getEnv({
      NODE_ENV: "production",
      PRESENCE_SECRET: SECRET,
      SEED_LOCKERS: "4",
      PUBLIC_BASE_URL: "",
      ADMIN_EMAIL: "  ",
    });
    expect(env.SEED_LOCKERS).toBe(4);
    expect(env.PUBLIC_BASE_URL).toBeUndefined();
    expect(env.ADMIN_EMAIL).toBeUndefined();
  });

  it("rejects an invalid PUBLIC_BASE_URL", () => {
    expect(() =>
      getEnv({
        PRESENCE_SECRET: SECRET,
        PUBLIC_BASE_URL: "nope",
      }),
    ).toThrow(/PUBLIC_BASE_URL/);
  });

  it("marks cookies Secure only behind https", () => {
    const base = { PRESENCE_SECRET: SECRET };
    expect(isSecureDeployment(getEnv(base))).toBe(false);
    expect(
      isSecureDeployment(
        getEnv({ ...base, PUBLIC_BASE_URL: "https://loker.example" }),
      ),
    ).toBe(true);
    vi.stubEnv("PUBLIC_BASE_URL", "https://loker.example");
    expect(geoCookieOptions().secure).toBe(true);
  });
});

describe("verifyGeoToken", () => {
  it("ignores missing and malformed cookies", () => {
    expect(verifyGeoToken(undefined, new Date())).toBeNull();
    expect(verifyGeoToken("garbage", new Date())).toBeNull();
  });

  it("accepts a fresh geo token until it expires", () => {
    const now = new Date();
    expect(verifyGeoToken(createGeoToken(now), now)).toBe(
      new Date(now.getTime() + 300_000).toISOString(),
    );
    const later = new Date(now.getTime() + 300_000);
    expect(verifyGeoToken(createGeoToken(now), later)).toBeNull();
  });
});
