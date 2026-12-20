import { describe, expect, it } from "vitest";
import {
  DEFAULT_ACK_TIMEOUT_MS,
  DEFAULT_HEARTBEAT_MS,
  RegisterLink,
  packFb,
  type MappedLocker,
  type UnlockResult,
} from "./index.js";

const lockers: MappedLocker[] = [
  { id: "A01", address: { coil: 0, doorInput: 0 } },
  { id: "A02", address: { coil: 1, doorInput: 1 } },
];

const HB = 0x8000;

/** A clock and a timer list the test moves by hand. Starts on an even second. */
function harness(
  options: {
    onlineMs?: number;
    heartbeatMs?: number;
    list?: MappedLocker[];
  } = {},
) {
  let ms = 1_000_000;
  const jobs: { fn: () => void; at: number; cancelled: boolean }[] = [];
  const link = new RegisterLink({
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
  /** One exchange as the S7 driver runs it: FB read, CMD written. */
  const exchange = (fb: number) => {
    link.feedback(fb);
    link.exchanged();
    return link.cmdWord();
  };
  /** CMD without the SYS_HB bit. */
  const cmdBits = () => link.cmdWord() & 0x7fff;
  return { link, advance, exchange, cmdBits, now: () => ms, jobs };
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

describe("RegisterLink: CMD word", () => {
  it("starts with every OPEN_REQ and IN_USE at 0", () => {
    const { cmdBits } = harness();
    expect(cmdBits()).toBe(0);
  });

  it("flips SYS_HB (bit 15) every second", () => {
    const { link, advance } = harness();
    expect(link.cmdWord() & HB).toBe(0);
    advance(999);
    expect(link.cmdWord() & HB).toBe(0);
    advance(1);
    expect(link.cmdWord() & HB).toBe(HB);
    advance(1000);
    expect(link.cmdWord() & HB).toBe(0);
  });

  it("sets IN_USE at bit 2(n-1)+1 for lockers in use", () => {
    const list: MappedLocker[] = [
      { id: "A01", address: { coil: 0, doorInput: 0 } },
      { id: "A02", address: { coil: 1, doorInput: 1 } },
      { id: "A04", address: { coil: 3, doorInput: 3 } },
      { id: "A06", address: { coil: 5, doorInput: 5 } },
    ];
    const { link, cmdBits } = harness({ list });
    link.setInUse(["A01", "A02", "A04"]);
    // The spec's example: A01, A02, A04 in use = 0x008A.
    expect(cmdBits()).toBe(0x008a);
    link.setInUse(["A06"]);
    expect(cmdBits()).toBe(1 << 11);
    link.setInUse([]);
    expect(cmdBits()).toBe(0);
  });

  it("ignores in-use ids outside the map and follows map reloads", () => {
    const { link, cmdBits } = harness();
    link.setInUse(["A02", "Z99"]);
    expect(cmdBits()).toBe(1 << 3);
    link.setLockers([{ id: "A02", address: { coil: 4, doorInput: 4 } }]);
    expect(cmdBits()).toBe(1 << 9);
  });

  it("matches the spec example 0x808E with A02 requested and SYS_HB = 1", () => {
    const list: MappedLocker[] = [
      ...lockers,
      { id: "A04", address: { coil: 3, doorInput: 3 } },
    ];
    const { link, exchange, advance } = harness({ list });
    exchange(0);
    link.setInUse(["A01", "A02", "A04"]);
    void link.unlock("A02");
    advance(1000);
    expect(link.cmdWord()).toBe(0x808e);
    expect(link.registers()).toEqual({ cmd: 0x808e, fb: 0 });
  });
});

describe("RegisterLink: open handshake", () => {
  it("sets OPEN_REQ, completes on OPEN_ACK and then clears OPEN_REQ", async () => {
    const { link, exchange, cmdBits } = harness();
    exchange(0);
    const pending = track(link.unlock("A02"));
    expect(cmdBits()).toBe(1 << 2);
    await flush();
    expect(pending.result).toBeNull();

    expect(exchange(packFb({ acks: [1] })) & 0x7fff).toBe(0);
    await flush();
    expect(pending.result).toEqual({ ok: true });
    // The PLC drops its ack after seeing REQ = 0: nothing changes for us.
    exchange(0);
    expect(cmdBits()).toBe(0);
  });

  it("ignores the ack of another locker", async () => {
    const { link, exchange, cmdBits } = harness();
    exchange(0);
    const pending = track(link.unlock("A01"));
    exchange(packFb({ acks: [1] }));
    await flush();
    expect(pending.result).toBeNull();
    expect(cmdBits()).toBe(1 << 0);
  });

  it("holds a new request until a stale ack of the same locker drops", async () => {
    const { link, exchange, cmdBits } = harness();
    exchange(packFb({ acks: [0] }));
    const pending = track(link.unlock("A01"));
    expect(cmdBits()).toBe(0);
    exchange(packFb({ acks: [0] }));
    await flush();
    expect(pending.result).toBeNull();
    exchange(0);
    expect(cmdBits()).toBe(1 << 0);
    exchange(packFb({ acks: [0] }));
    await flush();
    expect(pending.result).toEqual({ ok: true });
    expect(cmdBits()).toBe(0);
  });

  it("runs requests for several lockers at once", async () => {
    const { link, exchange, cmdBits } = harness();
    exchange(0);
    const one = track(link.unlock("A01"));
    const two = track(link.unlock("A02"));
    expect(cmdBits()).toBe((1 << 0) | (1 << 2));
    exchange(packFb({ acks: [1] }));
    await flush();
    expect(two.result).toEqual({ ok: true });
    expect(one.result).toBeNull();
    expect(cmdBits()).toBe(1 << 0);
    exchange(packFb({ acks: [0, 1] }));
    await flush();
    expect(one.result).toEqual({ ok: true });
  });

  it("clears OPEN_REQ and fails with io_error at the deadline", async () => {
    const { link, exchange, cmdBits, advance, now } = harness();
    exchange(0);
    const deadline = new Date(now() + 15_000);
    const pending = track(link.unlock("A01", deadline));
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
    const { link, exchange, advance, jobs, now } = harness();
    exchange(0);
    expect(DEFAULT_ACK_TIMEOUT_MS).toBe(15_000);
    const pending = track(link.unlock("A01"));
    expect(jobs[0]?.at).toBe(now() + DEFAULT_ACK_TIMEOUT_MS);
    advance(DEFAULT_ACK_TIMEOUT_MS);
    await flush();
    expect(pending.result).toMatchObject({ ok: false, code: "io_error" });
  });

  it("fails at once when the deadline already passed", async () => {
    const { link, exchange, cmdBits, now } = harness();
    exchange(0);
    const result = await link.unlock("A01", new Date(now() - 1));
    expect(result).toMatchObject({ ok: false, code: "io_error" });
    expect(cmdBits()).toBe(0);
  });

  it("joins a second unlock of the same locker to the first", async () => {
    const { link, exchange } = harness();
    exchange(0);
    const first = track(link.unlock("A01"));
    const second = track(link.unlock("A01"));
    exchange(packFb({ acks: [0] }));
    await flush();
    expect(first.result).toEqual({ ok: true });
    expect(second.result).toEqual({ ok: true });
  });

  it("refuses an unknown locker", async () => {
    const { link, exchange } = harness();
    exchange(0);
    expect(await link.unlock("Z99")).toMatchObject({
      ok: false,
      code: "unknown_locker",
    });
  });

  it("fails fast before the first exchange", async () => {
    const { link, cmdBits } = harness();
    const result = await link.unlock("A01");
    expect(result).toMatchObject({ ok: false, code: "offline" });
    if (!result.ok) expect(result.message).toMatch(/no exchange/);
    expect(cmdBits()).toBe(0);
  });

  it("close() clears OPEN_REQ and fails pending unlocks", async () => {
    const { link, exchange, cmdBits } = harness();
    exchange(0);
    const pending = track(link.unlock("A01"));
    link.close();
    await flush();
    expect(pending.result).toMatchObject({ ok: false, code: "offline" });
    expect(cmdBits()).toBe(0);
  });

  it("keeps a pending request across a dropped link and completes on the ack", async () => {
    const { link, exchange, cmdBits } = harness();
    exchange(0);
    const pending = track(link.unlock("A01"));
    link.linkDown("ECONNRESET");
    expect(cmdBits()).toBe(1);
    exchange(packFb({ acks: [0] }));
    await flush();
    expect(pending.result).toEqual({ ok: true });
  });
});

describe("RegisterLink: FB word", () => {
  it("is unknown until FB was read, then follows DOOR_OPEN", async () => {
    const { link, exchange } = harness();
    link.exchanged();
    expect(await link.readState()).toEqual({
      ok: true,
      states: [
        { lockerId: "A01", door: "unknown" },
        { lockerId: "A02", door: "unknown" },
      ],
    });
    exchange(packFb({ doorsOpen: [1] }));
    expect(await link.readState()).toEqual({
      ok: true,
      states: [
        { lockerId: "A01", door: "closed" },
        { lockerId: "A02", door: "open" },
      ],
    });
  });

  it("masks FB to 16 bits", () => {
    const { link, exchange } = harness();
    expect(link.registers().fb).toBeNull();
    exchange(0x1000c);
    expect(link.registers().fb).toBe(0x000c);
  });
});

describe("RegisterLink: PLC online and PLC_HB", () => {
  it("is offline before any exchange and after the window", async () => {
    const { link, exchange, advance } = harness({ onlineMs: 10_000 });
    expect(await link.readState()).toMatchObject({
      ok: false,
      code: "offline",
    });
    expect(link.lastExchangeAt()).toBeNull();
    exchange(0);
    expect(link.lastExchangeAt()).toBe(1_000_000);
    expect((await link.readState()).ok).toBe(true);
    advance(9_999);
    expect((await link.readState()).ok).toBe(true);
    advance(1);
    const down = await link.readState();
    expect(down).toMatchObject({ ok: false, code: "offline" });
    if (!down.ok) expect(down.message).toContain("10000 ms");
  });

  it("goes offline at once with the transport's reason and back on an exchange", async () => {
    const { link, exchange } = harness();
    exchange(packFb({ doorsOpen: [0] }));
    link.linkDown("S7 read failed: ECONNRESET");
    expect(await link.readState()).toEqual({
      ok: false,
      code: "offline",
      message: "S7 read failed: ECONNRESET",
    });
    expect(await link.unlock("A01")).toMatchObject({ code: "offline" });
    expect(link.registers().fb).toBeNull();
    exchange(0);
    expect((await link.readState()).ok).toBe(true);
  });

  it("reports the PLC not responding when PLC_HB stops changing", async () => {
    const { link, exchange, advance } = harness();
    expect(DEFAULT_HEARTBEAT_MS).toBe(10_000);
    exchange(0);
    for (let i = 0; i < 9; i++) {
      advance(1000);
      exchange(0);
    }
    advance(999);
    expect((await link.readState()).ok).toBe(true);
    advance(1);
    exchange(0);
    const down = await link.readState();
    expect(down).toMatchObject({ ok: false, code: "offline" });
    if (!down.ok) expect(down.message).toMatch(/not responding.*PLC_HB/);
    expect(await link.unlock("A01")).toMatchObject({ code: "offline" });
    await expect(link.readDoorBits(0, 1)).rejects.toThrow(/not responding/);

    exchange(HB);
    expect((await link.readState()).ok).toBe(true);
  });

  it("stays online while PLC_HB toggles every second", async () => {
    const { link, exchange, advance } = harness();
    for (let i = 0; i < 30; i++) {
      exchange(i % 2 === 0 ? 0 : HB);
      advance(1000);
    }
    exchange(0);
    expect((await link.readState()).ok).toBe(true);
  });

  it("gives PLC_HB a fresh window after the link came back", async () => {
    const { link, exchange, advance } = harness();
    exchange(0);
    advance(9000);
    link.linkDown("gone");
    advance(5000);
    exchange(0);
    expect((await link.readState()).ok).toBe(true);
  });
});

describe("RegisterLink: locker map", () => {
  it("fails a pending unlock of a locker that left the map", async () => {
    const { link, exchange, cmdBits } = harness();
    exchange(0);
    const pending = track(link.unlock("A02"));
    link.setLockers([lockers[0]!]);
    await flush();
    expect(pending.result).toMatchObject({ code: "unknown_locker" });
    expect(cmdBits()).toBe(0);
  });

  it("keeps a pending unlock across a reload that keeps the locker", async () => {
    const { link, exchange, cmdBits } = harness();
    exchange(0);
    const pending = track(link.unlock("A01"));
    link.setLockers([...lockers]);
    expect(cmdBits()).toBe(1);
    exchange(packFb({ acks: [0] }));
    await flush();
    expect(pending.result).toEqual({ ok: true });
  });

  it("takes the slot from the coil column and ignores the door input", async () => {
    const { link, exchange } = harness({
      list: [{ id: "A03", address: { coil: 2, doorInput: 900 } }],
    });
    exchange(packFb({ doorsOpen: [2] }));
    expect(await link.readState()).toMatchObject({
      states: [{ lockerId: "A03", door: "open" }],
    });
  });

  it("rejects slots past 5, duplicate slots and bad addresses", () => {
    const { link } = harness();
    expect(() =>
      link.setLockers([{ id: "A07", address: { coil: 6, doorInput: 6 } }]),
    ).toThrow(/register slot 0..5/);
    expect(() =>
      link.setLockers([
        { id: "A01", address: { coil: 1, doorInput: 0 } },
        { id: "A02", address: { coil: 1, doorInput: 1 } },
      ]),
    ).toThrow(/duplicate register slot/);
    expect(() =>
      link.setLockers([{ id: "A01", address: { coil: -1, doorInput: 0 } }]),
    ).toThrow(/invalid PLC address/);
    // Door inputs may repeat: they mean nothing on the word map.
    expect(() =>
      link.setLockers([
        { id: "A01", address: { coil: 0, doorInput: 7 } },
        { id: "A02", address: { coil: 1, doorInput: 7 } },
      ]),
    ).not.toThrow();
  });

  it("rejects bad options", () => {
    expect(() => new RegisterLink({ onlineMs: 0 })).toThrow();
    expect(() => new RegisterLink({ heartbeatMs: 1.5 })).toThrow();
    expect(() => new RegisterLink({ ackTimeoutMs: -1 })).toThrow();
  });
});

describe("RegisterLink: raw I/O for the Sistem page", () => {
  it("sets OPEN_REQ of a slot without waiting for the ack", async () => {
    const { link, exchange, cmdBits } = harness();
    exchange(0);
    await link.requestOpen(1);
    expect(cmdBits()).toBe(1 << 2);
  });

  it("refuses empty slots and offline requests", async () => {
    const { link, exchange } = harness();
    await expect(link.requestOpen(0)).rejects.toThrow(/offline/);
    exchange(0);
    await expect(link.requestOpen(4)).rejects.toThrow(/no locker/);
  });

  it("reads DOOR_OPEN by slot, false outside 0..5", async () => {
    const { link, exchange } = harness();
    link.exchanged();
    await expect(link.readDoorBits(0, 3)).rejects.toThrow(/not been read/);
    exchange(packFb({ doorsOpen: [1, 5] }));
    expect(await link.readDoorBits(0, 3)).toEqual([false, true, false]);
    expect(await link.readDoorBits(4, 3)).toEqual([false, true, false]);
  });
});
