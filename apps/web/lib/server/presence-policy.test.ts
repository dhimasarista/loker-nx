import { DEFAULT_PRESENCE, type PresenceSettings } from "@loker/core";
import { describe, expect, it } from "vitest";
import { KIOSK_ID, createGeoToken, createPresenceToken } from "./presence";
import { evaluatePresence, judgePosition } from "./presence-policy";

const NOW = new Date("2026-12-19T10:00:00Z");
const LAN = "192.168.1.40";
const none: PresenceSettings = { ...DEFAULT_PRESENCE, qr: false };
const input = (over: Partial<Parameters<typeof evaluatePresence>[1]> = {}) => ({
  qrToken: undefined,
  geoToken: undefined,
  ip: "203.0.113.9",
  now: NOW,
  ...over,
});
const all: PresenceSettings = {
  qr: true,
  network: { enabled: true, cidrs: ["192.168.1.0/24"] },
  gps: { enabled: true, lat: 1.1, lon: 104, radiusM: 100 },
};

describe("evaluatePresence", () => {
  it("requires nothing when every check is off", () => {
    const status = evaluatePresence(none, input());
    expect(status.required).toEqual([]);
    expect(status.ok).toBe(true);
  });

  it("QR only is the default", () => {
    expect(evaluatePresence(DEFAULT_PRESENCE, input()).missing).toEqual(["qr"]);
    const token = createPresenceToken(KIOSK_ID, NOW);
    expect(
      evaluatePresence(DEFAULT_PRESENCE, input({ qrToken: token })).ok,
    ).toBe(true);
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
    const settings: PresenceSettings = {
      ...all,
      qr: false,
      network: { enabled: false, cidrs: [] },
    };
    expect(evaluatePresence(settings, input()).missing).toEqual(["gps"]);
    const geoToken = createGeoToken(NOW);
    expect(evaluatePresence(settings, input({ geoToken })).ok).toBe(true);
    const later = new Date(NOW.getTime() + 6 * 60 * 1000);
    expect(evaluatePresence(settings, input({ geoToken, now: later })).ok).toBe(
      false,
    );
  });

  it("every enabled check must pass", () => {
    const status = evaluatePresence(all, input({ ip: LAN }));
    expect(status.required).toEqual(["qr", "network", "gps"]);
    expect(status.missing).toEqual(["qr", "gps"]);
    const full = evaluatePresence(
      all,
      input({
        ip: LAN,
        qrToken: createPresenceToken(KIOSK_ID, NOW),
        geoToken: createGeoToken(NOW),
      }),
    );
    expect(full.ok).toBe(true);
  });

  it("a QR token is not accepted as a geo token", () => {
    const settings: PresenceSettings = {
      ...all,
      qr: false,
      network: { enabled: false, cidrs: [] },
    };
    const token = createPresenceToken(KIOSK_ID, NOW);
    expect(evaluatePresence(settings, input({ geoToken: token })).ok).toBe(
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
