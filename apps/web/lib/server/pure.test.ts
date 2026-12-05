import { describe, expect, it } from "vitest";
import { formInt, formText } from "./form-data";
import {
  ERROR_STATUS,
  apiError,
  clientIp,
  isSameOrigin,
  rateLimitedResponse,
} from "./http";
import { isKioskAuthorized, tokensMatch } from "./kiosk-auth";
import { DEFAULT_AFTER_LOGIN, safeNextPath } from "./safe-next";

describe("safeNextPath", () => {
  it.each([
    ["/app/dashboard", "/app/dashboard"],
    ["/app/dashboard?tab=audit", "/app/dashboard?tab=audit"],
    ["//evil.example", DEFAULT_AFTER_LOGIN],
    ["/\\evil.example", DEFAULT_AFTER_LOGIN],
    ["https://evil.example", DEFAULT_AFTER_LOGIN],
    ["app/dashboard", DEFAULT_AFTER_LOGIN],
    ["/app\nx", DEFAULT_AFTER_LOGIN],
    ["", DEFAULT_AFTER_LOGIN],
    [`/${"a".repeat(600)}`, DEFAULT_AFTER_LOGIN],
  ])("%j -> %j", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });

  it("falls back for non-strings", () => {
    expect(safeNextPath(undefined)).toBe(DEFAULT_AFTER_LOGIN);
    expect(safeNextPath(42)).toBe(DEFAULT_AFTER_LOGIN);
  });
});

describe("http helpers", () => {
  it("maps every error code to the contract status", async () => {
    expect(ERROR_STATUS).toEqual({
      validation_failed: 400,
      unauthorized: 401,
      forbidden: 403,
      not_found: 404,
      conflict: 409,
      rate_limited: 429,
      device_offline: 503,
      internal: 500,
    });
    const response = apiError("conflict", "Bentrok");
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: { code: "conflict", message: "Bentrok" },
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("adds Retry-After to rate-limited responses", () => {
    const response = rateLimitedResponse(1500);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("2");
  });

  it("checks Origin against Host", () => {
    const headers = (h: Record<string, string>) => new Headers(h);
    expect(
      isSameOrigin(headers({ origin: "http://a:3000", host: "a:3000" })),
    ).toBe(true);
    expect(
      isSameOrigin(headers({ origin: "http://b:3000", host: "a:3000" })),
    ).toBe(false);
    expect(isSameOrigin(headers({ host: "a:3000" }))).toBe(false);
    expect(isSameOrigin(headers({ origin: "null", host: "a:3000" }))).toBe(
      false,
    );
  });

  it("takes the first forwarded IP or 'local'", () => {
    expect(
      clientIp(new Headers({ "x-forwarded-for": "10.0.0.2, 10.0.0.1" })),
    ).toBe("10.0.0.2");
    expect(clientIp(new Headers())).toBe("local");
  });
});

describe("kiosk auth", () => {
  const expected = "k".repeat(40);

  it("compares tokens of any length", () => {
    expect(tokensMatch(expected, expected)).toBe(true);
    expect(tokensMatch(expected, "short")).toBe(false);
  });

  it("needs an exact Bearer header", () => {
    const check = (value?: string) =>
      isKioskAuthorized(
        new Headers(value ? { authorization: value } : {}),
        expected,
      );
    expect(check(`Bearer ${expected}`)).toBe(true);
    expect(check(`bearer ${expected}`)).toBe(false);
    expect(check(expected)).toBe(false);
    expect(check("Bearer ")).toBe(false);
    expect(check()).toBe(false);
  });
});

describe("form-data helpers", () => {
  it("reads text and whole numbers", () => {
    const data = new FormData();
    data.set("name", "Loker");
    data.set("n", " 12 ");
    data.set("bad", "1.5");
    data.set("file", new Blob(["x"]));
    expect(formText(data, "name")).toBe("Loker");
    expect(formText(data, "missing")).toBe("");
    expect(formText(data, "file")).toBe("");
    expect(formInt(data, "n")).toBe(12);
    expect(formInt(data, "bad")).toBeNaN();
  });
});
