import net from "node:net";
import NodeS7 from "nodes7";
import { afterEach, describe, expect, it } from "vitest";
import { NodeS7Link } from "./s7-client.js";
import { FakeS7Plc } from "./test-support/fake-s7-plc.js";

/**
 * The fake CPU is checked against the real nodes7 client: when nodes7
 * connects, reads and writes through it, the fake frames TPKT, COTP and
 * S7comm the way nodes7 (and the CPUs nodes7 is used with) expect.
 */

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function cpu(options: { db?: number; slot?: number } = {}) {
  const plc = new FakeS7Plc({ db: options.db ?? 10, slot: options.slot ?? 1 });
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

describe("fake S7 CPU against the real nodes7 client", () => {
  it("connects, reads two words in one request and writes one", async () => {
    const plc = await cpu();
    plc.setWord(0, 0x808a);
    plc.setWord(2, 0x000c);
    const s7 = link(plc.port);
    await s7.connect();
    expect(await s7.readWords(10, [0, 2])).toEqual([0x808a, 0x000c]);
    await s7.writeWord(10, 0, 0x8001);
    expect(plc.word(0)).toBe(0x8001);
    expect(plc.word(2)).toBe(0x000c);
    // nodes7 merges DBW0 and DBW2 into one 4-byte item; the write is DBW0.
    expect(plc.accesses).toEqual([
      { kind: "read", db: 10, offset: 0, bytes: 4 },
      { kind: "write", db: 10, offset: 0, bytes: 2 },
    ]);
  });

  it("reads words far apart as two items of one request", async () => {
    const plc = new FakeS7Plc({ db: 10, size: 64 });
    await plc.start(0);
    cleanups.push(() => plc.stop());
    plc.setWord(40, 0x1234);
    const s7 = link(plc.port);
    await s7.connect();
    expect(await s7.readWords(10, [0, 40])).toEqual([0, 0x1234]);
    expect(plc.accesses).toEqual([
      { kind: "read", db: 10, offset: 0, bytes: 2 },
      { kind: "read", db: 10, offset: 40, bytes: 2 },
    ]);
  });

  it("serves raw nodes7 bit, byte and multi-item writes", async () => {
    const plc = await cpu();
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
        ["DB10,X4.3", "DB10,BYTE5", "DB10,WORD6"],
        [true, 0x7f, 0xbeef],
        resolve,
      ),
    );
    expect(bad).toBe(false);
    expect(plc.block[4]).toBe(0b1000);
    expect(plc.block[5]).toBe(0x7f);
    expect(plc.word(6)).toBe(0xbeef);
    conn.addItems(["DB10,BYTE5", "DB10,X4.3"]);
    const values = await new Promise<Record<string, unknown>>((resolve) =>
      conn.readAllItems((_bad, read) => resolve(read)),
    );
    expect(values).toEqual({ "DB10,BYTE5": 0x7f, "DB10,X4.3": true });
  });

  it("answers another data block with 'object does not exist'", async () => {
    const plc = await cpu();
    const s7 = link(plc.port);
    await s7.connect();
    await expect(s7.readWords(11, [0])).rejects.toMatchObject({
      code: "read_failed",
    });
    await s7.connect();
    await expect(s7.writeWord(11, 0, 1)).rejects.toMatchObject({
      code: "write_failed",
    });
  });

  it("answers an address past the block end with 'out of range'", async () => {
    const plc = await cpu();
    const s7 = link(plc.port);
    await s7.connect();
    await expect(s7.readWords(10, [100])).rejects.toMatchObject({
      code: "read_failed",
    });
  });

  it("refuses every item while PUT/GET is not permitted", async () => {
    const plc = await cpu();
    plc.putGet = false;
    const s7 = link(plc.port);
    await s7.connect();
    await expect(s7.readWords(10, [0, 2])).rejects.toThrow(/bad quality/);
    await s7.connect();
    await expect(s7.writeWord(10, 0, 1)).rejects.toThrow(/refused/);
    expect(plc.accesses).toEqual([]);
  });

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
    await expect(s7.readWords(10, [0])).rejects.toMatchObject({
      code: "timeout",
    });
  });

  it("fails a read on a dropped connection and works again after reconnect", async () => {
    const plc = await cpu();
    const s7 = link(plc.port);
    await s7.connect();
    plc.dropClients();
    const started = Date.now();
    await expect(s7.readWords(10, [0])).rejects.toMatchObject({
      code: "not_connected",
    });
    // Seen as closed at once, not after the 1 s timeout.
    expect(Date.now() - started).toBeLessThan(500);
    await s7.connect();
    expect(await s7.readWords(10, [0])).toEqual([0]);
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
