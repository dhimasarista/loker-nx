import net from "node:net";
import {
  approvePlcClient,
  getGatewayStatus,
  listLockers,
  listPlcClients,
  recordAttempt,
  revokePlcClient,
} from "@loker/core";
import { ModbusServerDriver } from "@loker/drivers";
import ModbusSerial from "modbus-serial";
import { afterEach, describe, expect, it } from "vitest";
import type { ModbusServerConfig } from "./config.js";
import { readLockerMap } from "./drivers.js";
import { createGateway } from "./gateway.js";
import { createPlcAccess, type PlcAccess } from "./plc-access.js";
import { startModbusServer, type ModbusServerHost } from "./modbus-server.js";
import { captureLog, command, fixture, requestA01 } from "./test-support.js";

type Client = InstanceType<typeof ModbusSerial.default>;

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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function eventually(check: () => Promise<boolean> | boolean) {
  const deadline = Date.now() + 3000;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error("condition not met in 3 s");
    await sleep(20);
  }
}

const cleanups: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

/** The PLC side: a real modbus-serial TCP client (the UWP's role). */
async function plcClient(port: number, unitId = 1): Promise<Client> {
  const client = new ModbusSerial.default();
  await client.connectTCP("127.0.0.1", { port });
  client.setID(unitId);
  client.setTimeout(400);
  // close() never calls back on a socket the server already dropped.
  cleanups.push(
    () =>
      new Promise<void>((r) => {
        setTimeout(r, 100);
        client.close(() => r());
      }),
  );
  return client;
}

async function serve(
  driver: ModbusServerDriver,
  overrides: Partial<ModbusServerConfig> = {},
  retryMs?: number,
  access?: PlcAccess,
): Promise<{
  host: ModbusServerHost;
  port: number;
  log: ReturnType<typeof captureLog>;
}> {
  const port = overrides.port ?? (await freePort());
  const log = captureLog();
  const config: ModbusServerConfig = {
    host: "127.0.0.1",
    port,
    doorOffset: 1000,
    onlineMs: 300,
    allow: [],
    ...overrides,
  };
  const host = await startModbusServer({
    config,
    unitId: 1,
    driver,
    log,
    ...(retryMs === undefined ? {} : { retryMs }),
    ...(access ? { access } : {}),
  });
  cleanups.push(() => host.close());
  return { host, port, log };
}

/** Real gateway loop + server driver on the real clock and an in-memory db. */
function gatewayFixture() {
  const now = () => new Date();
  const f = fixture(now());
  const driver = new ModbusServerDriver({
    lockers: readLockerMap(f.db, now()),
    onlineMs: 300,
  });
  const gateway = createGateway({
    db: f.db,
    getDriver: async () => driver,
    now,
    log: captureLog(),
  });
  cleanups.push(() => driver.close());
  return { ...f, driver, gateway, now };
}

function doorOf(db: ReturnType<typeof fixture>["db"], id: string) {
  return listLockers(db, new Date()).find((l) => l.id === id)?.door;
}

