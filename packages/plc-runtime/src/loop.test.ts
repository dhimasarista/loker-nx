import {
  COMMAND_TTL_MS,
  onChange,
  getPlcStatus,
  listEventsAfter,
  listLockers,
  markCommandSent,
} from "@loker/core";
import {
  SimulatedDriver,
  failure,
  type LockerDriver,
  type ReadStateResult,
  type UnlockResult,
} from "@loker/drivers";
import { describe, expect, it, vi } from "vitest";
import { HEARTBEAT_EVERY_MS, createPlcLoop } from "./loop.js";
import {
  captureLog,
  command,
  eventKinds,
  fakeClock,
  fixture,
  requestA01,
} from "./test-support.js";

function setup(driver: LockerDriver | null = sim()) {
  const clock = fakeClock();
  const f = fixture(clock.now());
  const log = captureLog();
  const loop = createPlcLoop({
    db: f.db,
    getDriver: async () => driver,
    now: clock.now,
    log,
  });
  return { ...f, clock, log, loop, driver };
}

function sim(): SimulatedDriver {
  return new SimulatedDriver({ lockerIds: ["A01", "A02", "A03"] });
}

function door(db: ReturnType<typeof setup>["db"], id: string): string {
  return listLockers(db).find((l) => l.id === id)?.door ?? "missing";
}

/** Driver whose unlock fails with io_error; the door state is scripted. */
function ioErrorDriver(doorAfter: "open" | "closed"): LockerDriver {
  let unlocked = false;
  return {
    async unlock(): Promise<UnlockResult> {
      unlocked = true;
      return failure("io_error", "reply lost");
    },
    async readState(): Promise<ReadStateResult> {
      const a01 = unlocked ? doorAfter : "closed";
      return {
        ok: true,
        states: [
          { lockerId: "A01", door: a01 },
          { lockerId: "A02", door: "closed" },
          { lockerId: "A03", door: "closed" },
        ],
      };
    },
  };
}

