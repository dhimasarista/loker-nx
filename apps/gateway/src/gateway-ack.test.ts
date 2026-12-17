import { DEFAULT_DOOR_OFFSET, ModbusServerDriver } from "@loker/drivers";
import { describe, expect, it } from "vitest";
import { readLockerMap } from "./drivers.js";
import { createGateway } from "./gateway.js";
import {
  captureLog,
  command,
  fakeClock,
  fixture,
  requestA01,
} from "./test-support.js";

/** Gateway + Modbus server driver on one hand-moved clock. */
function setup() {
  const clock = fakeClock();
  const f = fixture(clock.now());
  const jobs: { fn: () => void; at: number; cancelled: boolean }[] = [];
  const ms = () => clock.now().getTime();
  const driver = new ModbusServerDriver({
    lockers: readLockerMap(f.db, clock.now()),
    clock: ms,
    schedule: (fn, delay) => {
      const job = { fn, at: ms() + delay, cancelled: false };
      jobs.push(job);
      return () => {
        job.cancelled = true;
      };
    },
  });
  const advance = (by: number) => {
    clock.advance(by);
    for (const job of jobs.splice(0)) {
      if (job.cancelled) continue;
      if (job.at <= ms()) job.fn();
      else jobs.push(job);
    }
  };
  const log = captureLog();
  const gateway = createGateway({
    db: f.db,
    getDriver: async () => driver,
    now: clock.now,
    log,
  });
  /** The PLC client polling the unlock coil of A01. */
  const plcReadsCoil0 = () => driver.vector.getCoil(0, 1);
  return { ...f, clock, advance, driver, gateway, log, plcReadsCoil0 };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("gateway with a driver that waits for the PLC ack", () => {
  it("keeps polling while the unlock waits, then closes it on the ack", async () => {
    const t = setup();
    t.plcReadsCoil0();
    const id = requestA01(t, t.clock.now());
    await t.gateway.tick();
    expect(command(t.db, id).status).toBe("sent");
    expect(t.plcReadsCoil0()).toBe(true);

    t.driver.vector.setCoil(DEFAULT_DOOR_OFFSET, true, 1);
    await t.gateway.tick();
    expect(command(t.db, id).status).toBe("sent");

    t.driver.vector.setCoil(0, false, 1);
    await t.gateway.drain();
    expect(command(t.db, id).status).toBe("done");
    expect(t.plcReadsCoil0()).toBe(false);
  });

  it("clears the coil at the command deadline and fails like io_error", async () => {
    const t = setup();
    t.plcReadsCoil0();
    const id = requestA01(t, t.clock.now());
    await t.gateway.tick();
    t.advance(14_000);
    t.plcReadsCoil0();
    t.advance(1_000);
    await t.gateway.drain();
    expect(command(t.db, id)).toMatchObject({
      status: "failed",
      error: "io_error",
    });
    expect(t.plcReadsCoil0()).toBe(false);
  });

  it("counts a missed ack as done when the PLC reports the door open", async () => {
    const t = setup();
    t.plcReadsCoil0();
    const id = requestA01(t, t.clock.now());
    await t.gateway.tick();
    t.advance(14_000);
    t.driver.vector.setCoil(DEFAULT_DOOR_OFFSET, true, 1);
    t.advance(1_000);
    await t.gateway.drain();
    expect(command(t.db, id).status).toBe("done");
  });

  it("fails waiting unlocks when the driver closes", async () => {
    const t = setup();
    t.plcReadsCoil0();
    const id = requestA01(t, t.clock.now());
    await t.gateway.tick();
    await flush();
    t.driver.close();
    await t.gateway.drain();
    expect(command(t.db, id)).toMatchObject({
      status: "failed",
      error: "offline",
    });
  });
});