describe("Modbus server mode over real TCP", () => {
  it("runs the unlock handshake: coil to 1, PLC writes 0, command done", async () => {
    const t = gatewayFixture();
    const { port } = await serve(t.driver);
    const plc = await plcClient(port);
    expect((await plc.readCoils(0, 3)).data.slice(0, 3)).toEqual([
      false,
      false,
      false,
    ]);

    const id = requestA01(t, t.now());
    await t.gateway.tick();
    expect(command(t.db, id).status).toBe("sent");
    expect((await plc.readCoils(0, 1)).data[0]).toBe(true);

    await plc.writeCoil(0, false);
    await t.gateway.drain();
    expect(command(t.db, id).status).toBe("done");
    expect((await plc.readCoils(0, 1)).data[0]).toBe(false);
    expect(t.driver.lastClient()).toBe("127.0.0.1");
  });

  it("acks with FC15 too", async () => {
    const t = gatewayFixture();
    const { port } = await serve(t.driver);
    const plc = await plcClient(port);
    await plc.readCoils(0, 1);
    const id = requestA01(t, t.now());
    await t.gateway.tick();
    await plc.writeCoils(0, [false]);
    await t.gateway.drain();
    expect(command(t.db, id).status).toBe("done");
  });

  it("takes door state from coil 1000 + door input (FC05 and FC15)", async () => {
    const t = gatewayFixture();
    const { port } = await serve(t.driver);
    const plc = await plcClient(port);
    await plc.writeCoil(1000, true);
    await t.gateway.tick();
    expect(doorOf(t.db, "A01")).toBe("open");
    expect(doorOf(t.db, "A02")).toBe("unknown");

    await plc.writeCoils(1000, [false, true, false]);
    await t.gateway.tick();
    expect(doorOf(t.db, "A01")).toBe("closed");
    expect(doorOf(t.db, "A02")).toBe("open");
    expect((await plc.readDiscreteInputs(1000, 2)).data.slice(0, 2)).toEqual([
      false,
      true,
    ]);
    expect((await plc.readInputRegisters(1000, 2)).data).toEqual([0, 1]);
    expect((await plc.readCoils(1001, 1)).data[0]).toBe(true);
  });

  it("clears the coil itself when the PLC never acknowledges", async () => {
    const t = gatewayFixture();
    const { port } = await serve(t.driver);
    const plc = await plcClient(port);
    await plc.readCoils(0, 1);
    const result = t.driver.unlock("A02", new Date(Date.now() + 250));
    expect((await plc.readCoils(1, 1)).data[0]).toBe(true);
    expect(await result).toMatchObject({ ok: false, code: "io_error" });
    expect((await plc.readCoils(1, 1)).data[0]).toBe(false);
  });

  it("goes offline after the online window and back on the next request", async () => {
    const t = gatewayFixture();
    const { port } = await serve(t.driver);
    const plc = await plcClient(port);
    // The heartbeat at the start of a tick carries the previous tick's state.
    const twoTicks = async () => {
      await t.gateway.tick();
      await t.gateway.tick();
    };
    await plc.readCoils(0, 1);
    await twoTicks();
    expect(getGatewayStatus(t.db, t.now()).plcOnline).toBe(true);
    await sleep(350);
    await twoTicks();
    expect(getGatewayStatus(t.db, t.now()).plcOnline).toBe(false);
    await plc.readCoils(0, 1);
    await twoTicks();
    expect(getGatewayStatus(t.db, t.now()).plcOnline).toBe(true);
  });

  it("answers 0 for unknown addresses and accepts writes there", async () => {
    const t = gatewayFixture();
    const { port } = await serve(t.driver);
    const plc = await plcClient(port);
    await plc.writeCoil(4000, true);
    expect((await plc.readCoils(4000, 1)).data[0]).toBe(false);
    expect((await plc.readHoldingRegisters(10, 2)).data).toEqual([0, 0]);
    await plc.writeRegister(10, 7);
  });

  it("ignores requests for another unit id", async () => {
    const t = gatewayFixture();
    const { port } = await serve(t.driver);
    const plc = await plcClient(port, 9);
    await expect(plc.readCoils(0, 1)).rejects.toThrow();
    expect((await t.driver.readState()).ok).toBe(false);
  });

  it("starts with every unlock coil cleared after a restart", async () => {
    const port = await freePort();
    const first = new ModbusServerDriver({
      lockers: [{ id: "A01", address: { coil: 0, doorInput: 0 } }],
    });
    const one = await serve(first, { port });
    const plc = await plcClient(port);
    await plc.readCoils(0, 1);
    const pending = first.unlock("A01");
    expect((await plc.readCoils(0, 1)).data[0]).toBe(true);
    first.close();
    await one.host.close();
    expect(await pending).toMatchObject({ ok: false, code: "offline" });

    const second = new ModbusServerDriver({
      lockers: [{ id: "A01", address: { coil: 0, doorInput: 0 } }],
    });
    await serve(second, { port });
    const again = await plcClient(port);
    expect((await again.readCoils(0, 1)).data[0]).toBe(false);
  });

  it("drops clients that are not in the allow list", async () => {
    const t = gatewayFixture();
    const { port, log } = await serve(t.driver, { allow: ["10.250.250.250"] });
    const plc = await plcClient(port).catch(() => null);
    if (plc) await expect(plc.readCoils(0, 1)).rejects.toThrow();
    expect((await t.driver.readState()).ok).toBe(false);
    expect(t.driver.lastClient()).toBeNull();
    expect(log.lines.some((l) => l.message.includes("refused"))).toBe(true);
  });

  it("lets an allowed client in", async () => {
    const t = gatewayFixture();
    const { port } = await serve(t.driver, { allow: ["127.0.0.1"] });
    const plc = await plcClient(port);
    expect((await plc.readCoils(0, 1)).data[0]).toBe(false);
  });

  it("reports a busy port, keeps retrying and listens once it is free", async () => {
    const port = await freePort();
    const blocker = net.createServer();
    await new Promise<void>((r) => blocker.listen(port, "127.0.0.1", r));
    const driver = new ModbusServerDriver({
      lockers: [{ id: "A01", address: { coil: 0, doorInput: 0 } }],
    });
    const { host, log } = await serve(driver, { port }, 50);
    const state = await driver.readState();
    expect(state.ok).toBe(false);
    if (!state.ok) expect(state.message).toMatch(/EADDRINUSE/);
    expect(host.listening()).toBe(false);
    expect(log.lines.some((l) => l.level === "error")).toBe(true);

    await new Promise<void>((r) => blocker.close(() => r()));
    await eventually(() => host.listening());
    const plc = await plcClient(port);
    expect((await plc.readCoils(0, 1)).data[0]).toBe(false);
    expect((await driver.readState()).ok).toBe(true);
  });

  describe("client approval", () => {
    function approvalFixture() {
      const t = gatewayFixture();
      const access = createPlcAccess({
        db: t.db,
        now: t.now,
        log: captureLog(),
        refreshMs: 0,
        noteMs: 10_000,
      });
      return { ...t, access };
    }

    it("gives an unapproved client no answer and leaves the registers alone", async () => {
      const t = approvalFixture();
      const { port } = await serve(t.driver, {}, undefined, t.access);
      const plc = await plcClient(port);
      await expect(plc.readCoils(0, 1)).rejects.toThrow();
      await expect(plc.writeCoil(1000, true)).rejects.toThrow();
      await t.gateway.tick();
      expect(doorOf(t.db, "A01")).toBe("unknown");
      expect(t.driver.lastClient()).toBeNull();
      expect((await t.driver.readState()).ok).toBe(false);
      expect(listPlcClients(t.db)).toMatchObject([
        { ip: "127.0.0.1", status: "pending", unitId: 1, attempts: 1 },
      ]);
    });

    it("writes one row per ip however many requests it sends", async () => {
      const t = approvalFixture();
      const { port } = await serve(t.driver, {}, undefined, t.access);
      const plc = await plcClient(port);
      for (let i = 0; i < 3; i++) {
        await expect(plc.readCoils(0, 1)).rejects.toThrow();
      }
      expect(listPlcClients(t.db)).toMatchObject([{ attempts: 1 }]);
    });

    it("serves the client right after an admin approves it", async () => {
      const t = approvalFixture();
      const { port } = await serve(t.driver, {}, undefined, t.access);
      const plc = await plcClient(port);
      await expect(plc.readCoils(0, 1)).rejects.toThrow();
      approvePlcClient(t.db, "127.0.0.1", "admin", t.now());
      expect((await plc.readCoils(0, 1)).data[0]).toBe(false);
      expect(t.driver.lastClient()).toBe("127.0.0.1");
      await plc.writeCoil(1000, true);
      await t.gateway.tick();
      expect(doorOf(t.db, "A01")).toBe("open");
    });

    it("drops an approved client once it is revoked", async () => {
      const t = approvalFixture();
      const { port } = await serve(t.driver, {}, undefined, t.access);
      recordAttempt(t.db, "127.0.0.1", 1, t.now());
      approvePlcClient(t.db, "127.0.0.1", "admin", t.now());
      const plc = await plcClient(port);
      await plc.writeCoil(1000, true);
      revokePlcClient(t.db, "127.0.0.1", "admin", t.now());
      await expect(plc.writeCoil(1001, true)).rejects.toThrow();
      await t.gateway.tick();
      expect(doorOf(t.db, "A02")).toBe("unknown");
    });

    it("ignores an approved client that uses another unit id", async () => {
      const t = approvalFixture();
      const { port } = await serve(t.driver, {}, undefined, t.access);
      recordAttempt(t.db, "127.0.0.1", 1, t.now());
      approvePlcClient(t.db, "127.0.0.1", "admin", t.now());
      const plc = await plcClient(port, 9);
      await expect(plc.readCoils(0, 1)).rejects.toThrow();
      expect((await t.driver.readState()).ok).toBe(false);
    });

    it("lets MODBUS_SERVER_ALLOW override the approval list", async () => {
      const t = approvalFixture();
      const { port } = await serve(
        t.driver,
        { allow: ["127.0.0.1"] },
        undefined,
        t.access,
      );
      const plc = await plcClient(port);
      expect((await plc.readCoils(0, 1)).data[0]).toBe(false);
      expect(listPlcClients(t.db)).toEqual([]);
    });
  });
});
