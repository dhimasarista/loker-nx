import { describe, expect, it } from "vitest";
import {
  DEFAULT_ACK_TIMEOUT_MS,
  DEFAULT_DOOR_OFFSET,
  DEFAULT_LED_OFFSET,
  ModbusServerDriver,
  type ModbusLocker,
  type UnlockResult,
} from "./index.js";

const lockers: ModbusLocker[] = [
  { id: "A01", address: { coil: 0, doorInput: 0 } },
  { id: "A02", address: { coil: 1, doorInput: 1 } },
];

/** A clock and a timer list the test moves by hand. */
function harness(options: { onlineMs?: number } = {}) {
  let ms = 1_000_000;
  const jobs: { fn: () => void; at: number; cancelled: boolean }[] = [];
  const driver = new ModbusServerDriver({
    lockers,
    clock: () => ms,
    schedule: (fn, delay) => {
      const job = { fn, at: ms + delay, cancelled: false };
      jobs.push(job);
      return () => {
        job.cancelled = true;
      };
    },
    ...(options.onlineMs === undefined ? {} : { onlineMs: options.onlineMs }),
  });
  const advance = (by: number) => {
    ms += by;
    for (const job of jobs.splice(0)) {
      if (job.cancelled) continue;
      if (job.at <= ms) job.fn();
      else jobs.push(job);
    }
  };
  /** Any valid request from the PLC client counts as a sign of life. */
  const poll = () => driver.vector.getCoil(0, 1);
  return { driver, advance, poll, now: () => ms, jobs };
}