describe("loop tick", () => {
  it("runs pending -> sent -> done and records door_open", async () => {
    const t = setup();
    const id = requestA01(t, t.clock.now());
    await t.loop.tick();
    expect(command(t.db, id).status).toBe("done");
    await t.loop.tick();
    expect(door(t.db, "A01")).toBe("open");
    expect(eventKinds(t.db)).toContain("door_open");
  });

  it("writes a heartbeat every tick", async () => {
    const t = setup();
    await t.loop.tick();
    await t.loop.tick();
    const status = getPlcStatus(t.db, t.clock.now());
    expect(status).toMatchObject({ online: true, loopRunning: true });
  });

  it("rewrites the heartbeat at most once a second while nothing changes", async () => {
    const t = setup();
    await t.loop.tick();
    await t.loop.tick(); // the PLC state changed after the first read: one more beat
    const first = getPlcStatus(t.db, t.clock.now()).seenAt;
    t.clock.advance(HEARTBEAT_EVERY_MS - 200);
    await t.loop.tick();
    expect(getPlcStatus(t.db, t.clock.now()).seenAt).toBe(first);
    t.clock.advance(200);
    await t.loop.tick();
    const later = getPlcStatus(t.db, t.clock.now()).seenAt;
    expect(later).not.toBe(first);
    expect(later).toBe(t.clock.now().toISOString());
  });

  it("beats at once when the PLC link state changes", async () => {
    const driver = sim();
    const t = setup(driver);
    await t.loop.tick();
    t.clock.advance(200);
    driver.setOffline(true);
    await t.loop.tick();
    await t.loop.tick();
    expect(getPlcStatus(t.db, t.clock.now()).seenAt).toBe(
      t.clock.now().toISOString(),
    );
    expect(getPlcStatus(t.db, t.clock.now()).online).toBe(false);
  });

  it("never sends an expired command", async () => {
    const driver = sim();
    const unlocked: string[] = [];
    driver.unlock = async (lockerId) => {
      unlocked.push(lockerId);
      return { ok: true };
    };
    const t = setup(driver);
    const id = requestA01(t, t.clock.now());
    t.clock.advance(COMMAND_TTL_MS + 1);
    await t.loop.tick();
    expect(command(t.db, id).status).toBe("expired");
    expect(unlocked).toEqual([]);
  });

  it("closes an io_error as done when the door turns out open", async () => {
    const t = setup(ioErrorDriver("open"));
    const id = requestA01(t, t.clock.now());
    await t.loop.tick();
    expect(command(t.db, id).status).toBe("done");
  });

  it("closes an io_error as failed when the door stayed shut", async () => {
    const t = setup(ioErrorDriver("closed"));
    const id = requestA01(t, t.clock.now());
    await t.loop.tick();
    expect(command(t.db, id)).toMatchObject({
      status: "failed",
      error: "io_error",
    });
  });

  it("fails a stuck door with the driver code", async () => {
    const driver = sim();
    driver.setStuck("A01", true);
    const t = setup(driver);
    const id = requestA01(t, t.clock.now());
    await t.loop.tick();
    expect(command(t.db, id)).toMatchObject({
      status: "failed",
      error: "door_stuck",
    });
  });

  it("fails the command when unlock throws, and keeps going", async () => {
    const driver = sim();
    driver.unlock = async () => {
      throw new Error("boom");
    };
    const t = setup(driver);
    const id = requestA01(t, t.clock.now());
    await t.loop.tick();
    expect(command(t.db, id)).toMatchObject({
      status: "failed",
      error: "runtime_error",
    });
  });

  it("marks the PLC offline once and writes no door events on recovery when nothing changed", async () => {
    const driver = sim();
    const t = setup(driver);
    await t.loop.tick();
    const before = eventKinds(t.db).length;

    driver.setOffline(true);
    await t.loop.tick();
    await t.loop.tick();
    await t.loop.tick();
    const offline = eventKinds(t.db).slice(before);
    expect(offline).toEqual(["plc_offline"]);
    expect(door(t.db, "A01")).toBe("unknown");
    await t.loop.tick();
    expect(getPlcStatus(t.db, t.clock.now()).online).toBe(false);

    driver.setOffline(false);
    await t.loop.tick();
    expect(eventKinds(t.db).slice(before + 1)).toEqual([]);
    expect(door(t.db, "A01")).toBe("closed");
    expect(t.log.lines.map((l) => l.message)).toContain("PLC offline");
  });

  it("signals a change when a door, the PLC state or a command result changed, not on a repeat", async () => {
    const driver = sim();
    const t = setup(driver);
    let signals = 0;
    const off = onChange(() => signals++);
    await t.loop.tick();
    const afterFirst = signals;
    expect(afterFirst).toBeGreaterThan(0);
    await t.loop.tick();
    await t.loop.tick();
    expect(signals).toBe(afterFirst);

    const id = requestA01(t, t.clock.now());
    await t.loop.tick();
    expect(command(t.db, id).status).toBe("done");
    expect(signals).toBeGreaterThan(afterFirst);
    const afterCommand = signals;
    await t.loop.tick();
    expect(signals).toBeGreaterThanOrEqual(afterCommand);

    const before = signals;
    driver.setOffline(true);
    await t.loop.tick();
    expect(signals).toBe(before + 1);
    await t.loop.tick();
    expect(signals).toBe(before + 1);
    driver.setOffline(false);
    await t.loop.tick();
    expect(signals).toBe(before + 2);
    off();
  });

  it("only heartbeats when there is no driver (no lockers)", async () => {
    const t = setup(null);
    await t.loop.tick();
    expect(getPlcStatus(t.db, t.clock.now())).toMatchObject({
      online: false,
      loopRunning: true,
    });
    expect(eventKinds(t.db)).toEqual([]);
  });

  it("survives a failing tick", async () => {
    const t = setup();
    let calls = 0;
    const loop = createPlcLoop({
      db: t.db,
      getDriver: async () => {
        calls++;
        if (calls === 1) throw new Error("db busy");
        return sim();
      },
      now: t.clock.now,
      log: t.log,
    });
    await loop.tick();
    await loop.tick();
    expect(t.log.lines).toContainEqual({
      level: "error",
      message: "tick failed",
    });
    expect(getPlcStatus(t.db, t.clock.now()).loopRunning).toBe(true);
  });

  it("joins a running tick instead of overlapping", async () => {
    let active = 0;
    let maxActive = 0;
    const inner = sim();
    const slow: LockerDriver = {
      unlock: (id) => inner.unlock(id),
      async readState() {
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 20));
        active--;
        return inner.readState();
      },
    };
    const t = setup(slow);
    await Promise.all([t.loop.tick(), t.loop.tick(), t.loop.tick()]);
    expect(maxActive).toBe(1);
  });
});

