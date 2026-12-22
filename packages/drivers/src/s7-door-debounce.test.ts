import { describe, expect, it } from "vitest";
import {
  DEFAULT_DOOR_DEBOUNCE_MS,
  S7Driver,
  S7Error,
  type MerkerBitWrite,
  type S7Link,
} from "./index.js";

class FakeLink implements S7Link {
  readonly merker = new Map<number, number>();
  failRead: Error | null = null;
  connected = false;
  async connect(): Promise<void> {
    this.connected = true;
  }
  async readMerkerBytes(bytes: readonly number[]): Promise<number[]> {
    if (!this.connected) throw new S7Error("not_connected", "not connected");
    if (this.failRead) throw this.failRead;
    return bytes.map((b) => this.merker.get(b) ?? 0);
  }
  async writeMerkerBits(writes: readonly MerkerBitWrite[]): Promise<void> {
    for (const w of writes) {
      const old = this.merker.get(w.byte) ?? 0;
      const mask = 1 << w.bit;
      this.merker.set(w.byte, w.value ? old | mask : old & ~mask);
    }
  }
  async close(): Promise<void> {
    this.connected = false;
  }
}

const lockers = [
  { id: "A01", address: { coil: 0, doorInput: 0 } },
  { id: "A02", address: { coil: 1, doorInput: 1 } },
];

/** A driver on a hand-driven clock; poll() reads once at the given time. */
function rig(doorDebounceMs?: number) {
  let now = 1_000_000;
  const link = new FakeLink();
  const changes: string[] = [];
  const driver = new S7Driver({
    link,
    pollMs: 200,
    lockers,
    // These cases are written with 1 = open; the polarity has its own tests.
    doorOpenLevel: 1,
    ...(doorDebounceMs !== undefined ? { doorDebounceMs } : {}),
    clock: () => now,
    onDoorChange: () => changes.push(`@${now - 1_000_000}`),
  });
  const poll = async (door: number, atMs: number) => {
    now = 1_000_000 + atMs;
    link.merker.set(20, door);
    await driver.exchange();
    const state = await driver.readState();
    if (!state.ok) throw new Error("offline");
    return state.states.map((s) => s.door);
  };
  return { driver, link, poll, changes };
}

describe("S7Driver: door debounce", () => {
  it("defaults to 500 ms", () => {
    expect(DEFAULT_DOOR_DEBOUNCE_MS).toBe(500);
  });

  it("accepts the first reading after connect at once", async () => {
    const { poll } = rig();
    expect(await poll(0b01, 0)).toEqual(["open", "closed"]);
  });

  it("suppresses a 0.31 s glitch (closed, open, closed)", async () => {
    const { poll, changes } = rig(500);
    expect(await poll(0, 0)).toEqual(["closed", "closed"]);
    expect(await poll(0, 200)).toEqual(["closed", "closed"]);
    expect(await poll(1, 400)).toEqual(["closed", "closed"]);
    expect(await poll(1, 600)).toEqual(["closed", "closed"]);
    expect(await poll(0, 710)).toEqual(["closed", "closed"]);
    expect(await poll(0, 910)).toEqual(["closed", "closed"]);
    expect(changes).toEqual([]);
  });

  it("suppresses an open-closed-open bounce of 0.62 s on an open door", async () => {
    const { poll } = rig(1000);
    expect(await poll(0b10, 0)).toEqual(["closed", "open"]);
    expect(await poll(0, 140)).toEqual(["closed", "open"]);
    expect(await poll(0b10, 760)).toEqual(["closed", "open"]);
    expect(await poll(0b10, 960)).toEqual(["closed", "open"]);
  });

  it("reports a 4.7 s open pulse after the debounce, then closed", async () => {
    const { poll, changes } = rig(500);
    expect(await poll(0, 0)).toEqual(["closed", "closed"]);
    expect(await poll(1, 160)).toEqual(["closed", "closed"]);
    expect(await poll(1, 360)).toEqual(["closed", "closed"]);
    expect(await poll(1, 560)).toEqual(["closed", "closed"]);
    expect(await poll(1, 660)).toEqual(["open", "closed"]);
    for (let t = 860; t < 4860; t += 200) {
      expect(await poll(1, t)).toEqual(["open", "closed"]);
    }
    expect(await poll(0, 4860)).toEqual(["open", "closed"]);
    expect(await poll(0, 5060)).toEqual(["open", "closed"]);
    expect(await poll(0, 5360)).toEqual(["closed", "closed"]);
    expect(changes).toEqual(["@660", "@5360"]);
  });

  it("with 0 ms behaves as before: every reading counts at once", async () => {
    const { poll, changes } = rig(0);
    expect(await poll(0, 0)).toEqual(["closed", "closed"]);
    expect(await poll(1, 200)).toEqual(["open", "closed"]);
    expect(await poll(0, 400)).toEqual(["closed", "closed"]);
    expect(changes).toEqual(["@200", "@400"]);
  });

  it("forgets the debounce when the link drops: the first reading after is immediate", async () => {
    const { poll, link, driver } = rig(500);
    expect(await poll(0, 0)).toEqual(["closed", "closed"]);
    link.failRead = new S7Error("read_failed", "closed by the PLC");
    await driver.exchange();
    expect((await driver.readState()).ok).toBe(false);
    link.failRead = null;
    expect(await poll(1, 5400)).toEqual(["open", "closed"]);
  });

  it("default polarity: bit 0 = open, bit 1 = closed, nothing opens on 0b11", async () => {
    let now = 1_000_000;
    const link = new FakeLink();
    const driver = new S7Driver({
      link,
      pollMs: 200,
      lockers,
      clock: () => now,
    });
    const read = async (door: number) => {
      now += 200;
      link.merker.set(20, door);
      await driver.exchange();
      const state = await driver.readState();
      if (!state.ok) throw new Error("offline");
      return state.states.map((s) => s.door);
    };
    expect(await read(0b11)).toEqual(["closed", "closed"]);
    expect(await read(0b10)).toEqual(["closed", "closed"]);
    expect(await read(0b10)).toEqual(["closed", "closed"]);
    expect(await read(0b10)).toEqual(["closed", "closed"]);
    expect(await read(0b10)).toEqual(["open", "closed"]);
  });

  it("rejects a debounce out of range", () => {
    const link = new FakeLink();
    expect(
      () => new S7Driver({ link, pollMs: 200, doorDebounceMs: -1 }),
    ).toThrow(/doorDebounceMs/);
    expect(
      () => new S7Driver({ link, pollMs: 200, doorDebounceMs: 5001 }),
    ).toThrow(/doorDebounceMs/);
  });

  it("keeps the raw door bits for the Sistem page", async () => {
    const { poll, driver } = rig(500);
    await poll(0, 0);
    await poll(1, 200);
    expect(await driver.readDoorBits(0, 2)).toEqual([true, false]);
  });
});
