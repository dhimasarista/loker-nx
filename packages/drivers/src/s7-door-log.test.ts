import { describe, expect, it } from "vitest";
import { S7Driver, type MerkerBitWrite, type S7Link } from "./index.js";

class FakeLink implements S7Link {
  readonly merker = new Map<number, number>();
  async connect(): Promise<void> {}
  async readMerkerBytes(bytes: readonly number[]): Promise<number[]> {
    return bytes.map((b) => this.merker.get(b) ?? 0);
  }
  async writeMerkerBits(writes: readonly MerkerBitWrite[]): Promise<void> {
    void writes;
  }
  async close(): Promise<void> {}
}

type Line = {
  message: string;
  context?: Readonly<Record<string, unknown>> | undefined;
};

const lockers = [0, 1, 2, 3, 4, 5].map((slot) => ({
  id: `A0${slot + 1}`,
  address: { coil: slot, doorInput: slot },
}));

function rig(doorOpenLevel?: 0 | 1) {
  let now = 1_000_000;
  const link = new FakeLink();
  const lines: Line[] = [];
  const driver = new S7Driver({
    link,
    pollMs: 200,
    lockers,
    doorDebounceMs: 0,
    ...(doorOpenLevel !== undefined ? { doorOpenLevel } : {}),
    clock: () => now,
    log: {
      info: (message, context) => lines.push({ message, context }),
      warn: () => undefined,
    },
  });
  const poll = async (door: number, occupied = 0) => {
    now += 200;
    link.merker.set(20, door);
    link.merker.set(21, occupied);
    await driver.exchange();
  };
  return { driver, poll, lines };
}

const doorLines = (lines: Line[]) =>
  lines.filter((l) => l.message === "door byte read from the PLC");

describe("S7 door byte log (field diagnosis)", () => {
  it("shows every door closed for MB20=0b00111111 (the real PLC at rest)", async () => {
    const { driver, poll } = rig();
    await poll(0b00111111, 0b001000);
    const state = await driver.readState();
    if (!state.ok) throw new Error("offline");
    expect(state.states.map((s) => s.door)).toEqual(Array(6).fill("closed"));
    expect(await driver.readDoorBits(0, 6)).toEqual(Array(6).fill(false));
  });

  it("maps bits 1, 2 and 5 at 0 to lockers 2, 3 and 6 open", async () => {
    const { driver, poll } = rig();
    await poll(0b011001);
    const state = await driver.readState();
    if (!state.ok) throw new Error("offline");
    expect(
      state.states.filter((s) => s.door === "open").map((s) => s.lockerId),
    ).toEqual(["A02", "A03", "A06"]);
  });

  it("shows the occupied lamp of locker 4 for MB21 bit 3", async () => {
    const { driver, poll } = rig();
    await poll(0b00111111, 0b00001000);
    expect(await driver.readLampBits(0, 6)).toEqual([
      false,
      false,
      false,
      true,
      false,
      false,
    ]);
  });

  it("the old level (S7_DOOR_OPEN_LEVEL=1) reads bit 1 as open", async () => {
    const { driver, poll } = rig(1);
    await poll(0b100110);
    const state = await driver.readState();
    if (!state.ok) throw new Error("offline");
    expect(
      state.states.filter((s) => s.door === "open").map((s) => s.lockerId),
    ).toEqual(["A02", "A03", "A06"]);
  });

  it("logs the raw door byte and the doors it means on the first read and each change", async () => {
    const { poll, lines } = rig();
    await poll(0b011001, 0b000010);
    await poll(0b011001, 0b000010);
    await poll(0b100110, 0b000010);
    const found = doorLines(lines);
    expect(found).toHaveLength(2);
    expect(found[0]?.context).toMatchObject({
      door: "MB20=0b011001",
      open: "LOKER 2, 3, 6",
      occupied: "MB21=0b000010",
    });
    expect(found[1]?.context).toMatchObject({
      door: "MB20=0b100110",
      open: "LOKER 1, 4, 5",
    });
  });
});
