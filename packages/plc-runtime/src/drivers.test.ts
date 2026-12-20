import { createLocker, openDatabase } from "@loker/core";
import { S7Driver, type LockerDriver, type S7Link } from "@loker/drivers";
import { describe, expect, it } from "vitest";
import { LOCKER_MAP_RELOAD_MS, createDriverManager } from "./drivers.js";
import type { Scheduler } from "./scheduler.js";
import { AutoCloseSimulator } from "./sim-driver.js";
import { captureLog, fakeClock, fixture } from "./test-support.js";

/** Collects scheduled callbacks so the test fires them by hand. */
function manualScheduler() {
  const jobs: { fn: () => void; ms: number; cancelled: boolean }[] = [];
  const schedule: Scheduler = (fn, ms) => {
    const job = { fn, ms, cancelled: false };
    jobs.push(job);
    return () => {
      job.cancelled = true;
    };
  };
  const runAll = () => {
    for (const job of jobs.splice(0)) if (!job.cancelled) job.fn();
  };
  return { schedule, jobs, runAll };
}

async function doors(driver: LockerDriver) {
  const state = await driver.readState();
  if (!state.ok) throw new Error(state.message);
  return Object.fromEntries(state.states.map((s) => [s.lockerId, s.door]));
}

function addLocker(
  db: ReturnType<typeof fixture>["db"],
  id: string,
  n: number,
  now: Date,
  doorInput = n,
) {
  const result = createLocker(
    db,
    { id, label: id, plcAddress: { coil: n, doorInput } },
    "admin",
    now,
  );
  if (!result.ok) throw new Error(result.message);
}

describe("AutoCloseSimulator", () => {
  it("closes the door after autoCloseMs", async () => {
    const timers = manualScheduler();
    const driver = new AutoCloseSimulator({
      lockerIds: ["A01"],
      autoCloseMs: 5000,
      schedule: timers.schedule,
    });
    await driver.unlock("A01");
    expect(await doors(driver)).toEqual({ A01: "open" });
    expect(timers.jobs[0]?.ms).toBe(5000);
    timers.runAll();
    expect(await doors(driver)).toEqual({ A01: "closed" });
  });

  it("restarts the timer on a second unlock and cancels on dispose", async () => {
    const timers = manualScheduler();
    const driver = new AutoCloseSimulator({
      lockerIds: ["A01"],
      autoCloseMs: 5000,
      schedule: timers.schedule,
    });
    await driver.unlock("A01");
    await driver.unlock("A01");
    expect(timers.jobs.map((j) => j.cancelled)).toEqual([true, false]);
    driver.dispose();
    timers.runAll();
    expect(await doors(driver)).toEqual({ A01: "open" });
  });

  it("leaves the door open when autoCloseMs is 0", async () => {
    const timers = manualScheduler();
    const driver = new AutoCloseSimulator({
      lockerIds: ["A01"],
      autoCloseMs: 0,
      schedule: timers.schedule,
    });
    await driver.unlock("A01");
    expect(timers.jobs).toEqual([]);
  });
});

describe("createDriverManager (simulated)", () => {
  function setup() {
    const clock = fakeClock();
    const { db } = fixture(clock.now(), 2);
    const timers = manualScheduler();
    const log = captureLog();
    const manager = createDriverManager({
      db,
      config: { driver: "simulated", simAutoCloseMs: 5000 },
      now: clock.now,
      log,
      schedule: timers.schedule,
    });
    return { db, clock, manager, log };
  }

  it("builds a simulator from the db lockers", async () => {
    const t = setup();
    const driver = await t.manager.getDriver();
    expect(driver).toBeInstanceOf(AutoCloseSimulator);
    expect(await doors(driver!)).toEqual({
      A01: "closed",
      A02: "closed",
    });
  });

  it("reloads the map every 5 s and keeps unchanged door states", async () => {
    const t = setup();
    const first = (await t.manager.getDriver()) as AutoCloseSimulator;
    await first.unlock("A01");

    addLocker(t.db, "B01", 5, t.clock.now());
    expect(await t.manager.getDriver()).toBe(first);

    t.clock.advance(LOCKER_MAP_RELOAD_MS);
    const second = (await t.manager.getDriver()) as AutoCloseSimulator;
    expect(second).not.toBe(first);
    expect(await doors(second)).toEqual({
      A01: "open",
      A02: "closed",
      B01: "closed",
    });

    t.clock.advance(LOCKER_MAP_RELOAD_MS);
    expect(await t.manager.getDriver()).toBe(second);
    t.manager.close();
  });

  it("returns null when there are no lockers", async () => {
    const clock = fakeClock();
    const manager = createDriverManager({
      db: openDatabase(":memory:"),
      config: { driver: "simulated", simAutoCloseMs: 0 },
      now: clock.now,
      log: captureLog(),
    });
    expect(await manager.getDriver()).toBeNull();
  });
});

