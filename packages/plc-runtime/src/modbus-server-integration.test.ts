import net from "node:net";
import {
  approvePlcClient,
  getPlcStatus,
  listLockers,
  listPlcClients,
  recordAttempt,
  releaseLockerByAdmin,
  scanBarcode,
  revokePlcClient,
  setLockerDisabled,
} from "@loker/core";
import { ModbusServerDriver, packFb } from "@loker/drivers";
import ModbusSerial from "modbus-serial";
import { afterEach, describe, expect, it } from "vitest";
import type { ModbusServerConfig } from "./config.js";
import { createDriverManager, readLockerMap } from "./drivers.js";
import { createPlcLoop } from "./loop.js";
import { createPlcAccess, type PlcAccess } from "./plc-access.js";
import { startModbusServer, type ModbusServerHost } from "./modbus-server.js";
import { captureLog, command, fixture, requestA01 } from "./test-support.js";

type Client = InstanceType<typeof ModbusSerial.default>;

const CMD = 0;
const FB = 1;
const SLOTS = 6;
const HB = 0x8000;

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

/** A real modbus-serial TCP client in the PLC's role. */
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

const readCmd = async (plc: Client) =>
  (await plc.readHoldingRegisters(CMD, 1)).data[0]!;

/**
 * The PLC program of docs/plc/loker-plc.scl over a real Modbus client: one
 * cycle reads CMD with FC03, runs FB_Locker per slot (0 idle, 1 pulse,
 * 2 hold ACK until REQ = 0), and writes the whole FB word with FC06.
 * The solenoid pulse lasts `pulseCycles` cycles instead of 2 s; PLC_HB
 * flips every cycle unless frozen (a stuck program).
 */
class PlcProgram {
  readonly doorOpen: boolean[] = Array<boolean>(SLOTS).fill(false);
  readonly pulses: number[] = Array<number>(SLOTS).fill(0);
  private readonly state: number[] = Array<number>(SLOTS).fill(0);
  private readonly pulseLeft: number[] = Array<number>(SLOTS).fill(0);
  private hb = false;
  private prevSysHb: boolean | null = null;
  private sysHbChangedAt = 0;
  freezeHb = false;
  cmd = 0;
  fb = 0;

  constructor(
    readonly client: Client,
    private readonly pulseCycles = 1,
  ) {}

  /** SYS_HB unchanged for 10 s = LinkOk FALSE: no new pulses, LEDs off. */
  linkOk(now = Date.now()): boolean {
    return this.prevSysHb !== null && now - this.sysHbChangedAt < 10_000;
  }

  led(slot: number): boolean {
    return ((this.cmd >> (2 * slot + 1)) & 1) === 1 && this.linkOk();
  }

  async cycle(): Promise<void> {
    this.cmd = await readCmd(this.client);
    const sysHb = (this.cmd & HB) !== 0;
    if (this.prevSysHb !== sysHb) this.sysHbChangedAt = Date.now();
    this.prevSysHb = sysHb;
    for (let s = 0; s < SLOTS; s++) this.step(s);
    if (!this.freezeHb) this.hb = !this.hb;
    this.fb = packFb({
      acks: this.slotsWhere((s) => this.state[s] === 2),
      doorsOpen: this.slotsWhere((s) => this.doorOpen[s]!),
      plcHb: this.hb,
    });
    await this.client.writeRegister(FB, this.fb);
  }

  async cycles(n: number): Promise<void> {
    for (let i = 0; i < n; i++) await this.cycle();
  }

  private step(s: number): void {
    const req = ((this.cmd >> (2 * s)) & 1) === 1;
    if (this.state[s] === 0 && req && this.linkOk()) {
      this.state[s] = 1;
      this.pulseLeft[s] = this.pulseCycles;
      this.pulses[s]! += 1;
    } else if (this.state[s] === 1) {
      this.pulseLeft[s]! -= 1;
      if (this.pulseLeft[s]! <= 0) this.state[s] = 2;
    } else if (this.state[s] === 2 && !req) {
      this.state[s] = 0;
    }
  }

