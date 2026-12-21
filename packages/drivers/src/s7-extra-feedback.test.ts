import { describe, expect, it } from "vitest";
import {
  S7Driver,
  type ExtraSignal,
  type MappedLocker,
  type MerkerBitWrite,
  type S7Link,
  type UnlockResult,
} from "./index.js";

const lockers: MappedLocker[] = [
  { id: "A01", address: { coil: 0, doorInput: 0 } },
  { id: "A02", address: { coil: 1, doorInput: 1 } },
];

class FakeLink implements S7Link {
  readonly merker = new Map<number, number>();
  readonly reads: number[][] = [];
  readonly writes: MerkerBitWrite[][] = [];
  connected = false;
  failRead = false;

  async connect(): Promise<void> {
    this.connected = true;
  }

  async readMerkerBytes(bytes: readonly number[]): Promise<number[]> {
    this.reads.push([...bytes]);
    if (this.failRead) throw new Error("read failed");
    return bytes.map((b) => this.merker.get(b) ?? 0);
  }

  async writeMerkerBits(writes: readonly MerkerBitWrite[]): Promise<void> {
    this.writes.push([...writes]);
    for (const w of writes) {
      const old = this.merker.get(w.byte) ?? 0;
      const mask = 1 << w.bit;
      this.merker.set(w.byte, w.value ? old | mask : old & ~mask);
    }
  }

  async close(): Promise<void> {
    this.connected = false;
  }

  setBit(byte: number, bit: number, value: boolean): void {
    const old = this.merker.get(byte) ?? 0;
    const mask = 1 << bit;
    this.merker.set(byte, value ? old | mask : old & ~mask);
  }
}

const sig = (over: Partial<ExtraSignal>): ExtraSignal => ({
  key: "s",
  label: "Signal",
  byte: 22,
  bit: 0,
  scope: "global",
  kind: "info",
  activeHigh: true,
  ...over,
});

function harness(
  extraSignals: readonly ExtraSignal[],
  options: { heartbeatTimeoutMs?: number; doneTimeoutMs?: number } = {},
) {
  let ms = 1_000_000;
  const jobs: { fn: () => void; at: number; cancelled: boolean }[] = [];
  const link = new FakeLink();
  const driver = new S7Driver({
    link,
    pollMs: 200,
    lockers,
    extraSignals,
    ...options,
    clock: () => ms,
    schedule: (fn, delay) => {
      const job = { fn, at: ms + delay, cancelled: false };
      jobs.push(job);
      return () => {
        job.cancelled = true;
      };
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
  return { driver, link, advance, now: () => ms };
}

const flush = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r));
};

function track(promise: Promise<UnlockResult>) {
  const box: { result: UnlockResult | null } = { result: null };
  void promise.then((r) => {
    box.result = r;
  });
  return box;
}

