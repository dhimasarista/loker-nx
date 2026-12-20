import { describe, expect, it } from "vitest";
import {
  CMD_REFRESH_MS,
  S7Driver,
  S7Error,
  packFb,
  type MappedLocker,
  type S7Link,
  type UnlockResult,
} from "./index.js";

const lockers: MappedLocker[] = [
  { id: "A01", address: { coil: 0, doorInput: 0 } },
  { id: "A02", address: { coil: 1, doorInput: 1 } },
];

/** A PLC data block behind a fake link; failures are queued by the test. */
class FakeLink implements S7Link {
  readonly block = new Map<number, number>();
  readonly calls: string[] = [];
  connected = false;
  failConnect: Error | null = null;
  failRead: Error | null = null;
  failWrite: Error | null = null;
  missingFb = false;

  async connect(): Promise<void> {
    this.calls.push("connect");
    if (this.failConnect) throw this.failConnect;
    this.connected = true;
  }

  async readWords(db: number, offsets: readonly number[]): Promise<number[]> {
    this.calls.push(`read DB${db} ${offsets.join(",")}`);
    if (!this.connected) throw new S7Error("not_connected", "not connected");
    if (this.failRead) throw this.failRead;
    if (this.missingFb) return [this.block.get(offsets[0]!) ?? 0];
    return offsets.map((o) => this.block.get(o) ?? 0);
  }

  async writeWord(db: number, offset: number, value: number): Promise<void> {
    this.calls.push(`write DB${db} ${offset}=${value}`);
    if (!this.connected) throw new S7Error("not_connected", "not connected");
    if (this.failWrite) throw this.failWrite;
    this.block.set(offset, value);
  }

  async close(): Promise<void> {
    this.calls.push("close");
    this.connected = false;
  }

  writes(): string[] {
    return this.calls.filter((c) => c.startsWith("write"));
  }
}

