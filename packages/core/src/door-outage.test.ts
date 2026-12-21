import { describe, expect, it } from "vitest";
import {
  applyDoorStates,
  getActiveAssignment,
  listEventsAfter,
  listLockers,
  markPlcOffline,
} from "./index.js";
import { addUser, at, freshDb, holdLocker } from "./test-helpers.js";

type Door = "open" | "closed" | "unknown";
const door = (db: ReturnType<typeof freshDb>, state: Door, ms = 0) =>
  applyDoorStates(db, [{ lockerId: "A01", door: state }], at(ms));
const kinds = (db: ReturnType<typeof freshDb>) =>
  listEventsAfter(db, 0).map((e) => e.kind);

describe("door states across a PLC outage", () => {
  it("an outage with unchanged doors writes no door events", () => {
    const db = freshDb(2);
    door(db, "closed");
    const before = kinds(db);
    markPlcOffline(db, "the PLC closed the S7 connection", at(1000));
    expect(listLockers(db)[0]?.door).toBe("unknown");
    expect(door(db, "closed", 6000)).toBe(0);
    expect(listLockers(db)[0]?.door).toBe("closed");
    expect(kinds(db)).toEqual([...before, "plc_offline"]);
  });

  it("a door opened during the outage gives one open event", () => {
    const db = freshDb(2);
    door(db, "closed");
    markPlcOffline(db, "x", at(1000));
    expect(door(db, "open", 6000)).toBe(1);
    expect(door(db, "open", 6200)).toBe(0);
    expect(kinds(db).filter((k) => k === "door_open")).toHaveLength(1);
  });

  it("open before and closed after the outage: one closed event, the assignment moves once", () => {
    const db = freshDb(2);
    const user = addUser(db, "ani@example.com");
    holdLocker(db, user.id, "A01", "depositing");
    door(db, "open");
    markPlcOffline(db, "x", at(1000));
    expect(door(db, "closed", 6000)).toBe(1);
    expect(getActiveAssignment(db, user.id)?.phase).toBe("stored");
    expect(door(db, "closed", 6200)).toBe(0);
    expect(kinds(db).filter((k) => k === "door_closed")).toHaveLength(1);
  });

  it("never closes an assignment from unknown: open, outage, open again changes nothing", () => {
    const db = freshDb(2);
    const user = addUser(db, "ani@example.com");
    holdLocker(db, user.id, "A01", "depositing");
    door(db, "open");
    markPlcOffline(db, "x", at(1000));
    expect(door(db, "open", 6000)).toBe(0);
    expect(getActiveAssignment(db, user.id)?.phase).toBe("depositing");
  });

  it("a locker never read before has no last known state: unknown -> closed is no close", () => {
    const db = freshDb(2);
    const user = addUser(db, "ani@example.com");
    holdLocker(db, user.id, "A01", "depositing");
    expect(door(db, "closed", 1)).toBe(1);
    expect(getActiveAssignment(db, user.id)?.phase).toBe("depositing");
  });
});