/** An S7 driver over a data block that always answers. */
function s7Driver(): { driver: S7Driver; block: Map<number, number> } {
  const block = new Map<number, number>();
  const link: S7Link = {
    connect: async () => undefined,
    readWords: async (_db, offsets) => offsets.map((o) => block.get(o) ?? 0),
    writeWord: async (_db, offset, value) => {
      block.set(offset, value);
    },
    close: async () => undefined,
  };
  const driver = new S7Driver({
    link,
    db: 10,
    cmdOffset: 0,
    fbOffset: 2,
    pollMs: 200,
  });
  return { driver, block };
}

describe("DriverManager raw io", () => {
  it("serves the simulator by slot and counts the loaded lockers", async () => {
    const clock = fakeClock();
    const { db } = fixture(clock.now(), 2);
    const manager = createDriverManager({
      db,
      config: { driver: "simulated", simAutoCloseMs: 0 },
      now: clock.now,
      log: captureLog(),
    });
    expect(manager.lockersLoaded()).toBe(0);
    const io = await manager.getRawIo();
    expect(manager.lockersLoaded()).toBe(2);
    await io.requestOpen(1);
    expect(await io.readDoorBits(0, 2)).toEqual([false, true]);
    manager.close();
  });

  it("hands out the shared S7 driver even with no lockers", async () => {
    const clock = fakeClock();
    const { driver } = s7Driver();
    const manager = createDriverManager({
      db: openDatabase(":memory:"),
      config: { driver: "s7", simAutoCloseMs: 0 },
      now: clock.now,
      log: captureLog(),
      s7: driver,
    });
    expect(await manager.getRawIo()).toBe(driver);
    expect(await manager.getDriver()).toBeNull();
  });
});

describe("DriverManager with the S7 driver", () => {
  it("feeds the locker map into the one shared S7 driver", async () => {
    const clock = fakeClock();
    const { db } = fixture(clock.now(), 2);
    const { driver } = s7Driver();
    const manager = createDriverManager({
      db,
      config: { driver: "s7", simAutoCloseMs: 0 },
      now: clock.now,
      log: captureLog(),
      s7: driver,
    });
    expect(await manager.getDriver()).toBe(driver);
    expect(manager.lockersLoaded()).toBe(2);
    await driver.exchange();
    const state = await driver.readState();
    expect(state.ok && state.states.map((s) => s.lockerId)).toEqual([
      "A01",
      "A02",
    ]);
    addLocker(db, "Z99", 5, clock.now());
    clock.advance(LOCKER_MAP_RELOAD_MS);
    expect(await manager.getDriver()).toBe(driver);
    expect(manager.lockersLoaded()).toBe(3);
  });

  it("needs the S7 driver", () => {
    const clock = fakeClock();
    expect(() =>
      createDriverManager({
        db: openDatabase(":memory:"),
        config: { driver: "s7", simAutoCloseMs: 0 },
        now: clock.now,
        log: captureLog(),
      }),
    ).toThrow(/needs an S7 driver/);
  });

  it("keeps the previous map when a stored locker sits past slot 5", async () => {
    const clock = fakeClock();
    const { db } = fixture(clock.now(), 1);
    const log = captureLog();
    const { driver } = s7Driver();
    const manager = createDriverManager({
      db,
      config: { driver: "s7", simAutoCloseMs: 0 },
      now: clock.now,
      log,
      s7: driver,
    });
    await manager.getDriver();
    // Written by an older version: core refuses slots past 5 today.
    db.prepare(
      "INSERT INTO lockers (id, label, coil, door_input, status) VALUES ('Z99', 'Z99', 6, 6, 'available')",
    ).run();
    clock.advance(LOCKER_MAP_RELOAD_MS);
    expect(await manager.getDriver()).toBe(driver);
    expect(manager.lockersLoaded()).toBe(1);
    expect(log.lines.map((l) => l.level)).toContain("error");
  });

  it("feeds the lockers in use into the IN_USE bits of CMD", async () => {
    const clock = fakeClock();
    const { db } = fixture(clock.now(), 2);
    const { driver, block } = s7Driver();
    const manager = createDriverManager({
      db,
      config: { driver: "s7", simAutoCloseMs: 0 },
      now: clock.now,
      log: captureLog(),
      s7: driver,
    });
    await manager.getDriver();
    manager.refreshIndicators();
    // A01 in use = bit 1, A02 free = bit 3 clear.
    expect(driver.registers().cmd & 0x7fff).toBe(0b10);
    await driver.exchange();
    expect(block.get(0)! & 0x7fff).toBe(0b10);
    // No time limit: still in use days later.
    clock.advance(2 * 24 * 60 * 60 * 1000);
    manager.refreshIndicators();
    expect(driver.registers().cmd & 0x7fff).toBe(0b10);
    manager.close();
  });

  it("refreshes no indicators for the simulator", () => {
    const clock = fakeClock();
    const { db } = fixture(clock.now(), 1);
    const manager = createDriverManager({
      db,
      config: { driver: "simulated", simAutoCloseMs: 0 },
      now: clock.now,
      log: captureLog(),
    });
    expect(() => manager.refreshIndicators()).not.toThrow();
  });
});