function harness(options: { pollMs?: number } = {}) {
  let ms = 1_000_000;
  const jobs: { fn: () => void; at: number; cancelled: boolean }[] = [];
  const link = new FakeLink();
  const lines: { level: string; message: string }[] = [];
  const driver = new S7Driver({
    link,
    db: 10,
    cmdOffset: 0,
    fbOffset: 2,
    pollMs: options.pollMs ?? 200,
    lockers,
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
  return { driver, link, advance, jobs, lines, now: () => ms };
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
  it("connects, reads CMD and FB in one request and writes CMD", async () => {
    const { driver, link } = harness();
    driver.setInUse(["A01"]);
    expect(await driver.exchange()).toBe(200);
    expect(link.calls).toEqual(["connect", "read DB10 0,2", "write DB10 0=2"]);
    expect(driver.status()).toMatchObject({
      connected: true,
      lastExchangeAt: 1_000_000,
      lastError: null,
    });
    expect((await driver.readState()).ok).toBe(true);
  });

  it("writes CMD only when it changed or once a second", async () => {
    const { driver, link, advance } = harness();
    await driver.exchange();
    advance(200);
    await driver.exchange();
    expect(link.writes()).toHaveLength(1);
    driver.setInUse(["A02"]);
    await driver.exchange();
    expect(link.writes()).toEqual(["write DB10 0=0", "write DB10 0=8"]);
    // SYS_HB flips at the next full second, which also changes CMD.
    advance(CMD_REFRESH_MS);
    await driver.exchange();
    expect(link.writes()).toHaveLength(3);
    expect(link.block.get(0)).toBe(0x8008);
  });

  it("rewrites CMD at least every second even when SYS_HB would not change", async () => {
    const { driver, link, advance } = harness();
    advance(500);
    await driver.exchange();
    // Two seconds on, SYS_HB has the same value: only the refresh writes.
    advance(2000);
    await driver.exchange();
    expect(link.writes()).toHaveLength(2);
  });

  it("runs the open handshake over the data block", async () => {
    const { driver, link } = harness();
    await driver.exchange();
    const pending = track(driver.unlock("A02"));
    await driver.exchange();
    expect(link.block.get(0)! & 0x7fff).toBe(1 << 2);
    link.block.set(2, packFb({ acks: [1] }));
    await driver.exchange();
    await flush();
    expect(pending.result).toEqual({ ok: true });
    // The ack and the cleared request travel in the same exchange.
    expect(link.block.get(0)! & 0x7fff).toBe(0);
  });

  it("goes offline on a failed read with the reason and backs off 1 s to 10 s", async () => {
    const { driver, link, lines } = harness();
    await driver.exchange();
    link.failRead = new S7Error("read_failed", "S7 read failed: bad quality");
    expect(await driver.exchange()).toBe(1000);
    const down = await driver.readState();
    expect(down).toEqual({
      ok: false,
      code: "offline",
      message: "S7 read failed: bad quality",
    });
    expect(driver.status()).toMatchObject({
      connected: false,
      lastError: "S7 read failed: bad quality",
      lastErrorAt: 1_000_000,
    });
    expect(link.calls.at(-1)).toBe("close");
    const delays: number[] = [];
    for (let i = 0; i < 5; i++) delays.push(await driver.exchange());
    expect(delays).toEqual([2000, 4000, 8000, 10_000, 10_000]);
    expect(lines.filter((l) => l.level === "warn")).toHaveLength(1);

    link.failRead = null;
    expect(await driver.exchange()).toBe(200);
    expect((await driver.readState()).ok).toBe(true);
    expect(lines.at(-1)?.message).toBe("S7 link back online");
    expect(driver.status().lastError).toBe("S7 read failed: bad quality");
  });

  it("goes offline when the CMD write fails, without flickering online", async () => {
    const { driver, link } = harness();
    link.failWrite = new Error("write refused");
    await driver.exchange();
    expect(await driver.readState()).toMatchObject({
      ok: false,
      message: "write refused",
    });
    expect(driver.status().lastExchangeAt).toBeNull();
  });

  it("reports a refused connection and keeps retrying", async () => {
    const { driver, link } = harness();
    link.failConnect = new S7Error("connect_failed", "connect ECONNREFUSED");
    expect(await driver.exchange()).toBe(1000);
    expect(await driver.readState()).toMatchObject({
      ok: false,
      message: "connect ECONNREFUSED",
    });
    link.failConnect = null;
    expect(await driver.exchange()).toBe(200);
    expect(link.calls.filter((c) => c === "connect")).toHaveLength(2);
  });

  it("treats a read without FB as a failure", async () => {
    const { driver, link } = harness();
    link.missingFb = true;
    await driver.exchange();
    expect(driver.status().lastError).toMatch(/FB missing/);
  });

  it("rewrites CMD right after a reconnect", async () => {
    const { driver, link } = harness();
    await driver.exchange();
    link.failRead = new Error("reset");
    await driver.exchange();
    link.failRead = null;
    link.block.set(0, 0x0fff);
    await driver.exchange();
    expect(link.block.get(0)).toBe(0);
  });
});

describe("S7Driver: poll loop", () => {
  it("polls every pollMs and stops cleanly", async () => {
    const { driver, link, advance, jobs } = harness();
    await driver.start();
    // The first exchange has settled when start() resolves.
    expect(driver.status().lastExchangeAt).toBe(1_000_000);
    await driver.start();
    expect(link.calls.filter((c) => c.startsWith("read"))).toHaveLength(1);
    advance(200);
    await flush();
    expect(link.calls.filter((c) => c.startsWith("read"))).toHaveLength(2);
    await driver.stop();
    expect(jobs.every((j) => j.cancelled)).toBe(true);
    expect(link.calls.at(-1)).toBe("close");
    expect(driver.status().connected).toBe(false);
  });

  it("waits the backoff after a failure", async () => {
    const { driver, link, advance } = harness();
    link.failConnect = new Error("down");
    driver.start();
    await flush();
    advance(999);
    await flush();
    expect(link.calls.filter((c) => c === "connect")).toHaveLength(1);
    advance(1);
    await flush();
    expect(link.calls.filter((c) => c === "connect")).toHaveLength(2);
    await driver.stop();
  });

  it("clears OPEN_REQ in the PLC and fails waiting unlocks on stop", async () => {
    const { driver, link } = harness();
    driver.start();
    await flush();
    const pending = track(driver.unlock("A01"));
    await driver.exchange();
    expect(link.block.get(0)! & 1).toBe(1);
    await driver.stop();
    await flush();
    expect(pending.result).toMatchObject({ ok: false, code: "offline" });
    expect(link.block.get(0)! & 1).toBe(0);
  });

  it("closes without a last write when the link is down", async () => {
    const { driver, link } = harness();
    link.failConnect = new Error("down");
    driver.start();
    await flush();
    await driver.stop();
    expect(link.writes()).toHaveLength(0);
  });
});

describe("S7Driver: options", () => {
  const base = {
    link: new FakeLink(),
    db: 10,
    cmdOffset: 0,
    fbOffset: 2,
    pollMs: 200,
  };

  it("rejects a bad data block, offsets and overlapping words", () => {
    expect(() => new S7Driver({ ...base, db: 0 })).toThrow(/db must be/);
    expect(() => new S7Driver({ ...base, cmdOffset: -2 })).toThrow(/cmdOffset/);
    expect(() => new S7Driver({ ...base, fbOffset: 1.5 })).toThrow(/fbOffset/);
    expect(() => new S7Driver({ ...base, fbOffset: 1 })).toThrow(/overlap/);
    expect(() => new S7Driver({ ...base, pollMs: 0 })).toThrow(/pollMs/);
  });

  it("keeps the maximum backoff at least the minimum", async () => {
    const link = new FakeLink();
    link.failConnect = new Error("down");
    const driver = new S7Driver({
      ...base,
      link,
      minBackoffMs: 50,
      maxBackoffMs: 10,
    });
    expect(await driver.exchange()).toBe(50);
    expect(await driver.exchange()).toBe(50);
  });
});
