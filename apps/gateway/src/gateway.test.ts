import {
  COMMAND_TTL_MS,
  getGatewayStatus,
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
import { describe, expect, it } from "vitest";
import { createGateway } from "./gateway.js";
import {
  T0,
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
  const gateway = createGateway({
    db: f.db,
    getDriver: async () => driver,
    now: clock.now,
    log,
  });
  return { ...f, clock, log, gateway, driver };
}

function sim(): SimulatedDriver {
  return new SimulatedDriver({ lockerIds: ["A01", "A02", "A03"] });
}

function door(db: ReturnType<typeof setup>["db"], id: string): string {
  return listLockers(db, T0).find((l) => l.id === id)?.door ?? "missing";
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

describe("gateway tick", () => {
  it("runs pending -> sent -> done and records door_open", async () => {
    const t = setup();
    const id = requestA01(t, t.clock.now());
    await t.gateway.tick();
    expect(command(t.db, id).status).toBe("done");
    await t.gateway.tick();
    expect(door(t.db, "A01")).toBe("open");
    expect(eventKinds(t.db)).toContain("door_open");
  });

  it("writes a heartbeat every tick", async () => {
    const t = setup();
    await t.gateway.tick();
    await t.gateway.tick();
    const status = getGatewayStatus(t.db, t.clock.now());
    expect(status).toMatchObject({ online: true, plcOnline: true });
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
    await t.gateway.tick();
    expect(command(t.db, id).status).toBe("expired");
    expect(unlocked).toEqual([]);
  });

  it("closes an io_error as done when the door turns out open", async () => {
    const t = setup(ioErrorDriver("open"));
    const id = requestA01(t, t.clock.now());
    await t.gateway.tick();
    expect(command(t.db, id).status).toBe("done");
  });

  it("closes an io_error as failed when the door stayed shut", async () => {
    const t = setup(ioErrorDriver("closed"));
    const id = requestA01(t, t.clock.now());
    await t.gateway.tick();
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
    await t.gateway.tick();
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
    await t.gateway.tick();
    expect(command(t.db, id)).toMatchObject({
      status: "failed",
      error: "gateway_error",
    });
  });

  it("marks the PLC offline once and re-emits door states on recovery", async () => {
    const driver = sim();
    const t = setup(driver);
    await t.gateway.tick();
    const before = eventKinds(t.db).length;

    driver.setOffline(true);
    await t.gateway.tick();
    await t.gateway.tick();
    await t.gateway.tick();
    const offline = eventKinds(t.db).slice(before);
    expect(offline).toEqual(["plc_offline"]);
    expect(door(t.db, "A01")).toBe("unknown");
    await t.gateway.tick();
    expect(getGatewayStatus(t.db, t.clock.now()).plcOnline).toBe(false);

    driver.setOffline(false);
    await t.gateway.tick();
    const recovered = eventKinds(t.db).slice(before + 1);
    expect(recovered).toEqual(["door_closed", "door_closed", "door_closed"]);
    expect(t.log.lines.map((l) => l.message)).toContain("PLC offline");
  });

  it("only heartbeats when there is no driver (no lockers)", async () => {
    const t = setup(null);
    await t.gateway.tick();
    expect(getGatewayStatus(t.db, t.clock.now())).toMatchObject({
      online: true,
      plcOnline: false,
    });
    expect(eventKinds(t.db)).toEqual([]);
  });

  it("survives a failing tick", async () => {
    const t = setup();
    let calls = 0;
    const gateway = createGateway({
      db: t.db,
      getDriver: async () => {
        calls++;
        if (calls === 1) throw new Error("db busy");
        return sim();
      },
      now: t.clock.now,
      log: t.log,
    });
    await gateway.tick();
    await gateway.tick();
    expect(t.log.lines).toContainEqual({
      level: "error",
      message: "tick failed",
    });
    expect(getGatewayStatus(t.db, t.clock.now()).online).toBe(true);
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
    await Promise.all([t.gateway.tick(), t.gateway.tick(), t.gateway.tick()]);
    expect(maxActive).toBe(1);
  });
});

describe("gateway start/stop", () => {
  it("fails interrupted 'sent' commands and reconciles doors on start", async () => {
    const driver = sim();
    await driver.unlock("A02");
    const t = setup(driver);
    const id = requestA01(t, t.clock.now());
    expect(markCommandSent(t.db, id, t.clock.now())).toBe(true);

    const gateway = createGateway({
      db: t.db,
      getDriver: async () => driver,
      now: t.clock.now,
      log: t.log,
      schedule: () => () => undefined,
    });
    await gateway.start();
    expect(command(t.db, id)).toMatchObject({
      status: "failed",
      error: "gateway restarted mid-command",
    });
    expect(door(t.db, "A02")).toBe("open");
    await gateway.stop();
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
    const gateway = createGateway({
      db: t.db,
      getDriver: async () => slow,
      now: t.clock.now,
      log: t.log,
      pollMs: 1,
    });
    await gateway.start();
    await gateway.start();
    await new Promise((r) => setTimeout(r, 120));
    await gateway.stop();
    const afterStop = reads;
    await new Promise((r) => setTimeout(r, 40));
    expect(maxActive).toBe(1);
    expect(afterStop).toBeGreaterThan(3);
    expect(reads).toBe(afterStop);
  });

  it("logs and continues when the start-up reconcile fails", async () => {
    const t = setup();
    const gateway = createGateway({
      db: t.db,
      getDriver: async () => {
        throw new Error("no driver");
      },
      now: t.clock.now,
      log: t.log,
      schedule: () => () => undefined,
    });
    await gateway.start();
    await gateway.stop();
    const errors = t.log.lines.filter((l) => l.level === "error");
    expect(errors.map((l) => l.message)).toEqual([
      "start-up reconcile failed",
      "tick failed",
    ]);
    expect(listEventsAfter(t.db, 0)).toEqual([]);
  });
});

describe("gateway indicators", () => {
  it("refreshes indicators every tick and logs one warning per failure streak", async () => {
    const clock = fakeClock();
    const f = fixture(clock.now());
    const log = captureLog();
    const driver = sim();
    let calls = 0;
    let failing = true;
    const gateway = createGateway({
      db: f.db,
      getDriver: async () => driver,
      now: clock.now,
      log,
      refreshIndicators: () => {
        calls++;
        if (failing) throw new Error("db busy");
      },
    });
    const warnings = () =>
      log.lines.filter((l) => l.message.includes("indicators")).length;
    await gateway.tick();
    await gateway.tick();
    expect(calls).toBe(2);
    expect(warnings()).toBe(1);
    expect(getGatewayStatus(f.db, clock.now()).plcOnline).toBe(true);
    failing = false;
    await gateway.tick();
    failing = true;
    await gateway.tick();
    expect(warnings()).toBe(2);
  });
});
