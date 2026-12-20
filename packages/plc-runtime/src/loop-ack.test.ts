import { RegisterLink, packFb } from "@loker/drivers";
import { describe, expect, it } from "vitest";
import { readLockerMap } from "./drivers.js";
import { createPlcLoop } from "./loop.js";
import {
  captureLog,
  command,
  fakeClock,
  fixture,
  requestA01,
} from "./test-support.js";

/** Loop + the register lifecycle of the S7 driver on one hand-moved clock. */
function setup() {
  const clock = fakeClock();
  const f = fixture(clock.now());
  const jobs: { fn: () => void; at: number; cancelled: boolean }[] = [];
  const ms = () => clock.now().getTime();
  const driver = new RegisterLink({
    lockers: readLockerMap(f.db),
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
  const loop = createPlcLoop({
    db: f.db,
    getDriver: async () => driver,
    now: clock.now,
    log,
  });
  /** One exchange without a new FB: is OPEN_REQ of A01 (CMD bit 0) set? */
  const plcReadsCoil0 = () => {
    driver.exchanged();
    return (driver.cmdWord() & 1) === 1;
  };
  /** One exchange that reads this FB word from the PLC. */
  const writeFb = (word: number) => {
    driver.feedback(word);
    driver.exchanged();
  };
  return { ...f, clock, advance, driver, loop, log, plcReadsCoil0, writeFb };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("loop with a driver that waits for the PLC ack", () => {
  it("keeps polling while the unlock waits, then closes it on the ack", async () => {
    const t = setup();
    t.plcReadsCoil0();
    const id = requestA01(t, t.clock.now());
    await t.loop.tick();
    expect(command(t.db, id).status).toBe("sent");
    expect(t.plcReadsCoil0()).toBe(true);

    t.writeFb(packFb({ doorsOpen: [0] }));
    await t.loop.tick();
    expect(command(t.db, id).status).toBe("sent");

    t.writeFb(packFb({ acks: [0], doorsOpen: [0] }));
    await t.loop.drain();
    expect(command(t.db, id).status).toBe("done");
    expect(t.plcReadsCoil0()).toBe(false);
  });

  it("clears OPEN_REQ at the command deadline and fails like io_error", async () => {
    const t = setup();
    t.plcReadsCoil0();
    const id = requestA01(t, t.clock.now());
    await t.loop.tick();
    t.advance(14_000);
    t.plcReadsCoil0();
    t.advance(1_000);
    await t.loop.drain();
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
    await t.loop.tick();
    t.advance(14_000);
    t.writeFb(packFb({ doorsOpen: [0] }));
    t.advance(1_000);
    await t.loop.drain();
    expect(command(t.db, id).status).toBe("done");
  });

  it("fails waiting unlocks when the driver closes", async () => {
    const t = setup();
    t.plcReadsCoil0();
    const id = requestA01(t, t.clock.now());
    await t.loop.tick();
    await flush();
    t.driver.close();
    await t.loop.drain();
    expect(command(t.db, id)).toMatchObject({
      status: "failed",
      error: "offline",
    });
  });
});
