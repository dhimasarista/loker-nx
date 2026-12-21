import { isLocalClientIp } from "@loker/core";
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

describe("which clients count as local (no rate limit for lockers)", () => {
  const local = (input: Parameters<typeof forwardedFor>[0]) =>
    isLocalClientIp(forwardedFor(input));

  it("treats a kiosk on loopback with no proxy headers as local", () => {
    expect(local({ peer: "127.0.0.1", headers: {}, trustProxy: false })).toBe(
      true,
    );
    expect(local({ peer: "::1", headers: {}, trustProxy: true })).toBe(true);
  });

  it("treats a LAN peer as local", () => {
    expect(
      local({ peer: "192.168.16.40", headers: {}, trustProxy: true }),
    ).toBe(true);
  });

  it("does not treat a tunnel request with a public CF-Connecting-IP as local", () => {
    expect(
      local({
        peer: "127.0.0.1",
        headers: { "cf-connecting-ip": "203.0.113.9" },
        trustProxy: true,
      }),
    ).toBe(false);
  });

  it("does not treat a tunnel request as local when the client IP is missing", () => {
    expect(
      local({
        peer: "127.0.0.1",
        headers: { "cf-ray": "8a1b2c3d4e5f-SIN" },
        trustProxy: true,
      }),
    ).toBe(false);
  });

  it("ignores forged headers from a public peer", () => {
    const headers = {
      "x-forwarded-for": "192.168.1.5",
      "cf-connecting-ip": "127.0.0.1",
    };
    expect(local({ peer: "203.0.113.9", headers, trustProxy: true })).toBe(
      false,
    );
    expect(local({ peer: "203.0.113.9", headers, trustProxy: false })).toBe(
      false,
    );
  });

  it("ignores forged headers from a LAN peer that is not loopback", () => {
    expect(
      forwardedFor({
        peer: "192.168.16.50",
        headers: { "cf-connecting-ip": "8.8.8.8" },
        trustProxy: true,
      }),
    ).toBe("192.168.16.50");
  });

  it("does not let a public visitor pose as local through the tunnel", () => {
    expect(
      local({
        peer: "127.0.0.1",
        headers: {
          "cf-connecting-ip": "203.0.113.9",
          "x-forwarded-for": "127.0.0.1",
        },
        trustProxy: true,
      }),
    ).toBe(false);
  });
});