  private slotsWhere(test: (s: number) => boolean): number[] {
    return Array.from({ length: SLOTS }, (_, s) => s).filter(test);
  }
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
    onlineMs: 300,
    unitAny: false,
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

/** Real PLC loop + server driver on the real clock and an in-memory db. */
function loopFixture() {
  const now = () => new Date();
  const f = fixture(now());
  const driver = new ModbusServerDriver({
    lockers: readLockerMap(f.db),
    onlineMs: 300,
  });
  const loop = createPlcLoop({
    db: f.db,
    getDriver: async () => driver,
    now,
    log: captureLog(),
  });
  cleanups.push(() => driver.close());
  return { ...f, driver, loop, now };
}

type Db = ReturnType<typeof fixture>["db"];

function lastCommandOf(db: Db, lockerId: string): string {
  const row = db
    .prepare(
      "SELECT id FROM commands WHERE locker_id = ? ORDER BY rowid DESC LIMIT 1",
    )
    .get(lockerId) as { id: string } | undefined;
  if (!row) throw new Error(`no command for ${lockerId}`);
  return command(db, row.id).status;
}

function lockerOf(db: Db, id: string) {
  return listLockers(db).find((l) => l.id === id);
}

describe("Modbus server mode, register map v2, end to end", () => {
  /** Real driver manager + loop, as the runtime wires them. */
  function systemFixture() {
    const now = () => new Date();
    const f = fixture(now());
    const driver = new ModbusServerDriver({ onlineMs: 2000 });
    const log = captureLog();
    const manager = createDriverManager({
      db: f.db,
      config: { driver: "modbus-server", simAutoCloseMs: 0 },
      now,
      log,
      modbusServer: driver,
    });
    const loop = createPlcLoop({
      db: f.db,
      getDriver: manager.getDriver,
      refreshIndicators: manager.refreshIndicators,
      now,
      log,
    });
    cleanups.push(() => manager.close());
    return { ...f, driver, loop, now, manager };
  }

  /** One PLC cycle, then one loop tick, n times. */
  async function run(
    t: ReturnType<typeof systemFixture>,
    plc: PlcProgram,
    n: number,
  ) {
    for (let i = 0; i < n; i++) {
      await plc.cycle();
      await t.loop.tick();
    }
  }

  async function online() {
    const t = systemFixture();
    const { port } = await serve(t.driver, { onlineMs: 2000 });
    const plc = new PlcProgram(await plcClient(port));
    await run(t, plc, 3);
    expect(getPlcStatus(t.db, t.now()).online).toBe(true);
    return { t, plc };
  }

  it("stores and retrieves through OPEN_REQ, OPEN_ACK and DOOR_OPEN", async () => {
    const { t, plc } = await online();
    // A01 is in use from the fixture: IN_USE_1 lights the LED.
    expect(plc.cmd & 0x7fff).toBe(0b10);
    expect(plc.led(0)).toBe(true);
    expect(releaseLockerByAdmin(t.db, "A01", t.adminId, t.now()).ok).toBe(true);

    const stored = scanBarcode(t.db, t.barcode, "store", "A02", t.now());
    expect(stored.ok).toBe(true);
    await t.loop.tick();
    await plc.cycle();
    // OPEN_REQ_2 (bit 2) and IN_USE_2 (bit 3), A01 released.
    expect(plc.cmd & 0x7fff).toBe(0b1100);
    await run(t, plc, 3);
    await t.loop.drain();
    expect(plc.pulses[1]).toBe(1);
    await plc.cycle();
    expect(plc.cmd & 0b100).toBe(0);
    expect(lastCommandOf(t.db, "A02")).toBe("done");

    plc.doorOpen[1] = true;
    await run(t, plc, 2);
    expect(lockerOf(t.db, "A02")).toMatchObject({
      door: "open",
      phase: "depositing",
    });
    plc.doorOpen[1] = false;
    await run(t, plc, 2);
    expect(lockerOf(t.db, "A02")).toMatchObject({
      door: "closed",
      status: "assigned",
      phase: "stored",
    });
    // REQ held at 0 after the ack: no second pulse.
    expect(plc.pulses[1]).toBe(1);

    const back = scanBarcode(t.db, t.barcode, "retrieve", null, t.now());
    expect(back.ok).toBe(true);
    await run(t, plc, 4);
    await t.loop.drain();
    expect(plc.pulses[1]).toBe(2);
    expect(lastCommandOf(t.db, "A02")).toBe("done");
    plc.doorOpen[1] = true;
    await run(t, plc, 2);
    plc.doorOpen[1] = false;
    await run(t, plc, 2);
    expect(lockerOf(t.db, "A02")).toMatchObject({
      status: "available",
      phase: null,
    });
    await plc.cycle();
    expect(plc.cmd & 0x7fff).toBe(0);
    expect(plc.led(1)).toBe(false);
  });

  it("starts CMD with IN_USE from the assignments and no OPEN_REQ", async () => {
    const t = systemFixture();
    await t.manager.getDriver();
    t.manager.refreshIndicators();
    const { port } = await serve(t.driver, { onlineMs: 2000 });
    const plc = await plcClient(port);
    expect((await readCmd(plc)) & 0x7fff).toBe(0b10);
  });

  it("follows release, a new assignment and a disabled locker in IN_USE", async () => {
    const { t, plc } = await online();
    releaseLockerByAdmin(t.db, "A01", t.adminId, t.now());
    expect(setLockerDisabled(t.db, "A01", true, "admin", t.now()).ok).toBe(
      true,
    );
    await run(t, plc, 1);
    await plc.cycle();
    expect(plc.cmd & 0x7fff).toBe(0);
    expect(scanBarcode(t.db, t.barcode, "store", "A03", t.now()).ok).toBe(true);
    await run(t, plc, 1);
    await plc.cycle();
    expect(plc.cmd & (1 << 5)).not.toBe(0);
  });

  it("reports the PLC not responding when PLC_HB freezes, and recovers", async () => {
    const t = systemFixture();
    const driver = new ModbusServerDriver({
      lockers: readLockerMap(t.db),
      onlineMs: 2000,
      heartbeatMs: 300,
    });
    const loop = createPlcLoop({
      db: t.db,
      getDriver: async () => driver,
      now: t.now,
      log: captureLog(),
    });
    cleanups.push(() => driver.close());
    const { port } = await serve(driver, { onlineMs: 2000 });
    const plc = new PlcProgram(await plcClient(port));
    await plc.cycles(2);
    expect((await driver.readState()).ok).toBe(true);
    plc.freezeHb = true;
    await plc.cycle();
    await sleep(350);
    await plc.cycle();
    const down = await driver.readState();
    expect(down.ok).toBe(false);
    if (!down.ok) expect(down.message).toMatch(/not responding/);
    await loop.tick();
    await loop.tick();
    expect(getPlcStatus(t.db, t.now()).online).toBe(false);
    plc.freezeHb = false;
    await plc.cycle();
    expect((await driver.readState()).ok).toBe(true);
  });
});

describe("Modbus server mode over real TCP", () => {
  it("runs the handshake with the raw driver: REQ, ACK, REQ cleared, done", async () => {
    const t = loopFixture();
    const { port } = await serve(t.driver);
    const plc = await plcClient(port);
    expect((await readCmd(plc)) & 0x7fff).toBe(0);
    await plc.writeRegister(FB, 0);

    const id = requestA01(t, t.now());
    await t.loop.tick();
    expect(command(t.db, id).status).toBe("sent");
    expect((await readCmd(plc)) & 1).toBe(1);

    await plc.writeRegister(FB, packFb({ acks: [0] }));
    await t.loop.drain();
    expect(command(t.db, id).status).toBe("done");
    expect((await readCmd(plc)) & 1).toBe(0);
    expect(t.driver.lastClient()).toBe("127.0.0.1");
  });

  it("takes FB from FC16 too and reads both registers in one FC03", async () => {
    const t = loopFixture();
    const { port } = await serve(t.driver);
    const plc = await plcClient(port);
    await plc.writeRegisters(FB, [packFb({ doorsOpen: [1] })]);
    await t.loop.tick();
    expect(lockerOf(t.db, "A01")?.door).toBe("closed");
    expect(lockerOf(t.db, "A02")?.door).toBe("open");
    const both = (await plc.readHoldingRegisters(CMD, 2)).data;
    expect(both[1]).toBe(packFb({ doorsOpen: [1] }));
  });

  it("ignores PLC writes to CMD", async () => {
    const t = loopFixture();
    const { port } = await serve(t.driver);
    const plc = await plcClient(port);
    await plc.writeRegister(CMD, 0x0fff);
    expect((await readCmd(plc)) & 0x7fff).toBe(0);
  });

  it("clears OPEN_REQ itself when the PLC never acknowledges", async () => {
    const t = loopFixture();
    const { port } = await serve(t.driver);
    const plc = await plcClient(port);
    await readCmd(plc);
    const result = t.driver.unlock("A02", new Date(Date.now() + 250));
    expect((await readCmd(plc)) & 0b100).toBe(0b100);
    expect(await result).toMatchObject({ ok: false, code: "io_error" });
    expect((await readCmd(plc)) & 0b100).toBe(0);
  });

  it("goes offline after the online window and back on the next request", async () => {
    const t = loopFixture();
    const { port } = await serve(t.driver);
    const plc = await plcClient(port);
    // The heartbeat at the start of a tick carries the previous tick's state.
    const twoTicks = async () => {
      await t.loop.tick();
      await t.loop.tick();
    };
    await readCmd(plc);
    await twoTicks();
    expect(getPlcStatus(t.db, t.now()).online).toBe(true);
    await sleep(350);
    await twoTicks();
    expect(getPlcStatus(t.db, t.now()).online).toBe(false);
    await readCmd(plc);
    await twoTicks();
    expect(getPlcStatus(t.db, t.now()).online).toBe(true);
  });

  it("answers 0 for unknown addresses and accepts writes there", async () => {
    const t = loopFixture();
    const { port } = await serve(t.driver);
    const plc = await plcClient(port);
    await plc.writeCoil(4000, true);
    expect((await plc.readCoils(4000, 1)).data[0]).toBe(false);
    expect((await plc.readHoldingRegisters(10, 2)).data).toEqual([0, 0]);
    expect((await plc.readInputRegisters(0, 2)).data).toEqual([0, 0]);
    await plc.writeRegister(10, 7);
    expect((await plc.readHoldingRegisters(10, 1)).data).toEqual([0]);
  });

  it("ignores requests for another unit id", async () => {
    const t = loopFixture();
    const { port, log } = await serve(t.driver);
    const plc = await plcClient(port, 9);
    await expect(readCmd(plc)).rejects.toThrow();
    expect((await t.driver.readState()).ok).toBe(false);
    expect(
      log.lines.some((l) => l.message.includes("another unit id ignored")),
    ).toBe(true);
  });

  it("answers unit id 255 next to the configured one", async () => {
    const t = loopFixture();
    const { port } = await serve(t.driver);
    const plc = await plcClient(port, 255);
    expect((await readCmd(plc)) & 0x7fff).toBe(0);
    await plc.writeRegister(FB, packFb({ doorsOpen: [0] }));
    await t.loop.tick();
    expect(lockerOf(t.db, "A01")?.door).toBe("open");
  });

  it("ignores unit id 0 unless MODBUS_SERVER_UNIT_ANY is on", async () => {
    const strict = loopFixture();
    const one = await serve(strict.driver);
    const refused = await plcClient(one.port, 0);
    await expect(readCmd(refused)).rejects.toThrow();
    expect((await strict.driver.readState()).ok).toBe(false);

    const lenient = loopFixture();
    const two = await serve(lenient.driver, { unitAny: true });
    for (const unitId of [0, 9]) {
      const plc = await plcClient(two.port, unitId);
      expect((await readCmd(plc)) & 0x7fff).toBe(0);
    }
    expect((await lenient.driver.readState()).ok).toBe(true);
  });

  it("starts with every OPEN_REQ cleared after a restart", async () => {
    const port = await freePort();
    const lockers = [{ id: "A01", address: { coil: 0, doorInput: 0 } }];
    const first = new ModbusServerDriver({ lockers });
    const one = await serve(first, { port });
    const plc = await plcClient(port);
    await readCmd(plc);
    const pending = first.unlock("A01");
    expect((await readCmd(plc)) & 1).toBe(1);
    first.close();
    await one.host.close();
    expect(await pending).toMatchObject({ ok: false, code: "offline" });

    const second = new ModbusServerDriver({ lockers });
    await serve(second, { port });
    const again = await plcClient(port);
    expect((await readCmd(again)) & 1).toBe(0);
  });

  it("drops clients that are not in the allow list", async () => {
    const t = loopFixture();
    const { port, log } = await serve(t.driver, { allow: ["10.250.250.250"] });
    const plc = await plcClient(port).catch(() => null);
    if (plc) await expect(readCmd(plc)).rejects.toThrow();
    expect((await t.driver.readState()).ok).toBe(false);
    expect(t.driver.lastClient()).toBeNull();
    expect(log.lines.some((l) => l.message.includes("refused"))).toBe(true);
  });

  it("lets an allowed client in", async () => {
    const t = loopFixture();
    const { port } = await serve(t.driver, { allow: ["127.0.0.1"] });
    const plc = await plcClient(port);
    expect((await readCmd(plc)) & 0x7fff).toBe(0);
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
    expect((await readCmd(plc)) & 0x7fff).toBe(0);
    expect((await driver.readState()).ok).toBe(true);
  });

  describe("client approval", () => {
    function approvalFixture() {
      const t = loopFixture();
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
      await expect(readCmd(plc)).rejects.toThrow();
      await expect(
        plc.writeRegister(FB, packFb({ doorsOpen: [0] })),
      ).rejects.toThrow();
      await t.loop.tick();
      expect(lockerOf(t.db, "A01")?.door).toBe("unknown");
      expect(t.driver.lastClient()).toBeNull();
      expect(t.driver.registers().fb).toBeNull();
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
        await expect(readCmd(plc)).rejects.toThrow();
      }
      expect(listPlcClients(t.db)).toMatchObject([{ attempts: 1 }]);
    });

    it("serves the client right after an admin approves it", async () => {
      const t = approvalFixture();
      const { port } = await serve(t.driver, {}, undefined, t.access);
      const plc = await plcClient(port);
      await expect(readCmd(plc)).rejects.toThrow();
      approvePlcClient(t.db, "127.0.0.1", "admin", t.now());
      expect((await readCmd(plc)) & 0x7fff).toBe(0);
      expect(t.driver.lastClient()).toBe("127.0.0.1");
      await plc.writeRegister(FB, packFb({ doorsOpen: [0] }));
      await t.loop.tick();
      expect(lockerOf(t.db, "A01")?.door).toBe("open");
    });

    it("drops an approved client once it is revoked", async () => {
      const t = approvalFixture();
      const { port } = await serve(t.driver, {}, undefined, t.access);
      recordAttempt(t.db, "127.0.0.1", 1, t.now());
      approvePlcClient(t.db, "127.0.0.1", "admin", t.now());
      const plc = await plcClient(port);
      await plc.writeRegister(FB, 0);
      revokePlcClient(t.db, "127.0.0.1", "admin", t.now());
      await expect(
        plc.writeRegister(FB, packFb({ doorsOpen: [1] })),
      ).rejects.toThrow();
      await t.loop.tick();
      expect(lockerOf(t.db, "A02")?.door).not.toBe("open");
    });

    it("records unit id 255 of a waiting client and serves it once approved", async () => {
      const t = approvalFixture();
      const { port } = await serve(t.driver, {}, undefined, t.access);
      const plc = await plcClient(port, 255);
      await expect(readCmd(plc)).rejects.toThrow();
      expect(listPlcClients(t.db)).toMatchObject([
        { ip: "127.0.0.1", status: "pending", unitId: 255 },
      ]);
      approvePlcClient(t.db, "127.0.0.1", "admin", t.now());
      expect(typeof (await readCmd(plc))).toBe("number");
    });

    it("ignores an approved client that uses another unit id", async () => {
      const t = approvalFixture();
      const { port } = await serve(t.driver, {}, undefined, t.access);
      recordAttempt(t.db, "127.0.0.1", 1, t.now());
      approvePlcClient(t.db, "127.0.0.1", "admin", t.now());
      const plc = await plcClient(port, 9);
      await expect(readCmd(plc)).rejects.toThrow();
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
      expect(typeof (await readCmd(plc))).toBe("number");
      expect(listPlcClients(t.db)).toEqual([]);
    });
  });
});
