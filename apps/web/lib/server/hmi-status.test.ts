import {
  DEFAULT_HELP_NOTE,
  applyDoorStates,
  createUser,
  listAudit,
  openDatabase,
  saveHelpSettings,
  seedLockers,
  type Database,
} from "@loker/core";
import { describe, expect, it } from "vitest";
import { adminSaveHelp, helpFromForm } from "./hmi-help";
import {
  HMI_READ_RATE,
  hitHmiReadLimit,
  loadHmiHelp,
  loadHmiLockers,
} from "./hmi-status";

const NOW = new Date("2026-12-20T09:00:00Z");

function freshDb(lockers = 6): Database {
  const db = openDatabase(":memory:");
  seedLockers(db, lockers, NOW);
  return db;
}

describe("loadHmiLockers", () => {
  it("lists the lockers with label and state only", () => {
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
    const { lockers } = loadHmiLockers(db);
    expect(lockers).toHaveLength(6);
    expect(lockers[0]).toEqual({
      id: "A01",
      label: "LOKER-01",
      state: "available",
    });
    expect(JSON.stringify(lockers)).not.toContain("budi");
  });
});

describe("loadHmiHelp", () => {
  it("returns the default title and line when nothing is saved", () => {
    expect(loadHmiHelp(freshDb())).toEqual({
      title: "Butuh bantuan?",
      lines: [{ label: "", value: DEFAULT_HELP_NOTE, large: false }],
    });
  });

  it("carries saved texts as label, value, large", () => {
    const db = freshDb();
    saveHelpSettings(db, { phone: "0778 123", title: "Bantuan" }, "admin", NOW);
    expect(loadHmiHelp(db)).toEqual({
      title: "Bantuan",
      lines: [{ label: "Telepon", value: "0778123", large: true }],
    });
  });
});

describe("hitHmiReadLimit", () => {
  it("allows the budget per IP, then asks to wait", () => {
    const db = freshDb();
    for (let i = 0; i < HMI_READ_RATE.limit; i++) {
      expect(hitHmiReadLimit(db, "1.1.1.1", NOW).allowed).toBe(true);
    }
    const refused = hitHmiReadLimit(db, "1.1.1.1", NOW);
    expect(refused.allowed).toBe(false);
    expect(hitHmiReadLimit(db, "2.2.2.2", NOW).allowed).toBe(true);
  });
});

describe("hitHmiReadLimit for local clients", () => {
  it.each(["local", "127.0.0.1", "::1", "192.168.16.40", "10.1.2.3"])(
    "never limits %s",
    (ip) => {
      const db = freshDb();
      for (let i = 0; i < HMI_READ_RATE.limit * 3; i++) {
        expect(hitHmiReadLimit(db, ip, NOW).allowed).toBe(true);
      }
    },
  );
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
    expect(loadHmiHelp(db).lines[0]?.value).toBe(DEFAULT_HELP_NOTE);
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

  it("saves, audits as help_save, and the HMI help picks it up", () => {
    const db = freshDb();
    const state = adminSaveHelp(
      db,
      { id: "a1", role: "admin" },
      form({ whatsapp: "+62 812-3456", hours: "08.00-17.00" }),
      NOW,
    );
    expect(state.status).toBe("ok");
    expect(loadHmiHelp(db).lines.map((l) => l.label)).toEqual([
      "WhatsApp",
      "Jam layanan",
    ]);
    expect(listAudit(db, 5).some((e) => e.action === "help_save")).toBe(true);
  });
});

describe("loadHmiLockers door warning", () => {
  it("is an empty list with no open door", () => {
    expect(loadHmiLockers(freshDb(), NOW).doorWarning).toEqual([]);
  });

  it("names the lockers whose door stayed open past the limit", () => {
    const db = freshDb();
    applyDoorStates(db, [{ lockerId: "A03", door: "open" }], NOW);
    const later = new Date(NOW.getTime() + 61_000);
    expect(loadHmiLockers(db, later).doorWarning).toEqual(["LOKER-03"]);
    expect(loadHmiLockers(db, later).lockers).toHaveLength(6);
  });
});
