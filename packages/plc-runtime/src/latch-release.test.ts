import type { LockerState } from "@loker/drivers";
import { describe, expect, it } from "vitest";
import {
  LATCH_GIVE_UP_MS,
  LATCH_NEVER_OPENED_MS,
  createLatchRelease,
} from "./latch-release.js";
import { captureLog, fakeClock, fixture } from "./test-support.js";

const door = (id: string, d: LockerState["door"]): LockerState[] => [
  { lockerId: id, door: d } as LockerState,
];

function setup() {
  const clock = fakeClock();
  const f = fixture(clock.now());
  const log = captureLog();
  const latch = createLatchRelease({ db: f.db, now: clock.now, log });
  return { ...f, clock, log, latch };
}

describe("latch release watch", () => {
  it("is ready only after the door was seen open and is closed again", () => {
    const t = setup();
    t.latch.watch("A02");
    expect(t.latch.ready(door("A02", "closed"))).toEqual([]);
    expect(t.latch.ready(door("A02", "open"))).toEqual([]);
    expect(t.latch.ready(door("A02", "closed"))).toEqual(["A02"]);
    expect(t.latch.ready(door("A02", "closed"))).toEqual([]);
  });

  it("releases a door never seen open after a safe wait", () => {
    const t = setup();
    t.latch.watch("A02");
    t.clock.advance(LATCH_NEVER_OPENED_MS);
    expect(t.latch.ready(door("A02", "closed"))).toEqual(["A02"]);
  });

  it("ignores a locker with a holder and drops a watch when one arrives", () => {
    const t = setup();
    t.latch.watch("A01");
    expect(t.latch.ready(door("A01", "open"))).toEqual([]);
    t.latch.watch("A02");
    // A user takes the empty locker meanwhile (the fixture holder moves to A02).
    t.db
      .prepare("UPDATE assignments SET locker_id = 'A02' WHERE id = 'fixture'")
      .run();
    t.latch.ready(door("A02", "open"));
    expect(t.latch.ready(door("A02", "closed"))).toEqual([]);
  });

  it("gives up with a warning when the door stays open", () => {
    const t = setup();
    t.latch.watch("A02");
    t.latch.ready(door("A02", "open"));
    t.clock.advance(LATCH_GIVE_UP_MS + 1);
    expect(t.latch.ready(door("A02", "closed"))).toEqual([]);
    expect(t.log.lines.some((l) => l.level === "warn")).toBe(true);
  });
});
