import {
  appendEvent,
  applyDoorStates,
  createUser,
  openDatabase,
  recordHeartbeat,
  seedLockers,
  setLockerDisabled,
  type Database,
} from "@loker/core";
import { describe, expect, it } from "vitest";
import { holdLocker } from "@/test/helpers";
import { loadMonitor } from "./monitor-data";

const TZ = "Asia/Jakarta";
const NOW = new Date("2026-12-18T07:00:00.000Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(NOW.getTime() - ms);

function setup(lockers = 4): Database {
  const db = openDatabase(":memory:");
  seedLockers(db, lockers, ago(48 * HOUR));
  return db;
}

function user(db: Database, email: string) {
  const created = createUser(
    db,
    { email, name: "Rahasia Orang", passwordHash: "x", role: "user" },
    ago(48 * HOUR),
  );
  if (!created.ok) throw new Error(created.message);
  return created.value;
}

describe("loadMonitor", () => {
  it("summarises lockers, users, phases and activity from real rows", () => {
    const db = setup(4);
    const a = user(db, "a@x.io");
    const b = user(db, "b@x.io");
    // A01: stored 20 h ago. A02: Simpan scan now, door still open.
    holdLocker(db, a, "A01", "stored", ago(20 * HOUR));
    holdLocker(db, b, "A02", "depositing", NOW);
    setLockerDisabled(db, "A04", true, "system", NOW);
    recordHeartbeat(db, true, NOW);
    applyDoorStates(db, [{ lockerId: "A02", door: "open" }], NOW);

    const data = loadMonitor(db, NOW, TZ);

    expect(data.counts).toEqual({
      total: 4,
      inUse: 2,
      available: 1,
      disabled: 1,
      doorsOpen: 1,
      users: 2,
    });
    expect(data.tiles.map((t) => [t.id, t.status, t.door, t.phase])).toEqual([
      ["A01", "assigned", "closed", "stored"],
      ["A02", "assigned", "open", "depositing"],
      ["A03", "available", "unknown", null],
      ["A04", "disabled", "unknown", null],
    ]);
    expect(data.activity.map((x) => x.text)).toEqual([
      "Loker A02 dipakai",
      "Loker A01 terisi",
      "Loker A01 dipakai",
    ]);
    expect(data.activity[0]!.time).toBe("14:00");
    expect(data.attention).toBe("doors");
    expect(data.system).toEqual({
      plcOnline: true,
      plcKnown: true,
      plcOfflineSince: null,
    });
    expect(data.updated).toBe("14:00:00");
    expect(data.usage).toHaveLength(24);
    expect(data.usage.at(-1)).toEqual({ hour: "14:00", count: 2 });
    // Records start 48 h ago: a 24 h comparison exists, a 7-day one does not.
    expect(data.trends.inUseDayAgo).toBe(0);
    expect(data.trends.newUsersWeek).toBeNull();
    expect(data.trends.registrations).toHaveLength(14);
    expect(data.trends.registrations[11]).toBe(2);
    expect(data.trends.registrations.reduce((n, x) => n + x, 0)).toBe(2);
    expect(JSON.stringify(data)).not.toMatch(/Rahasia|a@x\.io|b@x\.io/);
    expect(JSON.stringify(data)).not.toContain(a.barcode);
  });

  it("counts a locker as free again once the second door closing releases it", () => {
    const db = setup(2);
    const a = user(db, "a@x.io");
    holdLocker(db, a, "A01", "retrieving", ago(HOUR));
    applyDoorStates(db, [{ lockerId: "A01", door: "open" }], ago(HOUR));
    applyDoorStates(db, [{ lockerId: "A01", door: "closed" }], ago(HOUR));
    recordHeartbeat(db, true, NOW);

    const data = loadMonitor(db, NOW, TZ);

    expect(data.counts.inUse).toBe(0);
    expect(data.tiles[0]).toMatchObject({ status: "available", phase: null });
    expect(data.activity[0]!.text).toBe("Loker A01 dilepas");
  });

  it("compares with a day ago and counts the week once the data is old enough", () => {
    const db = openDatabase(":memory:");
    seedLockers(db, 2, ago(10 * DAY));
    const created = createUser(
      db,
      { email: "old@x.io", name: "Lama", passwordHash: "x", role: "user" },
      ago(9 * DAY),
    );
    if (!created.ok) throw new Error(created.message);
    const fresh = createUser(
      db,
      { email: "new@x.io", name: "Baru", passwordHash: "x", role: "user" },
      ago(2 * DAY),
    );
    if (!fresh.ok) throw new Error(fresh.message);
    holdLocker(db, created.value, "A01", "stored", ago(30 * HOUR));

    const { trends } = loadMonitor(db, NOW, TZ);

    expect(trends.inUseDayAgo).toBe(1);
    expect(trends.newUsersWeek).toBe(1);
  });

  it("puts the system first when the PLC is offline, with the time it went", () => {
    const db = setup(2);
    recordHeartbeat(db, false, NOW);
    appendEvent(db, { lockerId: null, kind: "plc_offline" }, ago(HOUR));

    const data = loadMonitor(db, NOW, TZ);

    expect(data.attention).toBe("system");
    expect(data.system).toMatchObject({
      plcOnline: false,
      plcKnown: true,
      plcOfflineSince: "13:00",
    });
  });

  it("reports an unknown PLC when no loop ever ran and hides the empty chart", () => {
    const db = setup(2);

    const data = loadMonitor(db, NOW, TZ);

    expect(data.system).toEqual({
      plcOnline: false,
      plcKnown: false,
      plcOfflineSince: null,
    });
    expect(data.attention).toBe("system");
    expect(data.usage).toEqual([]);
    expect(data.activity).toEqual([]);
  });

  it("asks for no attention when there are no lockers at all", () => {
    const db = setup(0);
    const data = loadMonitor(db, NOW, TZ);
    expect(data.tiles).toEqual([]);
    expect(data.attention).toBeNull();
    // An empty database has no past to compare with.
    expect(data.trends.inUseDayAgo).toBeNull();
    expect(data.trends.newUsersWeek).toBeNull();
  });

  it("asks for no attention when everything is online and shut", () => {
    const db = setup(1);
    recordHeartbeat(db, true, NOW);
    applyDoorStates(db, [{ lockerId: "A01", door: "closed" }], NOW);
    expect(loadMonitor(db, NOW, TZ).attention).toBeNull();
  });
});
