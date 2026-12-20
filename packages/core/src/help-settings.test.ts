import { describe, expect, it } from "vitest";
import {
  DEFAULT_HELP,
  DEFAULT_HELP_NOTE,
  getHelpSettings,
  helpLines,
  listAudit,
  saveHelpSettings,
} from "./index.js";
import { freshDb, T0 } from "./test-helpers.js";

describe("help settings", () => {
  it("defaults to the title alone", () => {
    const db = freshDb(1);
    expect(getHelpSettings(db)).toEqual(DEFAULT_HELP);
    expect(DEFAULT_HELP.title).toBe("Butuh bantuan?");
  });

  it("trims, cleans phone numbers, saves and audits", () => {
    const db = freshDb(1);
    const result = saveHelpSettings(
      db,
      {
        title: "  ",
        contactName: " Pak Joko ",
        phone: "+62 812-3456 789",
        whatsapp: "0812 3456",
        email: " petugas@gedung.id ",
        hours: "08.00 - 17.00",
      },
      "admin-1",
      T0,
    );
    expect(result).toMatchObject({ ok: true });
    expect(getHelpSettings(db)).toEqual({
      title: "Butuh bantuan?",
      contactName: "Pak Joko",
      phone: "+628123456789",
      whatsapp: "08123456",
      email: "petugas@gedung.id",
      hours: "08.00 - 17.00",
      note: "",
    });
    expect(listAudit(db, 1)[0]).toMatchObject({ action: "help_save" });
  });

  it("rejects bad phone numbers, emails and long texts", () => {
    const db = freshDb(1);
    for (const bad of [
      { phone: "0812abc" },
      { whatsapp: "62+812" },
      { email: "nope" },
      { note: "x".repeat(241) },
      { title: "x".repeat(61) },
    ]) {
      expect(saveHelpSettings(db, bad, "a", T0)).toMatchObject({
        code: "validation_failed",
      });
    }
    expect(getHelpSettings(db)).toEqual(DEFAULT_HELP);
  });

  it("falls back to the defaults on a damaged row and ignores junk", () => {
    const db = freshDb(1);
    db.prepare(
      "INSERT INTO app_settings (key, value, updated_at) VALUES ('help', '{', ?)",
    ).run(T0.toISOString());
    expect(getHelpSettings(db)).toEqual(DEFAULT_HELP);
    db.prepare("UPDATE app_settings SET value = ? WHERE key = 'help'").run(
      JSON.stringify({ title: "", phone: 12, note: "Lantai 1" }),
    );
    expect(getHelpSettings(db)).toEqual({ ...DEFAULT_HELP, note: "Lantai 1" });
  });
});

describe("helpLines", () => {
  it("shows the default line when nothing is filled", () => {
    expect(helpLines(DEFAULT_HELP)).toEqual([
      { key: "note", label: "", value: DEFAULT_HELP_NOTE, large: false },
    ]);
  });

  it("shows only filled fields in order, phone numbers large", () => {
    const lines = helpLines({
      ...DEFAULT_HELP,
      note: "Lantai 1",
      whatsapp: "0812",
      contactName: "Joko",
      email: " ",
    });
    expect(lines.map((l) => [l.key, l.large])).toEqual([
      ["contactName", false],
      ["whatsapp", true],
      ["note", false],
    ]);
    expect(lines[1]).toMatchObject({ label: "WhatsApp", value: "0812" });
  });
});
