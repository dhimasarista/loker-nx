import { describe, expect, it } from "vitest";
import {
  applyDoorStates,
  listDoorWarnings,
  markPlcOffline,
  scanBarcode,
} from "./index.js";
import { addUser, at, freshDb, plcUp } from "./test-helpers.js";

type Db = ReturnType<typeof freshDb>;
type Door = "open" | "closed" | "unknown";
const door = (db: Db, id: string, state: Door, ms = 0) =>
  applyDoorStates(db, [{ lockerId: id, door: state }], at(ms));
const warn = (db: Db, ms: number) => listDoorWarnings(db, at(ms));
const S = 1000;

describe("door open warning", () => {
  it("is empty at start and for a door first seen open", () => {
    const db = freshDb(2);
    expect(warn(db, 0)).toEqual([]);
    door(db, "A01", "open", 0);
    expect(warn(db, 59 * S)).toEqual([]);
  });

  it("starts at the limit (default 60 s) and names the locker", () => {
    const db = freshDb(2);
    door(db, "A01", "open", 0);
    expect(warn(db, 60 * S)).toEqual(["LOKER-01"]);
  });

  it("an old row with the door open counts from its first reading, not from before", () => {
    const db = freshDb(2);
    db.prepare("UPDATE lockers SET door = 'open', last_door = 'open'").run();
    expect(warn(db, 3600 * S)).toEqual([]);
    door(db, "A01", "open", 3600 * S);
    expect(warn(db, 3600 * S + 59 * S)).toEqual([]);
    expect(warn(db, 3660 * S)).toEqual(["LOKER-01"]);
  });

  it("clears only after the door has been shut for the hold time", () => {
    const db = freshDb(2);
    door(db, "A01", "open", 0);
    door(db, "A01", "closed", 100 * S);
    expect(warn(db, 101 * S)).toEqual(["LOKER-01"]);
    expect(warn(db, 102 * S + 999)).toEqual(["LOKER-01"]);
    expect(warn(db, 103 * S)).toEqual([]);
  });

  it("a door shut and opened again within the hold keeps the warning", () => {
    const db = freshDb(2);
    door(db, "A01", "open", 0);
    door(db, "A01", "closed", 100 * S);
    door(db, "A01", "open", 101 * S);
    expect(warn(db, 102 * S)).toEqual(["LOKER-01"]);
  });

  it("a short opening never warns, also after it was shut", () => {
    const db = freshDb(2);
    door(db, "A01", "open", 0);
    door(db, "A01", "closed", 30 * S);
    expect(warn(db, 31 * S)).toEqual([]);
    expect(warn(db, 200 * S)).toEqual([]);
  });

  it("an unknown door (PLC offline) is not a warning", () => {
    const db = freshDb(2);
    door(db, "A01", "open", 0);
    markPlcOffline(db, "x", at(10 * S));
    expect(warn(db, 120 * S)).toEqual([]);
  });

  it("a door that stayed open across an outage warns once the PLC is back", () => {
    const db = freshDb(2);
    door(db, "A01", "open", 0);
    markPlcOffline(db, "x", at(10 * S));
    door(db, "A01", "open", 120 * S);
    expect(warn(db, 120 * S)).toEqual(["LOKER-01"]);
  });

  it("lists every locker that is open too long, in order", () => {
    const db = freshDb(3);
    door(db, "A02", "open", 0);
    door(db, "A01", "open", 0);
    door(db, "A03", "open", 50 * S);
    expect(warn(db, 70 * S)).toEqual(["LOKER-01", "LOKER-02"]);
  });

  it("reads DOOR_OPEN_WARN_S and DOOR_CLEAR_HOLD_S from the settings", () => {
    const db = freshDb(2);
    db.prepare(
      "INSERT INTO plc_settings (key, value, updated_at) VALUES ('DOOR_OPEN_WARN_S', '20', 'x'), ('DOOR_CLEAR_HOLD_S', '0', 'x')",
    ).run();
    door(db, "A01", "open", 0);
    expect(warn(db, 20 * S)).toEqual(["LOKER-01"]);
    door(db, "A01", "closed", 25 * S);
    expect(warn(db, 25 * S)).toEqual([]);
  });

  it("an out of range setting falls back to the default", () => {
    const db = freshDb(2);
    db.prepare(
      "INSERT INTO plc_settings (key, value, updated_at) VALUES ('DOOR_OPEN_WARN_S', '5', 'x')",
    ).run();
    door(db, "A01", "open", 0);
    expect(warn(db, 30 * S)).toEqual([]);
    expect(warn(db, 60 * S)).toEqual(["LOKER-01"]);
  });

  it("writes no events of its own", () => {
    const db = freshDb(2);
    expect(door(db, "A01", "open", 0)).toBe(1);
    expect(door(db, "A01", "open", 100 * S)).toBe(0);
  });

  it("scanBarcode is refused with door_open while a warning is active", () => {
    const db = freshDb(2);
    const user = addUser(db, "ani@example.com");
    plcUp(db, at(100 * S));
    door(db, "A01", "open", 0);
    const result = scanBarcode(db, user.barcode, "store", null, at(100 * S));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("door_open");
  });
});
