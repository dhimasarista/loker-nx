import { describe, expect, it } from "vitest";
import { ModbusDriver, type ModbusClient } from "./index.js";

type FakeClient = ModbusClient & {
  writes: Array<{ address: number; value: boolean }>;
  reads: Array<{ address: number; length: number }>;
};

function fakeClient(
  inputs: boolean[] = [],
  failures: { write?: Error; read?: Error } = {},
): FakeClient {
  const writes: FakeClient["writes"] = [];
  const reads: FakeClient["reads"] = [];
  return {
    writes,
    reads,
    async writeCoil(address, value) {
      if (failures.write) throw failures.write;
      writes.push({ address, value });
    },
    async readDiscreteInputs(address, length) {
      if (failures.read) throw failures.read;
      reads.push({ address, length });
      return inputs.slice(0, length);
    },
  };
}

const lockers = [
  { id: "A01", address: { coil: 10, doorInput: 4 } },
  { id: "A02", address: { coil: 11, doorInput: 5 } },
];

describe("ModbusDriver", () => {
  it("pulses the locker's coil on unlock", async () => {
    const client = fakeClient();
    const driver = new ModbusDriver({ client, lockers });
    expect(await driver.unlock("A02")).toEqual({ ok: true });
    expect(client.writes).toEqual([{ address: 11, value: true }]);
  });

  it("rejects an unknown locker without touching the PLC", async () => {
    const client = fakeClient();
    const driver = new ModbusDriver({ client, lockers });
    expect(await driver.unlock("Z99")).toMatchObject({
      ok: false,
      code: "unknown_locker",
    });
    expect(client.writes).toEqual([]);
  });

  it("maps a failed write to io_error", async () => {
    const client = fakeClient([], { write: new Error("ETIMEDOUT") });
    const driver = new ModbusDriver({ client, lockers });
    expect(await driver.unlock("A01")).toEqual({
      ok: false,
      code: "io_error",
      message: "ETIMEDOUT",
    });
  });

  it("reads all door inputs in one span", async () => {
    const client = fakeClient([true, false]);
    const driver = new ModbusDriver({ client, lockers });
    const result = await driver.readState();
    expect(client.reads).toEqual([{ address: 4, length: 2 }]);
    expect(result).toEqual({
      ok: true,
      states: [
        { lockerId: "A01", door: "open" },
        { lockerId: "A02", door: "closed" },
      ],
    });
  });

  it("marks a door unknown when the PLC returns too few inputs", async () => {
    const client = fakeClient([false]);
    const driver = new ModbusDriver({ client, lockers });
    const result = await driver.readState();
    expect(result).toEqual({
      ok: true,
      states: [
        { lockerId: "A01", door: "closed" },
        { lockerId: "A02", door: "unknown" },
      ],
    });
  });

  it("maps a failed read to offline", async () => {
    const client = fakeClient([], { read: new Error("ECONNREFUSED") });
    const driver = new ModbusDriver({ client, lockers });
    expect(await driver.readState()).toEqual({
      ok: false,
      code: "offline",
      message: "ECONNREFUSED",
    });
  });

  it("describes non-Error throws", async () => {
    const client: ModbusClient = {
      writeCoil: () => Promise.reject("boom"),
      readDiscreteInputs: () => Promise.resolve([]),
    };
    const driver = new ModbusDriver({ client, lockers });
    expect(await driver.unlock("A01")).toMatchObject({ message: "boom" });
  });

  it.each([
    [[], /at least one/],
    [[lockers[0]!, { ...lockers[1]!, id: "A01" }], /duplicate locker id/i],
    [
      [lockers[0]!, { id: "A02", address: { coil: 10, doorInput: 5 } }],
      /duplicate coil/i,
    ],
    [
      [lockers[0]!, { id: "A02", address: { coil: 11, doorInput: 4 } }],
      /duplicate door input/i,
    ],
    [[{ id: "A01", address: { coil: -1, doorInput: 0 } }], /A01/],
    [
      [
        { id: "A01", address: { coil: 0, doorInput: 0 } },
        { id: "A02", address: { coil: 1, doorInput: 2000 } },
      ],
      /2000/,
    ],
  ])("rejects invalid locker maps (%#)", (map, message) => {
    expect(
      () => new ModbusDriver({ client: fakeClient(), lockers: map }),
    ).toThrow(message);
  });
});
