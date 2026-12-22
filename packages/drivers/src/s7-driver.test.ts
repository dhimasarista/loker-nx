import { describe, expect, it } from "vitest";
import {
  CLEAR_ATTEMPTS,
  S7Driver,
  S7Error,
  type MappedLocker,
  type MerkerBitWrite,
  type S7Link,
  type UnlockResult,
} from "./index.js";

const lockers: MappedLocker[] = [
  { id: "A01", address: { coil: 0, doorInput: 0 } },
  { id: "A02", address: { coil: 1, doorInput: 1 } },
  { id: "A04", address: { coil: 3, doorInput: 3 } },
];

/** Merker memory behind a fake link; failures are queued by the test. */
class FakeLink implements S7Link {
  readonly merker = new Map<number, number>();
  readonly calls: string[] = [];
  connected = false;
  failConnect: Error | null = null;
  failRead: Error | null = null;
  /** Fails every write for which this returns true. */
  failWhen: ((w: MerkerBitWrite) => boolean) | null = null;

  async connect(): Promise<void> {
    this.calls.push("connect");
    if (this.failConnect) throw this.failConnect;
    this.connected = true;
  }

  async readMerkerBytes(bytes: readonly number[]): Promise<number[]> {
    this.calls.push(`read ${bytes.map((b) => `MB${b}`).join(",")}`);
    if (!this.connected) throw new S7Error("not_connected", "not connected");
    if (this.failRead) throw this.failRead;
    return bytes.map((b) => this.merker.get(b) ?? 0);
  }

  async writeMerkerBits(writes: readonly MerkerBitWrite[]): Promise<void> {
    this.calls.push(
      `write ${writes.map((w) => `M${w.byte}.${w.bit}=${w.value ? 1 : 0}`).join(",")}`,
    );
    if (!this.connected) throw new S7Error("not_connected", "not connected");
    if (this.failWhen && writes.some(this.failWhen)) {
      throw new S7Error("write_failed", "the PLC refused the write");
    }
    for (const w of writes) {
      const old = this.merker.get(w.byte) ?? 0;
      const mask = 1 << w.bit;
      this.merker.set(w.byte, w.value ? old | mask : old & ~mask);
    }
  }

  async close(): Promise<void> {
    this.calls.push("close");
    this.connected = false;
  }

  /** Single-bit writes (the connect-time clear writes 12 at once). */
  bitWrites(): string[] {
    return this.calls
      .filter((c) => c.startsWith("write M") && !c.includes(","))
      .map((c) => c.slice("write ".length));
  }
}

function harness(options: { pulseMs?: number } = {}) {
  let ms = 1_000_000;
  const jobs: { fn: () => void; at: number; cancelled: boolean }[] = [];
  const link = new FakeLink();
  const lines: { level: string; message: string }[] = [];
  const driver = new S7Driver({
    link,
    pollMs: 200,
    lockers,
    ...(options.pulseMs !== undefined ? { pulseMs: options.pulseMs } : {}),
    clock: () => ms,
    schedule: (fn, delay) => {
      const job = { fn, at: ms + delay, cancelled: false };
      jobs.push(job);
      return () => {
        job.cancelled = true;
      };
    },
    log: {
      info: (message) => lines.push({ level: "info", message }),
      warn: (message) => lines.push({ level: "warn", message }),
      error: (message) => lines.push({ level: "error", message }),
    },
  });
  const advance = (by: number) => {
    ms += by;
    for (const job of jobs.splice(0)) {
      if (job.cancelled) continue;
      if (job.at <= ms) job.fn();
      else jobs.push(job);
    }
  };
  const pending = () => jobs.filter((j) => !j.cancelled);
  return { driver, link, advance, pending, lines };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
};

function track(promise: Promise<UnlockResult>) {
  const box: { result: UnlockResult | null } = { result: null };
  void promise.then((r) => {
    box.result = r;
  });
  return box;
}

