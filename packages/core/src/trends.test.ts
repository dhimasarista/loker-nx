import { describe, expect, it } from "vitest";
import { openDatabase } from "./database.js";
import {
  assignLocker,
  createUser,
  dataSince,
  lockersInUseAt,
  releaseOwnLocker,
  setUserDisabled,
  usersRegisteredByDay,
} from "./index.js";
import { addUser, at, DAY, freshDb, T0 } from "./test-helpers.js";

const HOUR = 60 * 60 * 1000;

function userAt(db: ReturnType<typeof freshDb>, email: string, when: Date) {
  const result = createUser(
    db,
    { email, name: email, passwordHash: "x", role: "user" },
    when,
  );
  if (!result.ok) throw new Error(result.message);
  return result.value;
}

describe("lockersInUseAt", () => {
  it("counts rentals running at the moment, released ones until release", () => {
    const db = freshDb(3);
    const a = addUser(db, "a@x.io");
    const b = addUser(db, "b@x.io");
    assignLocker(
      db,
      { userId: a.id, lockerId: "A01", days: 2, actor: a.id },
      at(0),
    );
    assignLocker(
      db,
      { userId: b.id, lockerId: "A02", days: 2, actor: b.id },
      at(2 * HOUR),
    );
    releaseOwnLocker(db, b.id, at(5 * HOUR));

    expect(lockersInUseAt(db, at(-HOUR))).toBe(0);
    expect(lockersInUseAt(db, at(0))).toBe(1);
    expect(lockersInUseAt(db, at(3 * HOUR))).toBe(2);
    expect(lockersInUseAt(db, at(5 * HOUR))).toBe(1);
    expect(lockersInUseAt(db, at(2 * DAY))).toBe(0);
  });
});

describe("usersRegisteredByDay", () => {
  it("buckets accounts into rolling 24-hour windows ending now, disabled included", () => {
    const db = freshDb(1);
    const admin = addUser(db, "admin@x.io", "admin");
    const now = at(3 * DAY);
    userAt(db, "old@x.io", at(-DAY));
    userAt(db, "d1@x.io", at(DAY + HOUR));
    const gone = userAt(db, "d1b@x.io", at(2 * DAY - HOUR));
    userAt(db, "d2@x.io", now);
    setUserDisabled(db, admin, gone.id, true, now);

    const days = usersRegisteredByDay(db, now, 3);

    expect(days).toEqual([
      { dayStart: at(0).toISOString(), count: 0 },
      { dayStart: at(DAY).toISOString(), count: 2 },
      { dayStart: at(2 * DAY).toISOString(), count: 1 },
    ]);
  });

  it("puts an account made exactly at a window edge in the earlier window", () => {
    const db = freshDb(1);
    const now = at(2 * DAY);
    userAt(db, "edge@x.io", at(DAY));

    expect(usersRegisteredByDay(db, now, 2).map((d) => d.count)).toEqual([
      1, 0,
    ]);
  });

  it("rejects a window count outside 1 to 90", () => {
    const db = freshDb(1);
    expect(() => usersRegisteredByDay(db, T0, 0)).toThrow(RangeError);
    expect(() => usersRegisteredByDay(db, T0, 91)).toThrow(RangeError);
    expect(() => usersRegisteredByDay(db, T0, 1.5)).toThrow(RangeError);
  });
});

describe("dataSince", () => {
  it("is null on an empty database", () => {
    expect(dataSince(openDatabase(":memory:"))).toBeNull();
  });

  it("is the oldest account or audit entry", () => {
    const db = freshDb(1);
    expect(dataSince(db)).toBe(T0.toISOString());

    userAt(db, "early@x.io", at(-3 * DAY));
    expect(dataSince(db)).toBe(at(-3 * DAY).toISOString());
  });
});
