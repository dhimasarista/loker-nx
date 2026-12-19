import { describe, expect, it } from "vitest";
import {
  distanceMeters,
  ipInCidrs,
  isValidCidr,
  normalizeIp,
} from "./presence-rules.js";

describe("distanceMeters", () => {
  it("is zero for the same point", () => {
    const p = { lat: 1.1, lon: 104 };
    expect(distanceMeters(p, p)).toBe(0);
  });

  it("measures about 111 m per 0.001 degree of latitude", () => {
    const d = distanceMeters({ lat: 1.1, lon: 104 }, { lat: 1.101, lon: 104 });
    expect(d).toBeGreaterThan(110);
    expect(d).toBeLessThan(112);
  });
});

describe("cidr", () => {
  it("validates entries", () => {
    expect(isValidCidr("192.168.1.0/24")).toBe(true);
    expect(isValidCidr("10.0.0.5")).toBe(true);
    expect(isValidCidr("192.168.1.0/33")).toBe(false);
    expect(isValidCidr("192.168.1/24")).toBe(false);
    expect(isValidCidr("abc")).toBe(false);
  });

  it("matches inside the subnet only", () => {
    expect(ipInCidrs("192.168.1.77", ["192.168.1.0/24"])).toBe(true);
    expect(ipInCidrs("192.168.2.1", ["192.168.1.0/24"])).toBe(false);
    expect(ipInCidrs("10.0.0.9", ["192.168.1.0/24", "10.0.0.0/8"])).toBe(true);
    expect(ipInCidrs("203.0.113.7", ["192.168.1.0/24"])).toBe(false);
  });

  it("handles IPv4-mapped IPv6 and rejects non-IPv4", () => {
    expect(normalizeIp("::ffff:192.168.1.5")).toBe("192.168.1.5");
    expect(ipInCidrs("::ffff:192.168.1.5", ["192.168.1.0/24"])).toBe(true);
    expect(ipInCidrs("2001:db8::1", ["192.168.1.0/24"])).toBe(false);
    expect(ipInCidrs("local", ["0.0.0.0/0"])).toBe(false);
  });

  it("matches a single host and /0", () => {
    expect(ipInCidrs("10.0.0.5", ["10.0.0.5"])).toBe(true);
    expect(ipInCidrs("10.0.0.6", ["10.0.0.5"])).toBe(false);
    expect(ipInCidrs("8.8.8.8", ["0.0.0.0/0"])).toBe(true);
  });
});