describe("S7Driver extra feedback: reading", () => {
  it("reads the extra bytes in the same single request, each byte once", async () => {
    const { driver, link } = harness([
      sig({ key: "a", byte: 22, bit: 0 }),
      sig({ key: "b", byte: 22, bit: 1 }),
      sig({ key: "c", byte: 23, bit: 0, scope: "locker" }),
      sig({ key: "d", byte: 20, bit: 7 }),
    ]);
    await driver.exchange();
    expect(link.reads).toEqual([[20, 21, 22, 23]]);
  });

  it("splits the bits into a read-only snapshot", async () => {
    const { driver, link } = harness([
      sig({ key: "g", byte: 22, bit: 3 }),
      sig({ key: "l", byte: 23, bit: 0, scope: "locker", kind: "fault" }),
    ]);
    link.merker.set(22, 0b1000);
    link.merker.set(23, 0b000110);
    await driver.exchange();
    const snapshot = driver.extraFeedback();
    expect(snapshot).toHaveLength(7);
    expect(snapshot[0]).toMatchObject({ address: "M22.3", active: true });
    expect(snapshot.filter((e) => e.key === "l").map((e) => e.active)).toEqual([
      false,
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(link.writes.every((w) => w.every((b) => b.byte < 12))).toBe(true);
  });

  it("records the time of a change and forgets values while offline", async () => {
    const { driver, link, advance } = harness([sig({ key: "g" })]);
    await driver.exchange();
    expect(driver.extraFeedback()[0]!.changedAt).toBeNull();
    advance(500);
    link.setBit(22, 0, true);
    await driver.exchange();
    expect(driver.extraFeedback()[0]).toMatchObject({
      active: true,
      changedAt: 1_000_500,
    });
    link.failRead = true;
    await driver.exchange();
    expect(driver.extraFeedback()[0]).toMatchObject({
      active: null,
      changedAt: null,
    });
  });
});

describe("S7Driver extra feedback: off by default", () => {
  it("reads only MB20 and MB21 and has no snapshot without signals", async () => {
    const { driver, link } = harness([]);
    await driver.exchange();
    expect(link.reads).toEqual([[20, 21]]);
    expect(driver.extraFeedback()).toEqual([]);
    expect((await driver.readState()).ok).toBe(true);
  });

  it("refuses an invalid list at construction", () => {
    expect(() => harness([sig({ key: "a", byte: 10 })])).toThrow(
      /command byte/,
    );
  });
});

describe("S7Driver extra feedback: heartbeat", () => {
  const beat = sig({ key: "hb", kind: "heartbeat", bit: 0 });

  it("stays online while the heartbeat toggles", async () => {
    const { driver, link, advance } = harness([beat], {
      heartbeatTimeoutMs: 5000,
    });
    for (let i = 0; i < 6; i++) {
      link.setBit(22, 0, i % 2 === 0);
      await driver.exchange();
      advance(2000);
    }
    expect((await driver.readState()).ok).toBe(true);
  });

  it("reports CPU not running when the heartbeat stops, and recovers when it toggles", async () => {
    const { driver, link, advance } = harness([beat], {
      heartbeatTimeoutMs: 5000,
    });
    await driver.exchange();
    advance(4000);
    await driver.exchange();
    expect((await driver.readState()).ok).toBe(true);
    advance(1500);
    await driver.exchange();
    const down = await driver.readState();
    expect(down).toMatchObject({ ok: false, code: "offline" });
    expect(JSON.stringify(down)).toMatch(/CPU not running \/ no heartbeat/);
    // The link itself is fine: only the heartbeat marks the PLC offline.
    expect(driver.status().connected).toBe(true);
    await expect(driver.unlock("A01")).resolves.toMatchObject({
      ok: false,
      code: "offline",
    });
    link.setBit(22, 0, true);
    await driver.exchange();
    expect((await driver.readState()).ok).toBe(true);
  });

  it("gives a fresh grace period after a reconnect", async () => {
    const { driver, link, advance } = harness([beat], {
      heartbeatTimeoutMs: 5000,
    });
    await driver.exchange();
    advance(6000);
    link.failRead = true;
    await driver.exchange();
    link.failRead = false;
    await driver.exchange();
    expect((await driver.readState()).ok).toBe(true);
  });
});

describe("S7Driver extra feedback: done (command ack)", () => {
  const done = sig({
    key: "done",
    kind: "done",
    scope: "locker",
    byte: 24,
    bit: 0,
  });

  async function started(options: { doneTimeoutMs?: number } = {}) {
    const h = harness([done], options);
    await h.driver.exchange();
    return h;
  }

  it("waits for the done signal and succeeds when it goes active", async () => {
    const { driver, link, advance } = await started();
    const unlock = track(driver.unlock("A02"));
    await flush();
    // A02 is slot 1: store bit M10.1 is up.
    expect(link.merker.get(10)).toBe(0b10);
    advance(500); // pulse over, bit cleared, still waiting for done
    await flush();
    expect(link.merker.get(10)).toBe(0);
    expect(unlock.result).toBeNull();
    advance(200);
    link.setBit(24, 1, true); // locker 2 done
    await driver.exchange();
    await flush();
    expect(unlock.result).toEqual({ ok: true });
  });

  it("reports a clear error when done never goes active", async () => {
    const { driver, advance } = await started({ doneTimeoutMs: 3000 });
    const unlock = track(driver.unlock("A01"));
    await flush();
    advance(500);
    await flush();
    advance(2500);
    await flush();
    expect(unlock.result).toMatchObject({
      ok: false,
      code: "io_error",
      message: expect.stringMatching(
        /did not acknowledge the command: done M24\.0 did not go active within 3000 ms/,
      ),
    });
  });

  it("does not accept a done bit that was already active before the command", async () => {
    const { driver, link, advance } = harness([done], { doneTimeoutMs: 1000 });
    link.setBit(24, 0, true);
    await driver.exchange();
    await driver.exchange();
    const unlock = track(driver.unlock("A01"));
    await flush();
    advance(500);
    await flush();
    await driver.exchange();
    advance(600);
    await flush();
    expect(unlock.result).toMatchObject({ ok: false, code: "io_error" });
  });

  it("ignores the done signal of another locker", async () => {
    const { driver, link, advance } = await started({ doneTimeoutMs: 1000 });
    const unlock = track(driver.unlock("A01"));
    await flush();
    link.setBit(24, 1, true); // locker 2, not 1
    await driver.exchange();
    advance(1000);
    await flush();
    expect(unlock.result).toMatchObject({ ok: false, code: "io_error" });
  });

  it("keeps today's timing with no done signal configured", async () => {
    const { driver, advance } = harness([sig({ key: "x", kind: "info" })]);
    await driver.exchange();
    const unlock = track(driver.unlock("A01"));
    await flush();
    expect(unlock.result).toBeNull();
    advance(500);
    await flush();
    expect(unlock.result).toEqual({ ok: true });
  });
});
