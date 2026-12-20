import { createLocker, openDatabase } from "@loker/core";
import {
  ModbusDriver,
  ModbusServerDriver,
  type LockerDriver,
} from "@loker/drivers";
import { describe, expect, it } from "vitest";
import {
  LOCKER_MAP_RELOAD_MS,
  createDriverManager,
  type ClosableModbusClient,
} from "./drivers.js";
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

describe("createDriverManager (modbus)", () => {
  function client(): ClosableModbusClient & { closed: number } {
    return {
      closed: 0,
      async writeCoil() {},
      async readDiscreteInputs(_address, length) {
        return Array.from({ length }, () => false);
      },
      close() {
        this.closed++;
      },
    };
  }

  it("builds a ModbusDriver over the shared client and closes it", async () => {
    const clock = fakeClock();
    const { db } = fixture(clock.now(), 2);
    const modbusClient = client();
    const manager = createDriverManager({
      db,
      config: { driver: "modbus", simAutoCloseMs: 0 },
      now: clock.now,
      log: captureLog(),
      modbusClient,
    });
    expect(await manager.getDriver()).toBeInstanceOf(ModbusDriver);
    manager.close();
    expect(modbusClient.closed).toBe(1);
  });

  it("requires a client", () => {
    const clock = fakeClock();
    expect(() =>
      createDriverManager({
        db: openDatabase(":memory:"),
        config: { driver: "modbus", simAutoCloseMs: 0 },
        now: clock.now,
        log: captureLog(),
      }),
    ).toThrow(/Modbus client/);
  });

  it("keeps the previous driver when a rebuild fails", async () => {
    const clock = fakeClock();
    const { db } = fixture(clock.now(), 1);
    const log = captureLog();
    const manager = createDriverManager({
      db,
      config: { driver: "modbus", simAutoCloseMs: 0 },
      now: clock.now,
      log,
      modbusClient: client(),
    });
    const first = await manager.getDriver();
    // Inputs 0 and 5000 span more than one FC02 read: ModbusDriver refuses.
    addLocker(db, "Z99", 4, clock.now(), 5000);
    clock.advance(LOCKER_MAP_RELOAD_MS);
    expect(await manager.getDriver()).toBe(first);
    expect(log.lines.map((l) => l.level)).toContain("error");
  });
});

describe("DriverManager raw io", () => {
  it("serves the simulator by address and counts the loaded lockers", async () => {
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
    await io.writeCoil(1, true);
    expect(await io.readDiscreteInputs(0, 2)).toEqual([false, true]);
    manager.close();
  });

  it("hands out the shared Modbus client even with no lockers", async () => {
    const clock = fakeClock();
    const db = openDatabase(":memory:");
    const client: ClosableModbusClient = {
      writeCoil: async () => undefined,
      readDiscreteInputs: async () => [],
      close: () => undefined,
    };
    const manager = createDriverManager({
      db,
      config: { driver: "modbus", simAutoCloseMs: 0 },
      now: clock.now,
      log: captureLog(),
      modbusClient: client,
    });
    expect(await manager.getRawIo()).toBe(client);
    expect(await manager.getDriver()).toBeNull();
  });
});

describe("DriverManager in Modbus server mode", () => {
  it("feeds the locker map into the one shared server driver", async () => {
    const clock = fakeClock();
    const { db } = fixture(clock.now(), 2);
    const server = new ModbusServerDriver();
    const manager = createDriverManager({
      db,
      config: { driver: "modbus-server", simAutoCloseMs: 0 },
      now: clock.now,
      log: captureLog(),
      modbusServer: server,
    });
    expect(await manager.getDriver()).toBe(server);
    expect(manager.lockersLoaded()).toBe(2);
    server.vector.getCoil(0, 1);
    const state = await server.readState();
    expect(state.ok && state.states.map((s) => s.lockerId)).toEqual([
      "A01",
      "A02",
    ]);
    addLocker(db, "Z99", 5, clock.now());
    clock.advance(LOCKER_MAP_RELOAD_MS);
    expect(await manager.getDriver()).toBe(server);
    expect(manager.lockersLoaded()).toBe(3);
    expect(await manager.getRawIo()).toBe(server);
  });

  it("needs the server driver and closes it", async () => {
    const clock = fakeClock();
    const { db } = fixture(clock.now(), 1);
    const base = {
      db,
      config: { driver: "modbus-server" as const, simAutoCloseMs: 0 },
      now: clock.now,
      log: captureLog(),
    };
    expect(() => createDriverManager(base)).toThrow(/modbus-server/);
    const server = new ModbusServerDriver();
    const manager = createDriverManager({ ...base, modbusServer: server });
    await manager.getDriver();
    server.vector.getCoil(0, 1);
    const pending = server.unlock("A01");
    manager.close();
    expect(await pending).toMatchObject({ ok: false, code: "offline" });
  });

  it("feeds the lockers in use into the IN_USE bits of CMD", async () => {
    const clock = fakeClock();
    const { db } = fixture(clock.now(), 2);
    const server = new ModbusServerDriver();
    const manager = createDriverManager({
      db,
      config: { driver: "modbus-server", simAutoCloseMs: 0 },
      now: clock.now,
      log: captureLog(),
      modbusServer: server,
    });
    await manager.getDriver();
    manager.refreshIndicators();
    // A01 in use = bit 1, A02 free = bit 3 clear.
    expect(server.registers().cmd & 0x7fff).toBe(0b10);
    // No time limit: still in use days later.
    clock.advance(2 * 24 * 60 * 60 * 1000);
    manager.refreshIndicators();
    expect(server.registers().cmd & 0x7fff).toBe(0b10);
  });

  it("refreshes no indicators for the other drivers", () => {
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
