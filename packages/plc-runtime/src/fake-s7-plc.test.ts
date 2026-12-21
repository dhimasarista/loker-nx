import net from "node:net";
import NodeS7 from "nodes7";
import { afterEach, describe, expect, it } from "vitest";
import {
  NodeS7Link,
  merkerBitAddress,
  merkerByteAddress,
} from "./s7-client.js";
import { FakeS7Plc } from "./test-support/fake-s7-plc.js";

/**
 * The fake CPU is checked against the real nodes7 client: when nodes7
 * connects, reads and writes through it, the fake frames TPKT, COTP and
 * S7comm the way nodes7 (and the CPUs nodes7 is used with) expect. The
 * address syntax (`M10.3` for a bit, `MB20` for a byte) is the one nodes7
 * 0.3.18 parses in stringToS7Addr; these tests prove it on the wire.
 */

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function cpu(
  options: { db?: number; slot?: number; merkerSize?: number } = {},
) {
  const plc = new FakeS7Plc({
    db: options.db ?? 10,
    slot: options.slot ?? 1,
    ...(options.merkerSize !== undefined
      ? { merkerSize: options.merkerSize }
      : {}),
  });
  await plc.start(0);
  cleanups.push(() => plc.stop());
  return plc;
}

function link(port: number, timeoutMs = 1000, slot = 1) {
  const l = new NodeS7Link({
    host: "127.0.0.1",
    port,
    rack: 0,
    slot,
    timeoutMs,
  });
  cleanups.push(() => l.close());
  return l;
}

describe("nodes7 address syntax", () => {
  it("builds M<byte>.<bit> and MB<byte>", () => {
    expect(merkerBitAddress(10, 3)).toBe("M10.3");
    expect(merkerByteAddress(20)).toBe("MB20");
  });
});

