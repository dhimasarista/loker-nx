import { describe, expect, it } from "vitest";
import {
  DEFAULT_ACK_TIMEOUT_MS,
  DEFAULT_HEARTBEAT_MS,
  ModbusServerDriver,
  packFb,
  type ModbusLocker,
  type UnlockResult,
} from "./index.js";

const lockers: ModbusLocker[] = [
  { id: "A01", address: { coil: 0, doorInput: 0 } },
  { id: "A02", address: { coil: 1, doorInput: 1 } },
];

const CMD = 0;
const FB = 1;
const HB = 0x8000;

/** A clock and a timer list the test moves by hand. Starts on an even second. */
function harness(
  options: {
    onlineMs?: number;
    heartbeatMs?: number;
    list?: ModbusLocker[];
  } = {},
) {
  let ms = 1_000_000;
  const jobs: { fn: () => void; at: number; cancelled: boolean }[] = [];
  const driver = new ModbusServerDriver({
    lockers: options.list ?? lockers,
    clock: () => ms,
    schedule: (fn, delay) => {
      const job = { fn, at: ms + delay, cancelled: false };
      jobs.push(job);
      return () => {
        job.cancelled = true;
      };
    },
    ...(options.onlineMs === undefined ? {} : { onlineMs: options.onlineMs }),
    ...(options.heartbeatMs === undefined
      ? {}
      : { heartbeatMs: options.heartbeatMs }),
  });
  const advance = (by: number) => {
    ms += by;
    for (const job of jobs.splice(0)) {
      if (job.cancelled) continue;
      if (job.at <= ms) job.fn();
      else jobs.push(job);
    }
  };
  /** CMD as the PLC reads it with FC03 (counts as a request). */
  const cmd = () => driver.vector.getHoldingRegister(CMD, 1);
  /** CMD without the SYS_HB bit. */
  const cmdBits = () => cmd() & 0x7fff;
  /** The PLC writes the whole FB word with FC06. */
  const writeFb = (word: number) => driver.vector.setRegister(FB, word, 1);
  return { driver, advance, cmd, cmdBits, writeFb, now: () => ms, jobs };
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

describe("ModbusServerDriver: CMD register (HR0)", () => {
  it("starts with every OPEN_REQ and IN_USE at 0", () => {
    const { cmdBits } = harness();
    expect(cmdBits()).toBe(0);
  });

  it("flips SYS_HB (bit 15) every second", () => {
    const { cmd, advance } = harness();
    expect(cmd() & HB).toBe(0);
    advance(999);
    expect(cmd() & HB).toBe(0);
    advance(1);
    expect(cmd() & HB).toBe(HB);
    advance(1000);
    expect(cmd() & HB).toBe(0);
  });

  it("sets IN_USE at bit 2(n-1)+1 for lockers in use", () => {
    const list: ModbusLocker[] = [
      { id: "A01", address: { coil: 0, doorInput: 0 } },
      { id: "A02", address: { coil: 1, doorInput: 1 } },
      { id: "A04", address: { coil: 3, doorInput: 3 } },
      { id: "A06", address: { coil: 5, doorInput: 5 } },
    ];
    const { driver, cmdBits } = harness({ list });
    driver.setInUse(["A01", "A02", "A04"]);
    // The spec's example: A01, A02, A04 in use = 0x008A.
    expect(cmdBits()).toBe(0x008a);
    driver.setInUse(["A06"]);
    expect(cmdBits()).toBe(1 << 11);
    driver.setInUse([]);
    expect(cmdBits()).toBe(0);
  });

  it("ignores in-use ids outside the map and follows map reloads", () => {
    const { driver, cmdBits } = harness();
    driver.setInUse(["A02", "Z99"]);
    expect(cmdBits()).toBe(1 << 3);
    driver.setLockers([{ id: "A02", address: { coil: 4, doorInput: 4 } }]);
    expect(cmdBits()).toBe(1 << 9);
  });

  it("ignores PLC writes to CMD", () => {
    const { driver, cmdBits, writeFb } = harness();
    writeFb(0);
    driver.setInUse(["A01"]);
    driver.vector.setRegister(CMD, 0xffff, 1);
    expect(cmdBits()).toBe(1 << 1);
  });

  it("matches the spec example 0x808E with A02 requested and SYS_HB = 1", async () => {
    const list: ModbusLocker[] = [
      ...lockers,
      { id: "A04", address: { coil: 3, doorInput: 3 } },
    ];
    const { driver, cmd, advance, writeFb } = harness({ list });
    cmd();
    writeFb(0);
    driver.setInUse(["A01", "A02", "A04"]);
    void driver.unlock("A02");
    advance(1000);
    expect(cmd()).toBe(0x808e);
  });
});

describe("ModbusServerDriver: open handshake", () => {
  it("sets OPEN_REQ, completes on OPEN_ACK and then clears OPEN_REQ", async () => {
    const { driver, cmd, cmdBits, writeFb } = harness();
    cmd();
    writeFb(0);
    const pending = track(driver.unlock("A02"));
    expect(cmdBits()).toBe(1 << 2);
    await flush();
    expect(pending.result).toBeNull();

    writeFb(packFb({ acks: [1] }));
    await flush();
    expect(pending.result).toEqual({ ok: true });
    expect(cmdBits()).toBe(0);
    // The PLC drops its ack after seeing REQ = 0: nothing changes for us.
    writeFb(0);
    expect(cmdBits()).toBe(0);
  });

  it("ignores the ack of another locker", async () => {
    const { driver, cmd, cmdBits, writeFb } = harness();
    cmd();
    writeFb(0);
    const pending = track(driver.unlock("A01"));
    writeFb(packFb({ acks: [1] }));
    await flush();
    expect(pending.result).toBeNull();
    expect(cmdBits()).toBe(1 << 0);
  });

  it("holds a new request until a stale ack of the same locker drops", async () => {
    const { driver, cmd, cmdBits, writeFb } = harness();
    cmd();
    writeFb(packFb({ acks: [0] }));
    const pending = track(driver.unlock("A01"));
    expect(cmdBits()).toBe(0);
    writeFb(packFb({ acks: [0] }));
    await flush();
    expect(pending.result).toBeNull();
    writeFb(0);
    expect(cmdBits()).toBe(1 << 0);
    writeFb(packFb({ acks: [0] }));
    await flush();
    expect(pending.result).toEqual({ ok: true });
    expect(cmdBits()).toBe(0);
  });

  it("runs requests for several lockers at once", async () => {
    const { driver, cmd, cmdBits, writeFb } = harness();
    cmd();
    writeFb(0);
    const one = track(driver.unlock("A01"));
    const two = track(driver.unlock("A02"));
    expect(cmdBits()).toBe((1 << 0) | (1 << 2));
    writeFb(packFb({ acks: [1] }));
    await flush();
    expect(two.result).toEqual({ ok: true });
    expect(one.result).toBeNull();
    expect(cmdBits()).toBe(1 << 0);
    writeFb(packFb({ acks: [0, 1] }));
    await flush();
    expect(one.result).toEqual({ ok: true });
  });

  it("clears OPEN_REQ and fails with io_error at the deadline", async () => {
    const { driver, cmd, cmdBits, advance, now } = harness();
    cmd();
    const deadline = new Date(now() + 15_000);
    const pending = track(driver.unlock("A01", deadline));
    advance(14_999);
    expect(cmdBits()).toBe(1);
    await flush();
    expect(pending.result).toBeNull();
    advance(1);
    await flush();
    expect(pending.result).toMatchObject({ ok: false, code: "io_error" });
    expect(cmdBits()).toBe(0);
  });

  it("uses the 15 s ack timeout without a deadline", async () => {
    const { driver, cmd, advance, jobs, now } = harness();
    cmd();
    expect(DEFAULT_ACK_TIMEOUT_MS).toBe(15_000);
    const pending = track(driver.unlock("A01"));
    expect(jobs[0]?.at).toBe(now() + DEFAULT_ACK_TIMEOUT_MS);
    advance(DEFAULT_ACK_TIMEOUT_MS);
    await flush();
    expect(pending.result).toMatchObject({ ok: false, code: "io_error" });
  });

  it("fails at once when the deadline already passed", async () => {
    const { driver, cmd, cmdBits, now } = harness();
    cmd();
    const result = await driver.unlock("A01", new Date(now() - 1));
    expect(result).toMatchObject({ ok: false, code: "io_error" });
    expect(cmdBits()).toBe(0);
  });

  it("joins a second unlock of the same locker to the first", async () => {
    const { driver, cmd, writeFb } = harness();
    cmd();
    writeFb(0);
    const first = track(driver.unlock("A01"));
    const second = track(driver.unlock("A01"));
    writeFb(packFb({ acks: [0] }));
    await flush();
    expect(first.result).toEqual({ ok: true });
    expect(second.result).toEqual({ ok: true });
  });

  it("refuses an unknown locker", async () => {
    const { driver, cmd } = harness();
    cmd();
    expect(await driver.unlock("Z99")).toMatchObject({
      ok: false,
      code: "unknown_locker",
    });
  });

  it("fails fast while no PLC client is talking to us", async () => {
    const { driver, cmdBits } = harness();
    const result = await driver.unlock("A01");
    expect(result).toMatchObject({ ok: false, code: "offline" });
    expect(cmdBits()).toBe(0);
  });

  it("close() clears OPEN_REQ and fails pending unlocks", async () => {
    const { driver, cmd, cmdBits } = harness();
    cmd();
    const pending = track(driver.unlock("A01"));
    driver.close();
    await flush();
    expect(pending.result).toMatchObject({ ok: false, code: "offline" });
    expect(cmdBits()).toBe(0);
  });
});

describe("ModbusServerDriver: FB register (HR1)", () => {
  it("is unknown until the PLC writes FB, then follows DOOR_OPEN", async () => {
    const { driver, cmd, writeFb } = harness();
    cmd();
    expect(await driver.readState()).toEqual({
      ok: true,
      states: [
        { lockerId: "A01", door: "unknown" },
        { lockerId: "A02", door: "unknown" },
      ],
    });
    writeFb(packFb({ doorsOpen: [1] }));
    expect(await driver.readState()).toEqual({
      ok: true,
      states: [
        { lockerId: "A01", door: "closed" },
        { lockerId: "A02", door: "open" },
      ],
    });
  });

  it("reads FB back as written and masks it to 16 bits", () => {
    const { driver, writeFb } = harness();
    expect(driver.vector.getHoldingRegister(FB, 1)).toBe(0);
    writeFb(0x1000c);
    expect(driver.vector.getHoldingRegister(FB, 1)).toBe(0x000c);
    expect(driver.registers().fb).toBe(0x000c);
  });

  it("answers 0 for unknown addresses and accepts writes there", () => {
    const { driver, cmdBits } = harness();
    expect(driver.vector.getCoil(5000, 1)).toBe(false);
    expect(driver.vector.getDiscreteInput(7, 1)).toBe(false);
    expect(driver.vector.getHoldingRegister(3, 1)).toBe(0);
    expect(driver.vector.getInputRegister(9, 1)).toBe(0);
    expect(() => driver.vector.setCoil(5000, true, 1)).not.toThrow();
    expect(() => driver.vector.setRegister(3, 99, 1)).not.toThrow();
    expect(driver.vector.getHoldingRegister(3, 1)).toBe(0);
    expect(driver.registers().fb).toBeNull();
    expect(cmdBits()).toBe(0);
  });

  it("does not care which unit id the server let through", () => {
    const { driver } = harness();
    driver.vector.setRegister(FB, packFb({ doorsOpen: [0] }), 255);
    expect(driver.vector.getHoldingRegister(FB, 255)).toBe(2);
    expect(driver.vector.getHoldingRegister(FB, 1)).toBe(2);
  });
});

describe("ModbusServerDriver: PLC online and PLC_HB", () => {
  it("is offline before any request and after the window", async () => {
    const { driver, cmd, advance } = harness({ onlineMs: 10_000 });
    expect(await driver.readState()).toMatchObject({
      ok: false,
      code: "offline",
    });
    cmd();
    expect((await driver.readState()).ok).toBe(true);
    advance(9_999);
    expect((await driver.readState()).ok).toBe(true);
    advance(1);
    const down = await driver.readState();
    expect(down).toMatchObject({ ok: false, code: "offline" });
    if (!down.ok) expect(down.message).toContain("10000 ms");
  });

  it("reports the PLC not responding when PLC_HB stops changing", async () => {
    const { driver, cmd, writeFb, advance } = harness();
    expect(DEFAULT_HEARTBEAT_MS).toBe(10_000);
    cmd();
    writeFb(0);
    for (let i = 0; i < 9; i++) {
      advance(1000);
      writeFb(0);
    }
    advance(999);
    expect((await driver.readState()).ok).toBe(true);
    advance(1);
    cmd();
    const down = await driver.readState();
    expect(down).toMatchObject({ ok: false, code: "offline" });
    if (!down.ok) expect(down.message).toMatch(/not responding.*PLC_HB/);
    expect(await driver.unlock("A01")).toMatchObject({ code: "offline" });
    await expect(driver.readDiscreteInputs(0, 1)).rejects.toThrow(
      /not responding/,
    );

    writeFb(HB);
    expect((await driver.readState()).ok).toBe(true);
  });

  it("stays online while PLC_HB toggles every second", async () => {
    const { driver, cmd, writeFb, advance } = harness();
    cmd();
    for (let i = 0; i < 30; i++) {
      writeFb(i % 2 === 0 ? 0 : HB);
      advance(1000);
    }
    expect((await driver.readState()).ok).toBe(true);
  });

  it("counts a client that only reads CMD as not responding after 10 s", async () => {
    const { driver, cmd, advance } = harness();
    for (let i = 0; i < 10; i++) {
      cmd();
      advance(1000);
    }
    cmd();
    expect(await driver.readState()).toMatchObject({ ok: false });
  });

  it("forgets FB once the PLC was gone and gives PLC_HB a fresh window", async () => {
    const { driver, writeFb, advance, cmd } = harness({ onlineMs: 1000 });
    writeFb(packFb({ doorsOpen: [0], acks: [0] }));
    advance(5000);
    cmd();
    expect(driver.registers().fb).toBeNull();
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
    const { driver, cmd } = harness();
    cmd();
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
    const { driver, cmd, cmdBits } = harness();
    cmd();
    const pending = track(driver.unlock("A02"));
    driver.setLockers([lockers[0]!]);
    await flush();
    expect(pending.result).toMatchObject({ code: "unknown_locker" });
    expect(cmdBits()).toBe(0);
  });

  it("keeps a pending unlock across a reload that keeps the locker", async () => {
    const { driver, cmd, cmdBits, writeFb } = harness();
    cmd();
    const pending = track(driver.unlock("A01"));
    driver.setLockers([...lockers]);
    expect(cmdBits()).toBe(1);
    writeFb(packFb({ acks: [0] }));
    await flush();
    expect(pending.result).toEqual({ ok: true });
  });

  it("takes the slot from the coil column and ignores the door input", async () => {
    const { driver, cmd, writeFb } = harness({
      list: [{ id: "A03", address: { coil: 2, doorInput: 900 } }],
    });
    cmd();
    writeFb(packFb({ doorsOpen: [2] }));
    expect(await driver.readState()).toMatchObject({
      states: [{ lockerId: "A03", door: "open" }],
    });
  });

  it("rejects slots past 5, duplicate slots and bad addresses", () => {
    const { driver } = harness();
    expect(() =>
      driver.setLockers([{ id: "A07", address: { coil: 6, doorInput: 6 } }]),
    ).toThrow(/register slot 0..5/);
    expect(() =>
      driver.setLockers([
        { id: "A01", address: { coil: 1, doorInput: 0 } },
        { id: "A02", address: { coil: 1, doorInput: 1 } },
      ]),
    ).toThrow(/duplicate register slot/);
    expect(() =>
      driver.setLockers([{ id: "A01", address: { coil: -1, doorInput: 0 } }]),
    ).toThrow(/invalid PLC address/);
    // Door inputs may repeat: they mean nothing on the register map.
    expect(() =>
      driver.setLockers([
        { id: "A01", address: { coil: 0, doorInput: 7 } },
        { id: "A02", address: { coil: 1, doorInput: 7 } },
      ]),
    ).not.toThrow();
  });

  it("rejects bad options", () => {
    expect(() => new ModbusServerDriver({ onlineMs: 0 })).toThrow();
    expect(() => new ModbusServerDriver({ heartbeatMs: 1.5 })).toThrow();
    expect(() => new ModbusServerDriver({ ackTimeoutMs: -1 })).toThrow();
  });
});

describe("ModbusServerDriver: raw I/O for the Sistem page", () => {
  it("sets OPEN_REQ of a slot without waiting for the ack", async () => {
    const { driver, cmd, cmdBits } = harness();
    cmd();
    await driver.writeCoil(1, true);
    expect(cmdBits()).toBe(1 << 2);
    await driver.writeCoil(1, false);
    expect(cmdBits()).toBe(1 << 2);
  });

  it("refuses empty slots and offline writes", async () => {
    const { driver, cmd } = harness();
    await expect(driver.writeCoil(0, true)).rejects.toThrow(/offline/);
    cmd();
    await expect(driver.writeCoil(4, true)).rejects.toThrow(/no locker/);
  });

  it("reads DOOR_OPEN by slot, false outside 0..5", async () => {
    const { driver, cmd, writeFb } = harness();
    cmd();
    await expect(driver.readDiscreteInputs(0, 3)).rejects.toThrow(
      /not written/,
    );
    writeFb(packFb({ doorsOpen: [1, 5] }));
    expect(await driver.readDiscreteInputs(0, 3)).toEqual([false, true, false]);
    expect(await driver.readDiscreteInputs(4, 3)).toEqual([false, true, false]);
  });
});
