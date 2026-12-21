import { describe, expect, it } from "vitest";
import { RATE_LIMITS, isLocalClientIp } from "./rate-limit.js";

describe("isLocalClientIp", () => {
  it.each([
    "local",
    "127.0.0.1",
    "127.8.9.10",
    "::1",
    "::ffff:127.0.0.1",
    "10.0.0.5",
    "172.16.0.1",
    "172.31.255.254",
    "192.168.16.20",
    "169.254.10.10",
    "fc00::1",
    "fd12:3456::9",
    "fe80::1",
    "::ffff:192.168.1.7",
  ])("treats %s as local", (ip) => {
    expect(isLocalClientIp(ip)).toBe(true);
  });

  it.each([
    "8.8.8.8",
    "203.0.113.9",
    "172.15.0.1",
    "172.32.0.1",
    "192.169.0.1",
    "11.0.0.1",
    "2606:4700::1111",
    "::ffff:8.8.8.8",
    "unknown",
    "",
    "10.0.0.5, 8.8.8.8",
    "10.0.0",
    "999.1.1.1",
    "localhost",
  ])("does not treat %j as local", (ip) => {
    expect(isLocalClientIp(ip)).toBe(false);
  });
});

describe("locker rate limit policy", () => {
  it("has no limit for admin locker commands", () => {
    expect(Object.keys(RATE_LIMITS)).not.toContain("unlock");
  });
});
