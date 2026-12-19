import { DEFAULT_PRESENCE, type PresenceSettings } from "@loker/core";
import { createSignedToken } from "@loker/signed-token";
import { describe, expect, it } from "vitest";
import { getEnv } from "./env";
import { createGeoToken } from "./presence";
import { evaluatePresence, judgePosition } from "./presence-policy";

const NOW = new Date("2026-12-19T10:00:00Z");
const LAN = "192.168.1.40";
const none: PresenceSettings = DEFAULT_PRESENCE;
const input = (over: Partial<Parameters<typeof evaluatePresence>[1]> = {}) => ({
  geoToken: undefined,
  ip: "203.0.113.9",
  now: NOW,
  ...over,
});
const all: PresenceSettings = {
  network: { enabled: true, cidrs: ["192.168.1.0/24"] },
  gps: { enabled: true, lat: 1.1, lon: 104, radiusM: 100 },
};
const gpsOnly: PresenceSettings = {
  ...all,
  network: { enabled: false, cidrs: [] },
};

describe("evaluatePresence", () => {
  it("requires nothing by default", () => {
    const status = evaluatePresence(none, input());
    expect(status.required).toEqual([]);
    expect(status.ok).toBe(true);
  });

  it("network passes only from the site subnet", () => {
    const settings: PresenceSettings = {
      ...none,
      network: { enabled: true, cidrs: ["192.168.1.0/24"] },
    };
    expect(evaluatePresence(settings, input({ ip: LAN })).ok).toBe(true);
    const off = evaluatePresence(settings, input());
    expect(off.ok).toBe(false);
    expect(off.missing).toEqual(["network"]);
  });

  it("gps needs a fresh geo token", () => {
    expect(evaluatePresence(gpsOnly, input()).missing).toEqual(["gps"]);
    const geoToken = createGeoToken(NOW);
    expect(evaluatePresence(gpsOnly, input({ geoToken })).ok).toBe(true);
    const later = new Date(NOW.getTime() + 6 * 60 * 1000);
    expect(evaluatePresence(gpsOnly, input({ geoToken, now: later })).ok).toBe(
      false,
    );
  });

  it("every enabled check must pass", () => {
    const status = evaluatePresence(all, input({ ip: LAN }));
    expect(status.required).toEqual(["network", "gps"]);
    expect(status.missing).toEqual(["gps"]);
    const full = evaluatePresence(
      all,
      input({ ip: LAN, geoToken: createGeoToken(NOW) }),
    );
    expect(full.ok).toBe(true);
  });

  it("a token signed for another purpose is not accepted as a geo token", () => {
    const token = createSignedToken({
      purpose: "other",
      subject: "near",
      secret: getEnv().PRESENCE_SECRET,
      now: NOW,
      ttlSeconds: 60,
    });
    expect(evaluatePresence(gpsOnly, input({ geoToken: token })).ok).toBe(
      false,
    );
  });
});

describe("judgePosition", () => {
  const near = { lat: 1.1004, lon: 104, accuracyM: 20 };

  it("accepts a precise report inside the radius", () => {
    expect(judgePosition(all, near)).toEqual({ ok: true });
  });

  it("rejects one outside the radius, naming the distance", () => {
    const verdict = judgePosition(all, { lat: 1.102, lon: 104, accuracyM: 20 });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.message).toMatch(/m dari lokasi/);
  });

  it("rejects a report less precise than the radius", () => {
    const verdict = judgePosition(all, { ...near, accuracyM: 500 });
    expect(verdict.ok).toBe(false);
  });

  it("rejects nonsense and a disabled check", () => {
    expect(judgePosition(all, { lat: NaN, lon: 0, accuracyM: 1 }).ok).toBe(
      false,
    );
    expect(judgePosition(all, { lat: 95, lon: 0, accuracyM: 1 }).ok).toBe(
      false,
    );
    expect(judgePosition(none, near).ok).toBe(false);
  });
});
