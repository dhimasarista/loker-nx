import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRESENCE,
  getPresenceSettings,
  savePresenceSettings,
  type PresenceSettings,
} from "./presence-settings.js";
import { freshDb } from "./test-helpers.js";

const NOW = new Date("2026-12-19T10:00:00Z");
const base: PresenceSettings = {
  network: { enabled: true, cidrs: ["192.168.1.0/24"] },
  gps: { enabled: true, lat: 1.1, lon: 104, radiusM: 100 },
};
const gps = (lat: number | null, lon: number | null, radiusM: number) => ({
  enabled: true,
  lat,
  lon,
  radiusM,
});

describe("presence settings", () => {
  it("defaults to every check off", () => {
    expect(getPresenceSettings(freshDb(0))).toEqual(DEFAULT_PRESENCE);
    expect(DEFAULT_PRESENCE.network.enabled).toBe(false);
    expect(DEFAULT_PRESENCE.gps.enabled).toBe(false);
  });

  it("ignores the qr field of a row saved before it was removed", () => {
    const db = freshDb(0);
    db.prepare(
      "INSERT INTO app_settings (key, value, updated_at) VALUES ('presence', ?, 'x')",
    ).run(JSON.stringify({ qr: true, ...base }));
    const settings = getPresenceSettings(db);
    expect(settings).toEqual(base);
    expect(settings).not.toHaveProperty("qr");
  });

  it("audits all off when no check is on", () => {
    const db = freshDb(0);
    expect(savePresenceSettings(db, DEFAULT_PRESENCE, "a", NOW).ok).toBe(true);
    const row = db.prepare("SELECT detail FROM audit_log").get() as {
      detail: string;
    };
    expect(row.detail).toBe("all off");
  });

  it("saves, reads back and audits", () => {
    const db = freshDb(0);
    expect(savePresenceSettings(db, base, "admin-1", NOW).ok).toBe(true);
    expect(getPresenceSettings(db)).toEqual(base);
    const audit = db.prepare("SELECT action, detail FROM audit_log").all() as {
      action: string;
      detail: string;
    }[];
    expect(audit.map((a) => ({ ...a }))).toEqual([
      { action: "presence_settings_save", detail: "on: network, gps" },
    ]);
  });

  it.each([
    [
      "network on without a subnet",
      { ...base, network: { enabled: true, cidrs: [] } },
    ],
    ["a bad subnet", { ...base, network: { enabled: true, cidrs: ["nope"] } }],
    ["gps on without a point", { ...base, gps: gps(null, null, 100) }],
    ["latitude out of range", { ...base, gps: gps(91, 0, 100) }],
    ["a tiny radius", { ...base, gps: gps(1, 1, 1) }],
    ["a huge radius", { ...base, gps: gps(1, 1, 99999) }],
  ])("rejects %s and saves nothing", (_name, input) => {
    const db = freshDb(0);
    expect(savePresenceSettings(db, input, "a", NOW).ok).toBe(false);
    expect(getPresenceSettings(db)).toEqual(DEFAULT_PRESENCE);
  });

  it("a damaged row falls back to the default", () => {
    const db = freshDb(0);
    db.prepare(
      "INSERT INTO app_settings (key, value, updated_at) VALUES ('presence', '{oops', 'x')",
    ).run();
    expect(getPresenceSettings(db)).toEqual(DEFAULT_PRESENCE);
  });
});