describe("fake S7 CPU against the real nodes7 client (Merker)", () => {
  it("reads MB20 and MB21 as bytes in one request", async () => {
    const plc = await cpu();
    plc.setMerkerByte(20, 0b0010_0101);
    plc.setMerkerByte(21, 0b0000_1000);
    const s7 = link(plc.port);
    await s7.connect();
    expect(await s7.readMerkerBytes([20, 21])).toEqual([0b100101, 0b1000]);
    // nodes7 merges the neighbouring bytes into one 2-byte item of the M area.
    expect(plc.accesses).toEqual([
      { kind: "read", area: "merker", db: 0, offset: 20, bytes: 2 },
    ]);
  });

  it("reads bytes far apart as separate items", async () => {
    const plc = await cpu();
    plc.setMerkerByte(10, 7);
    plc.setMerkerByte(40, 9);
    const s7 = link(plc.port);
    await s7.connect();
    expect(await s7.readMerkerBytes([10, 40])).toEqual([7, 9]);
    expect(
      plc.accesses.map((a) => `${a.area} +${a.offset} ${a.bytes}`),
    ).toEqual(["merker +10 1", "merker +40 1"]);
  });

  it("writes single bits and leaves the other bits of the byte alone", async () => {
    const plc = await cpu();
    plc.setMerkerByte(10, 0b1000_0001);
    const s7 = link(plc.port);
    await s7.connect();
    await s7.writeMerkerBits([{ byte: 10, bit: 3, value: true }]);
    expect(plc.merkerByte(10)).toBe(0b1000_1001);
    await s7.writeMerkerBits([{ byte: 10, bit: 3, value: false }]);
    expect(plc.merkerByte(10)).toBe(0b1000_0001);
    expect(plc.accesses).toEqual([
      { kind: "write", area: "merker", db: 0, offset: 10, bytes: 1 },
      { kind: "write", area: "merker", db: 0, offset: 10, bytes: 1 },
    ]);
  });

  it("writes bits of two bytes in one request", async () => {
    const plc = await cpu();
    plc.setMerkerByte(10, 0b11);
    plc.setMerkerByte(11, 0b110000);
    const s7 = link(plc.port);
    await s7.connect();
    await s7.writeMerkerBits([
      { byte: 10, bit: 0, value: false },
      { byte: 11, bit: 5, value: false },
      { byte: 11, bit: 2, value: true },
    ]);
    expect(plc.merkerByte(10)).toBe(0b10);
    expect(plc.merkerByte(11)).toBe(0b010100);
  });

  it("writes all twelve command bits to 0 in one request", async () => {
    const plc = await cpu();
    plc.setMerkerByte(10, 0xff);
    plc.setMerkerByte(11, 0xff);
    const s7 = link(plc.port);
    await s7.connect();
    const writes = [10, 11].flatMap((byte) =>
      [0, 1, 2, 3, 4, 5].map((bit) => ({ byte, bit, value: false })),
    );
    await s7.writeMerkerBits(writes);
    expect(plc.merkerByte(10)).toBe(0b1100_0000);
    expect(plc.merkerByte(11)).toBe(0b1100_0000);
  });

  it("proves nodes7 writes a bit only for the boolean true (a number 1 writes 0)", async () => {
    const plc = await cpu();
    const conn = new NodeS7({ silent: true });
    cleanups.push(() => conn.connectionCleanup());
    await new Promise<void>((resolve, reject) =>
      conn.initiateConnection(
        { host: "127.0.0.1", port: plc.port, rack: 0, slot: 1, timeout: 1000 },
        (error) => (error ? reject(new Error(String(error))) : resolve()),
      ),
    );
    const write = (value: unknown) =>
      new Promise<boolean>((resolve) => {
        conn.writeItems("M10.2", value, resolve);
      });
    expect(await write(1)).toBe(false);
    expect(plc.merkerBit(10, 2)).toBe(false);
    expect(await write(true)).toBe(false);
    expect(plc.merkerBit(10, 2)).toBe(true);
  });

  it("serves raw nodes7 reads of M bits and Merker bytes, plus DB items", async () => {
    const plc = await cpu();
    plc.setMerkerByte(20, 0b0100);
    const conn = new NodeS7({ silent: true });
    cleanups.push(() => conn.connectionCleanup());
    await new Promise<void>((resolve, reject) =>
      conn.initiateConnection(
        { host: "127.0.0.1", port: plc.port, rack: 0, slot: 1, timeout: 1000 },
        (error) => (error ? reject(new Error(String(error))) : resolve()),
      ),
    );
    const bad = await new Promise<boolean>((resolve) =>
      conn.writeItems(
        ["DB10,X4.3", "DB10,BYTE5", "M12.7"],
        [true, 0x7f, true],
        resolve,
      ),
    );
    expect(bad).toBe(false);
    expect(plc.block[4]).toBe(0b1000);
    expect(plc.block[5]).toBe(0x7f);
    expect(plc.merkerBit(12, 7)).toBe(true);
    conn.addItems(["MB20", "M20.2", "M20.1", "DB10,BYTE5"]);
    const values = await new Promise<Record<string, unknown>>((resolve) =>
      conn.readAllItems((_bad, read) => resolve(read)),
    );
    expect(values).toEqual({
      MB20: 0b0100,
      "M20.2": true,
      "M20.1": false,
      "DB10,BYTE5": 0x7f,
    });
  });

  it("answers a Merker byte past the area end with 'out of range'", async () => {
    const plc = await cpu({ merkerSize: 32 });
    const s7 = link(plc.port);
    await s7.connect();
    await expect(s7.readMerkerBytes([100])).rejects.toMatchObject({
      code: "read_failed",
      message: expect.stringContaining("address out of range (0x05)"),
    });
    await s7.connect();
    await expect(
      s7.writeMerkerBits([{ byte: 100, bit: 0, value: true }]),
    ).rejects.toMatchObject({ code: "write_failed" });
  });

  it("refuses every item while PUT/GET is not permitted", async () => {
    const plc = await cpu();
    plc.putGet = false;
    const s7 = link(plc.port);
    await s7.connect();
    await expect(s7.readMerkerBytes([20, 21])).rejects.toThrow(/bad quality/);
    await s7.connect();
    await expect(
      s7.writeMerkerBits([{ byte: 10, bit: 0, value: true }]),
    ).rejects.toThrow(/refused/);
    expect(plc.accesses).toEqual([]);
  });
});

describe("fake S7 CPU: connection behaviour", () => {
  it("refuses a COTP connection for another rack and slot", async () => {
    const plc = await cpu({ slot: 1 });
    const s7 = link(plc.port, 1000, 2);
    await expect(s7.connect()).rejects.toMatchObject({
      code: "connect_failed",
    });
  });

  it("times out when the CPU stops answering jobs", async () => {
    const plc = await cpu();
    const s7 = link(plc.port, 300);
    await s7.connect();
    plc.mute = true;
    await expect(s7.readMerkerBytes([20])).rejects.toMatchObject({
      code: "timeout",
    });
  });

  it("fails a read on a dropped connection and works again after reconnect", async () => {
    const plc = await cpu();
    const s7 = link(plc.port);
    await s7.connect();
    plc.dropClients();
    const started = Date.now();
    await expect(s7.readMerkerBytes([20])).rejects.toMatchObject({
      code: "not_connected",
    });
    // Seen as closed at once, not after the 1 s timeout.
    expect(Date.now() - started).toBeLessThan(500);
    await s7.connect();
    expect(await s7.readMerkerBytes([20])).toEqual([0]);
    expect(plc.connections).toBe(2);
  });

  it("closes a socket that does not speak TPKT or S7", async () => {
    const plc = await cpu();
    const closed = await new Promise<boolean>((resolve) => {
      const socket = net.connect({ host: "127.0.0.1", port: plc.port }, () =>
        socket.write(Buffer.from([0x05, 0x00, 0x00, 0x08, 0, 0, 0, 0])),
      );
      socket.on("close", () => resolve(true));
      socket.on("error", () => undefined);
    });
    expect(closed).toBe(true);
  });
});
