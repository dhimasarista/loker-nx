import { describe, expect, it } from "vitest";
import {
  BARCODE_ALPHABET,
  backfillBarcodes,
  findUserByBarcode,
  generateBarcode,
  listAudit,
  newUniqueBarcode,
  normalizeBarcode,
  regenerateBarcode,
} from "./index.js";
import { addUser, freshDb, T0 } from "./test-helpers.js";

describe("generateBarcode", () => {
  it("is LK plus 10 characters from the alphabet", () => {
    for (let i = 0; i < 50; i++) {
      const code = generateBarcode();
      expect(code).toMatch(/^LK[A-HJ-NP-Z2-9]{10}$/);
    }
    expect(BARCODE_ALPHABET).not.toMatch(/[01IO]/);
    expect(generateBarcode(() => 0)).toBe("LKAAAAAAAAAA");
  });
});

describe("normalizeBarcode", () => {
  it("trims the scanner suffix, whitespace and case", () => {
    expect(normalizeBarcode(" lkabcdefgh23\r\n")).toBe("LKABCDEFGH23");
    expect(normalizeBarcode("LKABCDEFGH23\t")).toBe("LKABCDEFGH23");
    expect(normalizeBarcode("LK ABCDE FGH23")).toBe("LKABCDEFGH23");
  });

  it("refuses anything this system does not issue", () => {
    for (const bad of [
      "",
      "LK",
      "LKABCDEFGH2",
      "LKABCDEFGH234",
      "XXABCDEFGH23",
      "LKABCDEFGH01",
    ]) {
      expect(normalizeBarcode(bad)).toBeNull();
    }
  });
});

describe("user barcodes", () => {
  it("gives every new user a unique code and finds them by it", () => {
    const db = freshDb(1);
    const a = addUser(db, "a@x.io");
    const b = addUser(db, "b@x.io");
    expect(a.barcode).toMatch(/^LK/);
    expect(a.barcode).not.toBe(b.barcode);
    expect(findUserByBarcode(db, `${a.barcode.toLowerCase()}\n`)?.id).toBe(
      a.id,
    );
    expect(findUserByBarcode(db, "LKZZZZZZZZZZ")).toBeNull();
    expect(findUserByBarcode(db, "nonsense")).toBeNull();
  });

  it("retries on a collision and gives up after too many", () => {
    const db = freshDb(1);
    const a = addUser(db, "a@x.io");
    db.prepare("UPDATE users SET barcode = 'LKAAAAAAAAAA' WHERE id = ?").run(
      a.id,
    );
    let calls = 0;
    // First code collides, then everything is "B".
    const random = () => (calls++ < 10 ? 0 : 1);
    expect(newUniqueBarcode(db, random)).toBe("LKBBBBBBBBBB");
    expect(() => newUniqueBarcode(db, () => 0)).toThrow(/unused barcode/);
  });

  it("backfills users without a code and nothing else", () => {
    const db = freshDb(1);
    const a = addUser(db, "a@x.io");
    const b = addUser(db, "b@x.io");
    db.prepare("UPDATE users SET barcode = NULL WHERE id = ?").run(a.id);
    expect(backfillBarcodes(db)).toBe(1);
    expect(backfillBarcodes(db)).toBe(0);
    const row = db
      .prepare("SELECT barcode FROM users WHERE id = ?")
      .get(a.id) as { barcode: string };
    expect(normalizeBarcode(row.barcode)).toBe(row.barcode);
    expect(findUserByBarcode(db, b.barcode)?.id).toBe(b.id);
  });

  it("the unique index refuses a duplicate code", () => {
    const db = freshDb(1);
    const a = addUser(db, "a@x.io");
    const b = addUser(db, "b@x.io");
    expect(() =>
      db
        .prepare("UPDATE users SET barcode = ? WHERE id = ?")
        .run(a.barcode, b.id),
    ).toThrow(/UNIQUE/);
  });
});

describe("regenerateBarcode", () => {
  it("replaces the code, kills the old one and audits", () => {
    const db = freshDb(1);
    const admin = addUser(db, "admin@x.io", "admin");
    const user = addUser(db, "u@x.io");
    const result = regenerateBarcode(db, user.id, admin, T0);
    if (!result.ok) throw new Error(result.message);
    expect(result.value.barcode).not.toBe(user.barcode);
    expect(findUserByBarcode(db, user.barcode)).toBeNull();
    expect(findUserByBarcode(db, result.value.barcode)?.id).toBe(user.id);
    expect(listAudit(db, 1)[0]).toMatchObject({
      action: "barcode_regenerate",
      actor: "admin@x.io",
      detail: "u@x.io",
    });
  });

  it("is admin only and needs a real user", () => {
    const db = freshDb(1);
    const admin = addUser(db, "admin@x.io", "admin");
    const user = addUser(db, "u@x.io");
    expect(regenerateBarcode(db, admin.id, user, T0)).toMatchObject({
      code: "forbidden",
    });
    expect(regenerateBarcode(db, "ghost", admin, T0)).toMatchObject({
      code: "not_found",
    });
  });
});
