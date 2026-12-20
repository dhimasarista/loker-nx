import {
  DEFAULT_HELP_NOTE,
  createUser,
  listAudit,
  openDatabase,
  saveHelpSettings,
  seedLockers,
  type Database,
} from "@loker/core";
import { describe, expect, it } from "vitest";
import { adminSaveHelp, helpFromForm } from "./hmi-help";
import { HMI_STATUS_RATE, hmiStatusForIp, loadHmiStatus } from "./hmi-status";

const NOW = new Date("2026-12-20T09:00:00Z");

function freshDb(lockers = 6): Database {
  const db = openDatabase(":memory:");
  seedLockers(db, lockers, NOW);
  return db;
}

describe("loadHmiStatus", () => {
  it("lists the lockers and the default help line", () => {
    const status = loadHmiStatus(freshDb());
    expect(status.lockers).toHaveLength(6);
    expect(status.lockers[0]).toEqual({
      id: "A01",
      label: "Loker A01",
      state: "available",
    });
    expect(status.help.title).toBe("Butuh bantuan?");
    expect(status.help.lines).toEqual([
      { key: "note", label: "", value: DEFAULT_HELP_NOTE, large: false },
    ]);
  });

  it("carries saved help texts and nothing about users", () => {
    const db = freshDb();
    createUser(
      db,
      {
        email: "budi@example.test",
        name: "Budi",
        passwordHash: "x",
        role: "user",
      },
      NOW,
    );
    saveHelpSettings(db, { phone: "0778 123", title: "Bantuan" }, "admin", NOW);
    const status = loadHmiStatus(db);
    expect(status.help.title).toBe("Bantuan");
    expect(status.help.lines).toEqual([
      { key: "phone", label: "Telepon", value: "0778123", large: true },
    ]);
    expect(JSON.stringify(status)).not.toContain("budi");
  });
});

describe("hmiStatusForIp", () => {
  it("answers until the per-IP limit, then asks to wait", () => {
    const db = freshDb();
    for (let i = 0; i < HMI_STATUS_RATE.limit; i++) {
      expect(hmiStatusForIp(db, "1.1.1.1", NOW).ok).toBe(true);
    }
    const refused = hmiStatusForIp(db, "1.1.1.1", NOW);
    expect(refused.ok).toBe(false);
    expect(refused.ok === false && refused.retryAfterMs).toBeGreaterThan(0);
    expect(hmiStatusForIp(db, "2.2.2.2", NOW).ok).toBe(true);
  });
});

describe("adminSaveHelp", () => {
  const form = (values: Record<string, string>) =>
    helpFromForm((key) => values[key] ?? "");

  it("refuses a non-admin and saves nothing", () => {
    const db = freshDb();
    const state = adminSaveHelp(
      db,
      { id: "u1", role: "user" },
      form({ phone: "0811" }),
      NOW,
    );
    expect(state).toEqual({ status: "error", message: "Admins only" });
    expect(loadHmiStatus(db).help.lines[0]?.key).toBe("note");
  });

  it("surfaces the core validation message", () => {
    const db = freshDb();
    const state = adminSaveHelp(
      db,
      { id: "a1", role: "admin" },
      form({ phone: "call me" }),
      NOW,
    );
    expect(state.status).toBe("error");
    expect(state.status === "error" && state.message).toContain("phone");
  });

  it("saves, audits as help_save, and the HMI status picks it up", () => {
    const db = freshDb();
    const state = adminSaveHelp(
      db,
      { id: "a1", role: "admin" },
      form({ whatsapp: "+62 812-3456", hours: "08.00-17.00" }),
      NOW,
    );
    expect(state.status).toBe("ok");
    expect(loadHmiStatus(db).help.lines.map((l) => l.key)).toEqual([
      "whatsapp",
      "hours",
    ]);
    expect(listAudit(db, 5).some((e) => e.action === "help_save")).toBe(true);
  });
});
