import net from "node:net";
import { ModbusDriver } from "@loker/drivers";
import { ServerTCP } from "modbus-serial";
import { afterEach, describe, expect, it } from "vitest";
import type { ModbusConfig } from "./config.js";
import { ModbusSerialClient } from "./modbus-client.js";
import { captureLog } from "./test-support.js";

/** A fake PLC: coils and discrete inputs in memory. */
class PlcMemory {
  readonly coils = new Map<number, boolean>();
  readonly inputs = new Map<number, boolean>();
  readonly vector = {
    getCoil: (addr: number) => this.coils.get(addr) ?? false,
    setCoil: (addr: number, value: boolean) => {
      this.coils.set(addr, value);
    },
    getDiscreteInput: (addr: number) => this.inputs.get(addr) ?? false,
  };
}

function freePort(): Promise<number> {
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

function startServer(plc: PlcMemory, port: number): Promise<ServerTCP> {
  return new Promise((resolve, reject) => {
    const server = new ServerTCP(plc.vector, {
      host: "127.0.0.1",
      port,
      unitID: 1,
    });
    server.on("initialized", () => resolve(server));
    server.on("serverError", reject);
  });
}

function stopServer(server: ServerTCP): Promise<void> {
  for (const sock of server.socks.keys()) sock.destroy();
  return new Promise((resolve) => server.close(() => resolve()));
}

async function eventually<T>(
  attempt: () => Promise<T>,
  ok: (value: T) => boolean,
  timeoutMs = 5000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await attempt();
    if (ok(value) || Date.now() > deadline) return value;
    await new Promise((r) => setTimeout(r, 25));
  }
}

const lockers = [
  { id: "A01", address: { coil: 0, doorInput: 0 } },
  { id: "A02", address: { coil: 1, doorInput: 1 } },
];

let server: ServerTCP | null = null;
let client: ModbusSerialClient | null = null;

afterEach(async () => {
  client?.close();
  if (server) await stopServer(server);
  server = null;
  client = null;
});

describe("ModbusSerialClient + ModbusDriver against modbus-serial ServerTCP", () => {
  it("writes coils, reads inputs and recovers after the PLC restarts", async () => {
    const plc = new PlcMemory();
    const port = await freePort();
    server = await startServer(plc, port);
    const config: ModbusConfig = {
      transport: "tcp",
      host: "127.0.0.1",
      port,
      serialPath: null,
      baud: 9600,
      unitId: 1,
      timeoutMs: 500,
    };
    client = new ModbusSerialClient({
      config,
      log: captureLog(),
      backoff: { initialMs: 50, maxMs: 200 },
    });
    const driver = new ModbusDriver({ client, lockers });

    expect(await driver.unlock("A02")).toEqual({ ok: true });
    expect(plc.coils.get(1)).toBe(true);

    plc.inputs.set(1, true);
    expect(await driver.readState()).toEqual({
      ok: true,
      states: [
        { lockerId: "A01", door: "closed" },
        { lockerId: "A02", door: "open" },
      ],
    });

    await stopServer(server);
    server = null;
    const down = await eventually(
      () => driver.readState(),
      (r) => !r.ok,
    );
    expect(down).toMatchObject({ ok: false, code: "offline" });

    server = await startServer(plc, port);
    plc.inputs.set(0, true);
    const back = await eventually(
      () => driver.readState(),
      (r) => r.ok,
    );
    expect(back).toEqual({
      ok: true,
      states: [
        { lockerId: "A01", door: "open" },
        { lockerId: "A02", door: "open" },
      ],
    });
    expect(await driver.unlock("A01")).toEqual({ ok: true });
    expect(plc.coils.get(0)).toBe(true);
  });
});
