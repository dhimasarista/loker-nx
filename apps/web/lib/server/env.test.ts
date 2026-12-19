import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEV_KIOSK_TOKEN,
  DEV_QR_SECRET,
  getEnv,
  isSecureDeployment,
} from "./env";
import {
  createKioskQrToken,
  createPresenceToken,
  presenceCookieOptions,
  verifyPresence,
} from "./presence";

const SECRET = "s".repeat(32);

describe("getEnv", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("uses marked dev defaults outside production", () => {
    const env = getEnv({ NODE_ENV: "development" });
    expect(env.QR_SECRET).toBe(DEV_QR_SECRET);
    expect(env.KIOSK_TOKEN).toBe(DEV_KIOSK_TOKEN);
    expect(env.SEED_LOCKERS).toBe(6);
    expect(env.WIFI_NAME).toBe("");
  });

  it("refuses to start in production without secrets", () => {
    expect(() => getEnv({ NODE_ENV: "production" })).toThrow(/QR_SECRET/);
  });

  it("rejects secrets shorter than 32 characters", () => {
    expect(() =>
      getEnv({
        NODE_ENV: "production",
        QR_SECRET: "short",
        KIOSK_TOKEN: SECRET,
      }),
    ).toThrow(/minimal 32/);
  });

  it("parses optional values and treats blanks as unset", () => {
    const env = getEnv({
      NODE_ENV: "production",
      QR_SECRET: SECRET,
      KIOSK_TOKEN: SECRET,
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
        QR_SECRET: SECRET,
        KIOSK_TOKEN: SECRET,
        PUBLIC_BASE_URL: "nope",
      }),
    ).toThrow(/PUBLIC_BASE_URL/);
  });

  it("marks cookies Secure only behind https", () => {
    const base = { QR_SECRET: SECRET, KIOSK_TOKEN: SECRET };
    expect(isSecureDeployment(getEnv(base))).toBe(false);
    expect(
      isSecureDeployment(
        getEnv({ ...base, PUBLIC_BASE_URL: "https://loker.example" }),
      ),
    ).toBe(true);
    vi.stubEnv("PUBLIC_BASE_URL", "https://loker.example");
    expect(presenceCookieOptions().secure).toBe(true);
  });
});

describe("verifyPresence", () => {
  it("ignores missing and malformed cookies", () => {
    expect(verifyPresence(undefined, new Date())).toBeNull();
    expect(verifyPresence("garbage", new Date())).toBeNull();
  });

  it("never accepts a kiosk QR token as presence", () => {
    const now = new Date();
    expect(verifyPresence(createKioskQrToken(now).token, now)).toBeNull();
    expect(verifyPresence(createPresenceToken("kiosk-1", now), now)).toEqual({
      kioskId: "kiosk-1",
      expiresAt: new Date(now.getTime() + 600_000).toISOString(),
    });
  });
});

describe("DEMO_KIOSK", () => {
  it("is off unless set to true", () => {
    expect(getEnv({ NODE_ENV: "test" }).DEMO_KIOSK).toBe(false);
    expect(getEnv({ NODE_ENV: "test", DEMO_KIOSK: "yes" }).DEMO_KIOSK).toBe(
      false,
    );
    expect(getEnv({ NODE_ENV: "test", DEMO_KIOSK: "true" }).DEMO_KIOSK).toBe(
      true,
    );
  });
});
