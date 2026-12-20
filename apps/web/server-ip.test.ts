import { describe, expect, it } from "vitest";
import { forwardedFor } from "./server-ip.mjs";

const trust = { trustProxy: true } as const;

describe("forwardedFor", () => {
  it("is the TCP peer when the proxy is not trusted, whatever the client sent", () => {
    expect(
      forwardedFor({
        peer: "203.0.113.9",
        headers: {
          "x-forwarded-for": "1.2.3.4",
          "cf-connecting-ip": "5.6.7.8",
        },
        trustProxy: false,
      }),
    ).toBe("203.0.113.9");
  });

  it("ignores forwarded headers from a peer that is not loopback", () => {
    expect(
      forwardedFor({
        peer: "203.0.113.9",
        headers: { "cf-connecting-ip": "5.6.7.8" },
        ...trust,
      }),
    ).toBe("203.0.113.9");
  });

  it("takes CF-Connecting-IP from a loopback proxy, ahead of X-Forwarded-For", () => {
    expect(
      forwardedFor({
        peer: "127.0.0.1",
        headers: {
          "cf-connecting-ip": "198.51.100.7",
          "x-forwarded-for": "6.6.6.6, 198.51.100.7",
        },
        ...trust,
      }),
    ).toBe("198.51.100.7");
  });

  it("falls back to the first X-Forwarded-For a local proxy set", () => {
    expect(
      forwardedFor({
        peer: "::1",
        headers: { "x-forwarded-for": "198.51.100.7, 10.0.0.1" },
        ...trust,
      }),
    ).toBe("198.51.100.7");
    expect(
      forwardedFor({
        peer: "::ffff:127.0.0.1",
        headers: { "x-forwarded-for": "198.51.100.7" },
        ...trust,
      }),
    ).toBe("198.51.100.7");
  });

  it("uses the peer when a loopback proxy sent nothing usable", () => {
    expect(forwardedFor({ peer: "127.0.0.1", headers: {}, ...trust })).toBe(
      "127.0.0.1",
    );
    expect(
      forwardedFor({
        peer: "127.0.0.1",
        headers: { "x-forwarded-for": "  ", "cf-connecting-ip": "" },
        ...trust,
      }),
    ).toBe("127.0.0.1");
  });
});