describe("S7Driver: one exchange", () => {
  it("connects, clears every command bit and reads MB20 and MB21 together", async () => {
    const { driver, link } = harness();
    expect(await driver.exchange()).toBe(200);
    expect(link.calls[0]).toBe("connect");
    const clear = link.calls[1]!;
    expect(clear.split(",")).toHaveLength(12);
    expect(clear).toContain("M10.0=0");
    expect(clear).toContain("M11.5=0");
    expect(link.calls[2]).toBe("read MB20,MB21");
    expect(driver.status()).toMatchObject({
      connected: true,
      lastExchangeAt: 1_000_000,
      lastError: null,
    });
  });

  it("splits the door byte into one bit per locker (0 = open, 1 = closed)", async () => {
    const { driver, link } = harness();
    link.merker.set(20, 0b0011_0110);
    await driver.exchange();
    expect(await driver.readState()).toEqual({
      ok: true,
      states: [
        { lockerId: "A01", door: "open" },
        { lockerId: "A02", door: "closed" },
        { lockerId: "A04", door: "open" },
      ],
    });
    expect(await driver.readDoorBits(0, 6)).toEqual([
      true,
      false,
      false,
      true,
      false,
      false,
    ]);
    expect(await driver.readDoorBits(4, 4)).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  it("is offline before the first exchange and while the link is down", async () => {
    const { driver, link } = harness();
    expect(await driver.readState()).toMatchObject({
      ok: false,
      code: "offline",
    });
    link.failConnect = new S7Error("connect_failed", "refused");
    expect(await driver.exchange()).toBe(1000);
    expect(await driver.exchange()).toBe(2000);
    expect(driver.status()).toMatchObject({
      connected: false,
      lastError: "refused",
    });
    await expect(driver.readDoorBits(0, 1)).rejects.toThrow(/offline: refused/);
    link.failConnect = null;
    expect(await driver.exchange()).toBe(200);
    expect((await driver.readState()).ok).toBe(true);
  });

  it("goes offline when the read fails and reconnects with a clean command byte", async () => {
    const { driver, link } = harness();
    await driver.exchange();
    link.failRead = new S7Error("read_failed", "bad quality");
    await driver.exchange();
    expect(driver.status().connected).toBe(false);
    expect(link.calls.at(-1)).toBe("close");
    link.failRead = null;
    link.calls.length = 0;
    await driver.exchange();
    expect(link.calls[0]).toBe("connect");
    expect(link.calls[1]!.split(",")).toHaveLength(12);
  });

  it("counts as offline after onlineMs without an exchange", async () => {
    const { driver, advance } = harness();
    await driver.exchange();
    advance(10_000);
    expect(await driver.readState()).toMatchObject({
      ok: false,
      code: "offline",
    });
  });
});

describe("S7Driver: command pulses", () => {
  it("pulses the store bit of an empty locker: 1, hold 500 ms, 0", async () => {
    const { driver, link, advance, pending } = harness();
    link.merker.set(10, 0b1000_0000);
    await driver.exchange();
    const box = track(driver.unlock("A02"));
    await flush();
    expect(link.merker.get(10)).toBe(0b1000_0010);
    expect(box.result).toBeNull();
    expect(pending().map((j) => j.at - 1_000_000)).toEqual([500]);
    advance(499);
    await flush();
    expect(box.result).toBeNull();
    advance(1);
    await flush();
    expect(box.result).toEqual({ ok: true });
    expect(link.merker.get(10)).toBe(0b1000_0000);
    expect(link.bitWrites()).toEqual(["M10.1=1", "M10.1=0"]);
    expect(link.merker.get(11) ?? 0).toBe(0);
  });

  it.each([
    ["store", 0, "M10.3"],
    ["store", 1, "M10.3"],
    ["open", 0, "M10.3"],
    ["open", 1, "M10.3"],
    ["take", 0, "M11.3"],
    ["take", 1, "M11.3"],
  ] as const)(
    "intent %s with occupied=%i pulses %s (M21 never decides)",
    async (intent, occupied, bit) => {
      const { driver, link, advance } = harness();
      link.merker.set(21, occupied ? 0b0000_1000 : 0);
      await driver.exchange();
      const box = track(driver.unlock("A04", undefined, intent));
      await flush();
      advance(500);
      await flush();
      expect(box.result).toEqual({ ok: true });
      expect(link.bitWrites()).toEqual([`${bit}=1`, `${bit}=0`]);
    },
  );

  it("treats a call without intent as open (store bit)", async () => {
    const { driver, link, advance } = harness();
    link.merker.set(21, 0b0000_1000);
    await driver.exchange();
    const box = track(driver.unlock("A04"));
    await flush();
    advance(500);
    await flush();
    expect(box.result).toEqual({ ok: true });
    expect(link.bitWrites()).toEqual(["M10.3=1", "M10.3=0"]);
  });

  it("holds as long as pulseMs says", async () => {
    const { driver, advance, pending } = harness({ pulseMs: 1200 });
    await driver.exchange();
    void driver.unlock("A01");
    await flush();
    expect(pending().map((j) => j.at - 1_000_000)).toEqual([1200]);
    advance(1200);
    await flush();
  });

  it("does not clear the bit of a running pulse when an exchange runs meanwhile", async () => {
    const { driver, link, advance } = harness();
    await driver.exchange();
    const box = track(driver.unlock("A01"));
    await flush();
    await driver.exchange();
    await driver.exchange();
    expect(link.merker.get(10)).toBe(1);
    advance(500);
    await flush();
    expect(box.result).toEqual({ ok: true });
    expect(link.bitWrites()).toEqual(["M10.0=1", "M10.0=0"]);
  });

  it("keeps the commands of different lockers apart", async () => {
    const { driver, link, advance } = harness();
    link.merker.set(21, 0b0000_0001);
    await driver.exchange();
    const a = track(driver.unlock("A01", undefined, "take"));
    const b = track(driver.unlock("A02", undefined, "store"));
    await flush();
    expect(link.merker.get(11)).toBe(0b01);
    expect(link.merker.get(10)).toBe(0b10);
    advance(500);
    await flush();
    expect(a.result).toEqual({ ok: true });
    expect(b.result).toEqual({ ok: true });
    expect(link.merker.get(10)).toBe(0);
    expect(link.merker.get(11)).toBe(0);
  });

  it("runs a second unlock of the same locker on the same pulse", async () => {
    const { driver, link, advance } = harness();
    await driver.exchange();
    const first = driver.unlock("A01");
    const second = driver.unlock("A01");
    expect(second).toBe(first);
    await flush();
    advance(500);
    await flush();
    expect(await first).toEqual({ ok: true });
    expect(link.bitWrites()).toEqual(["M10.0=1", "M10.0=0"]);
    // Afterwards a new request is a new pulse.
    const third = track(driver.unlock("A01"));
    await flush();
    advance(500);
    await flush();
    expect(third.result).toEqual({ ok: true });
    expect(link.bitWrites()).toHaveLength(4);
  });

  it("refuses unknown lockers, offline links and passed deadlines", async () => {
    const { driver } = harness();
    expect(await driver.unlock("A01")).toMatchObject({
      ok: false,
      code: "offline",
    });
    await driver.exchange();
    expect(await driver.unlock("Z99")).toMatchObject({
      ok: false,
      code: "unknown_locker",
    });
    expect(await driver.unlock("A01", new Date(1_000_000))).toMatchObject({
      ok: false,
      code: "io_error",
    });
  });

  it("fails the unlock and goes offline when the 1 cannot be written", async () => {
    const { driver, link } = harness();
    await driver.exchange();
    link.failWhen = (w) => w.value;
    const result = await driver.unlock("A01");
    expect(result).toMatchObject({ ok: false, code: "io_error" });
    expect(result.ok ? "" : result.message).toMatch(/write of M10\.0 failed/);
    expect(driver.status().connected).toBe(false);
    link.failWhen = null;
    await driver.exchange();
    expect(link.merker.get(10) ?? 0).toBe(0);
    expect((await driver.readState()).ok).toBe(true);
  });

  it("requestOpen pulses the slot and throws when it failed", async () => {
    const { driver, link, advance } = harness();
    await driver.exchange();
    const done = driver.requestOpen(1);
    await flush();
    advance(500);
    await expect(done).resolves.toBeUndefined();
    expect(link.bitWrites()).toEqual(["M10.1=1", "M10.1=0"]);
    await expect(driver.requestOpen(5)).rejects.toThrow(/no locker/);
  });
});

describe("S7Driver: a command bit that will not clear", () => {
  async function stuck(slotId: "A01" | "A02") {
    const h = harness();
    await h.driver.exchange();
    const box = track(h.driver.unlock(slotId));
    await flush();
    h.link.failWhen = (w) => !w.value;
    h.advance(500);
    await flush();
    for (let i = 1; i < CLEAR_ATTEMPTS; i++) {
      h.advance(200);
      await flush();
    }
    return { ...h, box };
  }

  it("retries, then reports a loud error and keeps the bit marked", async () => {
    const { driver, lines, box } = await stuck("A01");
    expect(box.result).toMatchObject({ ok: false, code: "io_error" });
    const message = box.result && !box.result.ok ? box.result.message : "";
    expect(message).toMatch(/M10\.0 could NOT be cleared after 3 attempts/);
    expect(lines.some((l) => l.level === "error")).toBe(true);
    expect(driver.status().lastError).toBe(message);
    expect(driver.status().connected).toBe(false);
  });

  it("clears the marked bit on the next successful exchange and allows unlocks again", async () => {
    const { driver, link, advance, box } = await stuck("A02");
    expect(box.result).toMatchObject({ ok: false });
    expect(link.merker.get(10)).toBe(0b10);
    link.failWhen = null;
    await driver.exchange();
    expect(link.merker.get(10)).toBe(0);
    const next = track(driver.unlock("A02"));
    await flush();
    advance(500);
    await flush();
    expect(next.result).toEqual({ ok: true });
  });

  it("succeeds when the second attempt to clear works", async () => {
    const { driver, link, advance } = harness();
    await driver.exchange();
    const box = track(driver.unlock("A01"));
    await flush();
    let refusals = 1;
    link.failWhen = (w) => !w.value && refusals-- > 0;
    advance(500);
    await flush();
    advance(200);
    await flush();
    expect(box.result).toEqual({ ok: true });
    expect(link.merker.get(10)).toBe(0);
    expect(driver.status().connected).toBe(true);
  });
});

describe("S7Driver: stop", () => {
  it("ends a running pulse at once and clears every command bit", async () => {
    const { driver, link } = harness();
    await driver.exchange();
    const box = track(driver.unlock("A01"));
    await flush();
    expect(link.merker.get(10)).toBe(1);
    link.calls.length = 0;
    await driver.stop();
    expect(link.merker.get(10)).toBe(0);
    expect(box.result).toMatchObject({ ok: false, code: "offline" });
    const lastWrite = link.calls.filter((c) => c.startsWith("write")).at(-1)!;
    expect(lastWrite.split(",")).toHaveLength(12);
    expect(link.calls.at(-1)).toBe("close");
  });
});

describe("S7Driver: options", () => {
  it("rejects bytes that are not distinct or a pulse out of range", () => {
    const link = new FakeLink();
    expect(
      () => new S7Driver({ link, pollMs: 200, storeByte: 10, takeByte: 10 }),
    ).toThrow(/distinct/);
    expect(() => new S7Driver({ link, pollMs: 200, pulseMs: 10 })).toThrow(
      /pulseMs/,
    );
    expect(() => new S7Driver({ link, pollMs: 200, doorByte: -1 })).toThrow(
      /doorByte/,
    );
  });

  it("uses the configured bytes", async () => {
    const link = new FakeLink();
    const driver = new S7Driver({
      link,
      pollMs: 200,
      lockers,
      storeByte: 30,
      takeByte: 31,
      doorByte: 40,
      occupiedByte: 41,
    });
    await driver.exchange();
    expect(link.calls).toContain("read MB40,MB41");
    expect(link.calls[1]).toContain("M30.0=0");
    expect(link.calls[1]).toContain("M31.5=0");
  });
});

describe("S7Driver: log volume while the PLC stays down", () => {
  it("logs the first failure, then a failed retry at most once a minute", async () => {
    const { driver, link, advance, lines } = harness();
    link.failConnect = new S7Error("connect_failed", "refused");
    for (let i = 0; i < 12; i++) {
      await driver.exchange();
      advance(10_000);
    }
    const warns = lines.filter((l) => l.message === "S7 link failed");
    const retries = lines.filter((l) => l.message === "S7 link retry failed");
    expect(warns).toHaveLength(1);
    // 12 failures over 110 s: the first retry, then one per minute.
    expect(retries.length).toBeGreaterThanOrEqual(1);
    expect(retries.length).toBeLessThanOrEqual(3);
  });
});
