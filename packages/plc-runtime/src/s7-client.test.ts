import net from "node:net";
import { S7Error } from "@loker/drivers";
import { describe, expect, it } from "vitest";
import { NodeS7Link, type NodeS7Connection } from "./s7-client.js";

function closedPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

const endpoint = (port: number, timeoutMs = 3000) => ({
  host: "127.0.0.1",
  port,
  rack: 0,
  slot: 1,
  timeoutMs,
});

describe("NodeS7Link with the real nodes7 (smoke)", () => {
  it("loads nodes7 and rejects a closed port without crashing or hanging", async () => {
    const link = new NodeS7Link(endpoint(await closedPort()));
    const started = Date.now();
    const error = await link.connect().then(
      () => null,
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(S7Error);
    expect((error as S7Error).code).toBe("connect_failed");
    expect((error as S7Error).message).toMatch(/ECONNREFUSED/);
    expect(Date.now() - started).toBeLessThan(3000);
    await expect(link.readMerkerBytes([20, 21])).rejects.toMatchObject({
      code: "not_connected",
    });
    await link.close();
  });

  it("times out against a port that accepts TCP but never speaks S7", async () => {
    const sockets = new Set<net.Socket>();
    const mute = net.createServer((socket) => {
      sockets.add(socket);
      socket.on("error", () => undefined);
    });
    await new Promise<void>((r) => mute.listen(0, "127.0.0.1", r));
    const address = mute.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      const link = new NodeS7Link(endpoint(port, 300));
      await expect(link.connect()).rejects.toMatchObject({ code: "timeout" });
      await link.close();
    } finally {
      for (const s of sockets) s.destroy();
      await new Promise<void>((r) => mute.close(() => r()));
    }
  });
});

/** A scripted nodes7 instance. */
function fakeConnection(
  script: Partial<{
    connect: (cb: (error?: unknown) => void) => void;
    read: (cb: (bad: boolean, values: Record<string, unknown>) => void) => void;
    write: (cb: (bad: boolean) => void) => number;
  }>,
) {
  const calls: string[] = [];
  const conn: NodeS7Connection = {
    isoConnectionState: 0,
    initiateConnection: (params, cb) => {
      calls.push(
        `connect ${params.host}:${params.port} r${params.rack}s${params.slot}`,
      );
      (
        script.connect ??
        ((done) => {
          conn.isoConnectionState = 4;
          done();
        })
      )(cb);
    },
    addItems: (items) => {
      calls.push(`add ${String(items)}`);
    },
    removeItems: () => {
      calls.push("remove");
    },
    readAllItems: (cb) => {
      calls.push("read");
      (script.read ?? ((done) => done(false, {})))(cb);
    },
    writeItems: (items, value, cb) => {
      calls.push(`write ${String(items)}=${String(value)}`);
      return (script.write ?? ((done) => (done(false), 0)))(cb);
    },
    connectionCleanup: () => {
      calls.push("cleanup");
    },
  };
  return { conn, calls };
}

describe("NodeS7Link over a scripted connection", () => {
  it("reads Merker bytes by MB address and adds the items once", async () => {
    const { conn, calls } = fakeConnection({
      read: (cb) => cb(false, { MB20: 0x81, MB21: 0x108 }),
    });
    const link = new NodeS7Link(endpoint(102), () => conn);
    await link.connect();
    expect(await link.readMerkerBytes([20, 21])).toEqual([0x81, 0x08]);
    await link.readMerkerBytes([20, 21]);
    expect(calls.filter((c) => c.startsWith("add"))).toEqual(["add MB20,MB21"]);
    expect(calls[0]).toBe("connect 127.0.0.1:102 r0s1");
  });

  it("rejects a bad quality read and disposes the connection", async () => {
    const { conn, calls } = fakeConnection({
      read: (cb) => cb(true, { MB20: 5, MB21: "BAD 255" }),
    });
    const link = new NodeS7Link(endpoint(102), () => conn);
    await link.connect();
    await expect(link.readMerkerBytes([20, 21])).rejects.toThrow(
      /MB21: no data returned/,
    );
    expect(calls.at(-1)).toBe("cleanup");
    await expect(
      link.writeMerkerBits([{ byte: 10, bit: 0, value: true }]),
    ).rejects.toMatchObject({ code: "not_connected" });
  });

  it("rejects a read that gives no number", async () => {
    const { conn } = fakeConnection({ read: (cb) => cb(false, {}) });
    const link = new NodeS7Link(endpoint(102), () => conn);
    await link.connect();
    await expect(link.readMerkerBytes([20])).rejects.toThrow(/gave no byte/);
  });

  it("writes bits as booleans and reports a refused write", async () => {
    let bad = false;
    const { conn, calls } = fakeConnection({
      write: (cb) => {
        cb(bad);
        return 0;
      },
    });
    const link = new NodeS7Link(endpoint(102), () => conn);
    await link.connect();
    await link.writeMerkerBits([
      { byte: 10, bit: 3, value: true },
      { byte: 11, bit: 0, value: false },
    ]);
    expect(calls).toContain("write M10.3,M11.0=true,false");
    bad = true;
    await expect(
      link.writeMerkerBits([{ byte: 10, bit: 3, value: false }]),
    ).rejects.toMatchObject({ code: "write_failed" });
  });

  it("rejects a write nodes7 did not queue", async () => {
    const { conn } = fakeConnection({ write: () => 1 });
    const link = new NodeS7Link(endpoint(102), () => conn);
    await link.connect();
    await expect(
      link.writeMerkerBits([{ byte: 10, bit: 0, value: true }]),
    ).rejects.toMatchObject({ code: "busy" });
  });

  it("times out a read that never calls back", async () => {
    const { conn, calls } = fakeConnection({ read: () => undefined });
    const link = new NodeS7Link(endpoint(102, 50), () => conn);
    await link.connect();
    await expect(link.readMerkerBytes([20])).rejects.toMatchObject({
      code: "timeout",
    });
    expect(calls.at(-1)).toBe("cleanup");
  });

  it("describes connect errors given as codes or strings", async () => {
    for (const [error, text] of [
      [{ code: "EHOSTUNREACH" }, /EHOSTUNREACH/],
      ["Error - TCP connected, ISO didn't", /ISO didn't/],
      [new Error(""), /Error/],
    ] as const) {
      const { conn } = fakeConnection({ connect: (cb) => cb(error) });
      const link = new NodeS7Link(endpoint(102), () => conn);
      await expect(link.connect()).rejects.toThrow(text);
    }
  });

  it("closes a connection whose cleanup throws", async () => {
    const { conn } = fakeConnection({});
    conn.connectionCleanup = () => {
      throw new Error("no socket");
    };
    const link = new NodeS7Link(endpoint(102), () => conn);
    await link.connect();
    await expect(link.close()).resolves.toBeUndefined();
  });
});
