import { describe, expect, it } from "vitest";
import { getEnv, isSecureDeployment } from "./env";

describe("getEnv", () => {
  it("defaults to six lockers and needs no secret to start", () => {
    expect(getEnv({ NODE_ENV: "development" }).SEED_LOCKERS).toBe(6);
    expect(getEnv({ NODE_ENV: "production" }).SEED_LOCKERS).toBe(6);
  });

  it("parses optional values and treats blanks as unset", () => {
    const env = getEnv({
      NODE_ENV: "production",
      SEED_LOCKERS: "4",
      PUBLIC_BASE_URL: "",
      ADMIN_EMAIL: "  ",
    });
    expect(env.SEED_LOCKERS).toBe(4);
    expect(env.PUBLIC_BASE_URL).toBeUndefined();
    expect(env.ADMIN_EMAIL).toBeUndefined();
  });

  it("rejects an invalid PUBLIC_BASE_URL", () => {
    expect(() => getEnv({ PUBLIC_BASE_URL: "nope" })).toThrow(
      /PUBLIC_BASE_URL/,
    );
  });

  it("rejects a negative SEED_LOCKERS", () => {
    expect(() => getEnv({ SEED_LOCKERS: "-1" })).toThrow(/SEED_LOCKERS/);
  });

  it("marks cookies Secure only behind https", () => {
    expect(isSecureDeployment(getEnv({}))).toBe(false);
    expect(
      isSecureDeployment(getEnv({ PUBLIC_BASE_URL: "https://loker.example" })),
    ).toBe(true);
  });
});
