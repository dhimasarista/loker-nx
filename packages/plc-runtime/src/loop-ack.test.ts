import {
  CLEAR_ATTEMPTS,
  S7Driver,
  type MerkerBitWrite,
  type S7Link,
} from "@loker/drivers";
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

/** Merker memory behind a link the test can break. */
class MemoryLink implements S7Link {
  readonly merker = new Map<number, number>();
  failClear = false;

  async connect(): Promise<void> {}

  async readMerkerBytes(bytes: readonly number[]): Promise<number[]> {
    return bytes.map((b) => this.merker.get(b) ?? 0);
  }

  async writeMerkerBits(writes: readonly MerkerBitWrite[]): Promise<void> {
    if (this.failClear && writes.some((w) => !w.value)) {
      throw new Error("the PLC refused the write");
    }
    for (const w of writes) {
      const old = this.merker.get(w.byte) ?? 0;
      const mask = 1 << w.bit;
      this.merker.set(w.byte, w.value ? old | mask : old & ~mask);
    }
  }

  async close(): Promise<void> {}
}

/** Loop + the pulse lifecycle of the S7 driver on one hand-moved clock. */
async function setup() {
  const clock = fakeClock();
  const f = fixture(clock.now());
  const jobs: { fn: () => void; at: number; cancelled: boolean }[] = [];
  const ms = () => clock.now().getTime();
  const link = new MemoryLink();
  const driver = new S7Driver({
    link,
    pollMs: 200,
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
  await driver.exchange();
  const advance = async (by: number) => {
    clock.advance(by);
    for (const job of jobs.splice(0)) {
      if (job.cancelled) continue;
      if (job.at <= ms()) job.fn();
      else jobs.push(job);
    }
    await flush();
  };
  const log = captureLog();
  const loop = createPlcLoop({
    db: f.db,
    getDriver: async () => driver,
    now: clock.now,
    log,
  });
  return { ...f, clock, advance, driver, link, loop, log };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

describe("loop with a driver whose unlock takes a pulse", () => {
  it("keeps polling while the pulse runs, then closes the command", async () => {
    const t = await setup();
    const id = requestA01(t, t.clock.now());
    await t.loop.tick();
    await flush();
    expect(command(t.db, id).status).toBe("sent");
    // A01 is empty on the PLC: the store bit M10.0 is high during the pulse.
    expect(t.link.merker.get(10)).toBe(1);

    await t.loop.tick();
    expect(command(t.db, id).status).toBe("sent");

    await t.advance(500);
    await t.loop.drain();
    expect(command(t.db, id).status).toBe("done");
    expect(t.link.merker.get(10)).toBe(0);
  });

  it("a take command pulses the take bit even when the PLC says empty", async () => {
    const t = await setup();
    const id = requestA01(t, t.clock.now(), "take");
    await t.loop.tick();
    await flush();
    expect(command(t.db, id).intent).toBe("take");
    expect(t.link.merker.get(11)).toBe(1);
    expect(t.link.merker.get(10) ?? 0).toBe(0);
    await t.advance(500);
    await t.loop.drain();
    expect(command(t.db, id).status).toBe("done");
  });

  it("an open command pulses the store bit even when the PLC latched occupied", async () => {
    const t = await setup();
    t.link.merker.set(21, 1);
    await t.driver.exchange();
    const id = requestA01(t, t.clock.now());
    await t.loop.tick();
    await flush();
    expect(command(t.db, id).intent).toBe("open");
    expect(t.link.merker.get(10)).toBe(1);
    expect(t.link.merker.get(11) ?? 0).toBe(0);
    await t.advance(500);
    await t.loop.drain();
    expect(command(t.db, id).status).toBe("done");
  });

  it("fails like io_error when the command bit cannot be cleared", async () => {
    const t = await setup();
    const id = requestA01(t, t.clock.now());
    await t.loop.tick();
    await flush();
    t.link.failClear = true;
    await t.advance(500);
    for (let i = 1; i < CLEAR_ATTEMPTS; i++) await t.advance(200);
    await t.loop.drain();
    expect(command(t.db, id)).toMatchObject({
      status: "failed",
      error: "io_error",
    });
  });

  it("fails waiting unlocks as offline when the driver stops", async () => {
    const t = await setup();
    const id = requestA01(t, t.clock.now());
    await t.loop.tick();
    await flush();
    await t.driver.stop();
    await t.loop.drain();
    expect(command(t.db, id)).toMatchObject({
      status: "failed",
      error: "offline",
    });
    expect(t.link.merker.get(10)).toBe(0);
  });
});