/** Lets the test see whether a promise settled without awaiting it forever. */
function track(promise: Promise<UnlockResult>) {
  const box: { result: UnlockResult | null } = { result: null };
  void promise.then((r) => {
    box.result = r;
  });
  return box;
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("ModbusServerDriver: unlock handshake", () => {
  it("starts with every unlock coil cleared", () => {
    const { driver } = harness();
    expect(driver.vector.getCoil(0, 1)).toBe(false);
    expect(driver.vector.getCoil(1, 1)).toBe(false);
  });

  it("sets the coil, then completes when the PLC writes it back to 0", async () => {
    const { driver, poll } = harness();
    poll();
    const pending = track(driver.unlock("A02"));
    expect(driver.vector.getCoil(1, 1)).toBe(true);
    expect(driver.vector.getCoil(0, 1)).toBe(false);
    await flush();
    expect(pending.result).toBeNull();

    driver.vector.setCoil(1, false, 1);
    await flush();
    expect(pending.result).toEqual({ ok: true });
    expect(driver.vector.getCoil(1, 1)).toBe(false);
  });

  it("ignores the PLC writing 1 to an unlock coil", async () => {
    const { driver, poll } = harness();
    poll();
    driver.vector.setCoil(0, true, 1);
    expect(driver.vector.getCoil(0, 1)).toBe(false);
    const pending = track(driver.unlock("A01"));
    driver.vector.setCoil(0, true, 1);
    await flush();
    expect(pending.result).toBeNull();
    expect(driver.vector.getCoil(0, 1)).toBe(true);
  });

  it("clears the coil and fails with io_error at the deadline", async () => {
    const { driver, poll, advance, now } = harness();
    poll();
    const deadline = new Date(now() + 15_000);
    const pending = track(driver.unlock("A01", deadline));
    advance(14_999);
    poll();
    await flush();
    expect(pending.result).toBeNull();
    advance(1);
    await flush();
    expect(pending.result).toMatchObject({ ok: false, code: "io_error" });
    expect(driver.vector.getCoil(0, 1)).toBe(false);
  });

  it("uses the default ack timeout without a deadline", async () => {
    const { driver, poll, advance, jobs, now } = harness();
    poll();
    const pending = track(driver.unlock("A01"));
    expect(jobs[0]?.at).toBe(now() + DEFAULT_ACK_TIMEOUT_MS);
    advance(DEFAULT_ACK_TIMEOUT_MS);
    await flush();
    expect(pending.result).toMatchObject({ ok: false, code: "io_error" });
  });

  it("fails at once when the deadline already passed", async () => {
    const { driver, poll, now } = harness();
    poll();
    const result = await driver.unlock("A01", new Date(now() - 1));
    expect(result).toMatchObject({ ok: false, code: "io_error" });
    expect(driver.vector.getCoil(0, 1)).toBe(false);
  });

  it("joins a second unlock of the same locker to the first", async () => {
    const { driver, poll } = harness();
    poll();
    const first = track(driver.unlock("A01"));
    const second = track(driver.unlock("A01"));
    driver.vector.setCoil(0, false, 1);
    await flush();
    expect(first.result).toEqual({ ok: true });
    expect(second.result).toEqual({ ok: true });
  });

  it("refuses an unknown locker", async () => {
    const { driver, poll } = harness();
    poll();
    expect(await driver.unlock("Z99")).toMatchObject({
      ok: false,
      code: "unknown_locker",
    });
  });

  it("fails fast while no PLC client is talking to us", async () => {
    const { driver } = harness();
    const result = await driver.unlock("A01");
    expect(result).toMatchObject({ ok: false, code: "offline" });
    expect(driver.vector.getCoil(0, 1)).toBe(false);
  });

  it("close() clears coils and fails pending unlocks", async () => {
    const { driver, poll } = harness();
    poll();
    const pending = track(driver.unlock("A01"));
    driver.close();
    await flush();
    expect(pending.result).toMatchObject({ ok: false, code: "offline" });
    expect(driver.vector.getCoil(0, 1)).toBe(false);
  });
});

describe("ModbusServerDriver: door state written by the PLC", () => {
  const door = (n: number) => DEFAULT_DOOR_OFFSET + n;

  it("is unknown until the PLC writes it, then follows the coil", async () => {
    const { driver, poll } = harness();
    poll();
    expect(await driver.readState()).toEqual({
      ok: true,
      states: [
        { lockerId: "A01", door: "unknown" },
        { lockerId: "A02", door: "unknown" },
      ],
    });
    driver.vector.setCoil(door(1), true, 1);
    driver.vector.setCoil(door(0), false, 1);
    expect(await driver.readState()).toEqual({
      ok: true,
      states: [
        { lockerId: "A01", door: "closed" },
        { lockerId: "A02", door: "open" },
      ],
    });
  });

  it("mirrors door bits on FC01, FC02 and FC04 reads", () => {
    const { driver } = harness();
    driver.vector.setCoil(door(1), true, 1);
    expect(driver.vector.getCoil(door(1), 1)).toBe(true);
    expect(driver.vector.getDiscreteInput(door(1), 1)).toBe(true);
    expect(driver.vector.getInputRegister(door(1), 1)).toBe(1);
    expect(driver.vector.getInputRegister(door(0), 1)).toBe(0);
  });

  it("honours a custom door offset", async () => {
    const driver = new ModbusServerDriver({ lockers, doorOffset: 200 });
    driver.vector.setCoil(201, true, 1);
    const state = await driver.readState();
    expect(state).toMatchObject({
      ok: true,
      states: [
        { lockerId: "A01", door: "unknown" },
        { lockerId: "A02", door: "open" },
      ],
    });
  });

  it("answers 0 for unknown addresses and accepts writes there", () => {
    const { driver } = harness();
    expect(driver.vector.getCoil(5000, 1)).toBe(false);
    expect(driver.vector.getDiscreteInput(7, 1)).toBe(false);
    expect(driver.vector.getHoldingRegister(3, 1)).toBe(0);
    expect(driver.vector.getInputRegister(9, 1)).toBe(0);
    expect(() => driver.vector.setCoil(5000, true, 1)).not.toThrow();
    expect(() => driver.vector.setRegister(3, 99, 1)).not.toThrow();
    expect(driver.vector.getCoil(5000, 1)).toBe(false);
    expect(driver.vector.getHoldingRegister(3, 1)).toBe(0);
  });
});

describe("ModbusServerDriver: PLC online window", () => {
  it("is offline before any request and after the window", async () => {
    const { driver, poll, advance } = harness({ onlineMs: 10_000 });
    expect(await driver.readState()).toMatchObject({
      ok: false,
      code: "offline",
    });
    poll();
    expect((await driver.readState()).ok).toBe(true);
    advance(9_999);
    expect((await driver.readState()).ok).toBe(true);
    advance(1);
    const down = await driver.readState();
    expect(down).toMatchObject({ ok: false, code: "offline" });
    if (!down.ok) expect(down.message).toContain("10000 ms");
  });

  it("forgets door states once the PLC was gone", async () => {
    const { driver, advance } = harness({ onlineMs: 1000 });
    driver.vector.setCoil(DEFAULT_DOOR_OFFSET, true, 1);
    advance(5000);
    driver.vector.getCoil(0, 1);
    expect(await driver.readState()).toMatchObject({
      ok: true,
      states: [{ lockerId: "A01", door: "unknown" }, { door: "unknown" }],
    });
  });

  it("reports the last client address the adapter saw", () => {
    const { driver } = harness();
    expect(driver.lastClient()).toBeNull();
    driver.noteClient("192.168.1.20");
    driver.vector.getCoil(0, 1);
    expect(driver.lastClient()).toBe("192.168.1.20");
  });

  it("reports a listen error as offline with the reason", async () => {
    const { driver, poll } = harness();
    poll();
    driver.setListenError("listen 0.0.0.0:502 failed: EADDRINUSE");
    const state = await driver.readState();
    expect(state).toEqual({
      ok: false,
      code: "offline",
      message: "listen 0.0.0.0:502 failed: EADDRINUSE",
    });
    expect(await driver.unlock("A01")).toMatchObject({ code: "offline" });
    driver.setListenError(null);
    expect((await driver.readState()).ok).toBe(true);
  });
});

describe("ModbusServerDriver: locker map", () => {
  it("fails a pending unlock of a locker that left the map", async () => {
    const { driver, poll } = harness();
    poll();
    const pending = track(driver.unlock("A02"));
    driver.setLockers([lockers[0]!]);
    await flush();
    expect(pending.result).toMatchObject({ code: "unknown_locker" });
    expect(driver.vector.getCoil(1, 1)).toBe(false);
  });

  it("keeps a pending unlock across a reload that keeps the locker", async () => {
    const { driver, poll } = harness();
    poll();
    const pending = track(driver.unlock("A01"));
    driver.setLockers([...lockers]);
    expect(driver.vector.getCoil(0, 1)).toBe(true);
    driver.vector.setCoil(0, false, 1);
    await flush();
    expect(pending.result).toEqual({ ok: true });
  });

  it("rejects a map whose coils collide with door addresses", () => {
    const { driver } = harness();
    expect(() =>
      driver.setLockers([
        { id: "A01", address: { coil: 1000, doorInput: 5 } },
        { id: "A02", address: { coil: 1, doorInput: 0 } },
      ]),
    ).toThrow(/collides/);
  });

  it("rejects duplicates and door addresses past 65535", () => {
    const { driver } = harness();
    expect(() =>
      driver.setLockers([
        { id: "A01", address: { coil: 1, doorInput: 0 } },
        { id: "A02", address: { coil: 1, doorInput: 1 } },
      ]),
    ).toThrow(/duplicate coil/);
    expect(() =>
      driver.setLockers([
        { id: "A01", address: { coil: 1, doorInput: 65000 } },
      ]),
    ).toThrow(/65535/);
  });

  it("rejects bad options", () => {
    expect(() => new ModbusServerDriver({ doorOffset: -1 })).toThrow();
    expect(() => new ModbusServerDriver({ onlineMs: 0 })).toThrow();
  });
});

describe("ModbusServerDriver: raw I/O for the Sistem page", () => {
  it("raises a mapped unlock coil without waiting for the ack", async () => {
    const { driver, poll } = harness();
    poll();
    await driver.writeCoil(1, true);
    expect(driver.vector.getCoil(1, 1)).toBe(true);
    await driver.writeCoil(1, false);
    expect(driver.vector.getCoil(1, 1)).toBe(true);
  });

  it("refuses unmapped coils and offline writes", async () => {
    const { driver, poll } = harness();
    await expect(driver.writeCoil(0, true)).rejects.toThrow(/offline/);
    poll();
    await expect(driver.writeCoil(42, true)).rejects.toThrow(/not an unlock/);
  });

  it("reads door inputs by door input number", async () => {
    const { driver } = harness();
    driver.vector.setCoil(DEFAULT_DOOR_OFFSET + 1, true, 1);
    expect(await driver.readDiscreteInputs(0, 3)).toEqual([false, true, false]);
  });
});

describe("ModbusServerDriver: in-use LED coils", () => {
  it("reads 1 at 2000 + coil for lockers in use, 0 for the rest", () => {
    const { driver } = harness();
    expect(DEFAULT_LED_OFFSET).toBe(2000);
    expect(driver.vector.getCoil(2000, 1)).toBe(false);
    driver.setInUse(["A02"]);
    expect(driver.vector.getCoil(2000, 1)).toBe(false);
    expect(driver.vector.getCoil(2001, 1)).toBe(true);
    driver.setInUse(["A01"]);
    expect(driver.vector.getCoil(2000, 1)).toBe(true);
    expect(driver.vector.getCoil(2001, 1)).toBe(false);
    driver.setInUse([]);
    expect(driver.vector.getCoil(2000, 1)).toBe(false);
  });

  it("ignores PLC writes to an LED coil", () => {
    const { driver } = harness();
    driver.setInUse(["A01"]);
    driver.vector.setCoil(2000, false, 1);
    driver.vector.setCoil(2001, true, 1);
    expect(driver.vector.getCoil(2000, 1)).toBe(true);
    expect(driver.vector.getCoil(2001, 1)).toBe(false);
  });

  it("ignores ids that are not in the map and follows map reloads", () => {
    const { driver } = harness();
    driver.setInUse(["A02", "Z99"]);
    driver.setLockers([{ id: "A02", address: { coil: 4, doorInput: 4 } }]);
    expect(driver.vector.getCoil(2001, 1)).toBe(false);
    expect(driver.vector.getCoil(2004, 1)).toBe(true);
  });

  it("honours a custom offset and can be turned off", () => {
    const custom = new ModbusServerDriver({ lockers, ledOffset: 3000 });
    custom.setInUse(["A01"]);
    expect(custom.vector.getCoil(3000, 1)).toBe(true);
    expect(custom.vector.getCoil(2000, 1)).toBe(false);
    const off = new ModbusServerDriver({ lockers, ledOffset: null });
    off.setInUse(["A01", "A02"]);
    expect(off.vector.getCoil(2000, 1)).toBe(false);
    expect(off.vector.getCoil(2001, 1)).toBe(false);
  });

  it("rejects LED addresses that collide or pass 65535", () => {
    expect(
      () =>
        new ModbusServerDriver({
          lockers: [{ id: "A01", address: { coil: 0, doorInput: 0 } }],
          ledOffset: 1000,
        }),
    ).toThrow(/LED address 1000 .* collides/);
    expect(
      () =>
        new ModbusServerDriver({
          lockers: [{ id: "A01", address: { coil: 64000, doorInput: 0 } }],
        }),
    ).toThrow(/LED address 66000 .* 65535/);
    expect(() => new ModbusServerDriver({ ledOffset: -1 })).toThrow();
  });
});