describe("loop start/stop", () => {
  it("fails interrupted 'sent' commands and reconciles doors on start", async () => {
    const driver = sim();
    await driver.unlock("A02");
    const t = setup(driver);
    const id = requestA01(t, t.clock.now());
    expect(markCommandSent(t.db, id, t.clock.now())).toBe(true);

    const loop = createPlcLoop({
      db: t.db,
      getDriver: async () => driver,
      now: t.clock.now,
      log: t.log,
      schedule: () => () => undefined,
    });
    await loop.start();
    expect(command(t.db, id)).toMatchObject({
      status: "failed",
      error: "restarted mid-command",
    });
    expect(door(t.db, "A02")).toBe("open");
    await loop.stop();
  });

  it("chains ticks without overlap until stopped", async () => {
    let active = 0;
    let maxActive = 0;
    let reads = 0;
    const inner = sim();
    const slow: LockerDriver = {
      unlock: (id) => inner.unlock(id),
      async readState() {
        active++;
        reads++;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 15));
        active--;
        return inner.readState();
      },
    };
    const t = setup(slow);
    const loop = createPlcLoop({
      db: t.db,
      getDriver: async () => slow,
      now: t.clock.now,
      log: t.log,
      pollMs: 1,
    });
    await loop.start();
    await loop.start();
    // Polled, not a fixed sleep: a loaded CI machine runs fewer ticks.
    await vi.waitFor(() => expect(reads).toBeGreaterThan(3), {
      timeout: 5000,
    });
    await loop.stop();
    const afterStop = reads;
    await new Promise((r) => setTimeout(r, 40));
    expect(maxActive).toBe(1);
    expect(afterStop).toBeGreaterThan(3);
    expect(reads).toBe(afterStop);
  });

  it("logs and continues when the start-up reconcile fails", async () => {
    const t = setup();
    const loop = createPlcLoop({
      db: t.db,
      getDriver: async () => {
        throw new Error("no driver");
      },
      now: t.clock.now,
      log: t.log,
      schedule: () => () => undefined,
    });
    await loop.start();
    await loop.stop();
    const errors = t.log.lines.filter((l) => l.level === "error");
    expect(errors.map((l) => l.message)).toEqual([
      "start-up reconcile failed",
      "tick failed",
    ]);
    expect(listEventsAfter(t.db, 0)).toEqual([]);
  });
});

describe("one loop per database", () => {
  it("stands by while another loop beats, then takes over after its stop", async () => {
    const t = setup();
    const busy = sim();
    let secondUnlocks = 0;
    busy.unlock = async () => {
      secondUnlocks++;
      return { ok: true };
    };
    const second = createPlcLoop({
      db: t.db,
      getDriver: async () => busy,
      now: t.clock.now,
      log: t.log,
      owner: "second",
      schedule: () => () => undefined,
    });
    const first = createPlcLoop({
      db: t.db,
      getDriver: async () => t.driver,
      now: t.clock.now,
      log: t.log,
      owner: "first",
      schedule: () => () => undefined,
    });
    await first.start();
    const id = requestA01(t, t.clock.now());
    await first.tick();
    await second.start();
    expect(t.log.lines).toContainEqual({
      level: "error",
      message: "another PLC runtime is active on this database, standing by",
    });
    expect(command(t.db, id).status).toBe("done");

    const next = requestA01(t, t.clock.now());
    await first.stop();
    await second.tick();
    expect(t.log.lines).toContainEqual({
      level: "info",
      message: "PLC runtime took over the database",
    });
    expect(command(t.db, next).status).toBe("done");
    expect(secondUnlocks).toBe(1);
    await second.stop();
    expect(getPlcStatus(t.db, t.clock.now()).online).toBe(false);
  });
});
