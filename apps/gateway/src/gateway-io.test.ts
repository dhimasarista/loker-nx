import {
  getGatewayInfo,
  getIoRequest,
  recordHeartbeat,
  requestIo,
  type Database,
} from "@loker/core";
import { SimulatedDriver, failure, type LockerDriver } from "@loker/drivers";
import { describe, expect, it } from "vitest";
import {
  createGateway,
  describeIdentity,
  IO_REQUEST_KEEP_MS,
} from "./gateway.js";
import type { RawIo } from "./raw-io.js";
import { SimulatedRawIo } from "./raw-io.js";
import { captureLog, fakeClock, fixture } from "./test-support.js";

const ADMIN = { id: "admin-1", role: "admin" as const };

function fakeIo(inputs: boolean[] = []): RawIo & { coils: number[] } {
  const coils: number[] = [];
  return {
    coils,
    async writeCoil(address) {
      coils.push(address);
    },
    async readDiscreteInputs(address, length) {
      return inputs.slice(address, address + length);
    },
  };
}

function setup(options: { io?: RawIo; driver?: LockerDriver | null } = {}) {
  const clock = fakeClock();
  const f = fixture(clock.now());
  const log = captureLog();
  const driver =
    options.driver === undefined
      ? new SimulatedDriver({ lockerIds: ["A01", "A02", "A03"] })
      : options.driver;
  let lockers = 3;
  const gateway = createGateway({
    db: f.db,
    getDriver: async () => driver,
    ...(options.io ? { getRawIo: async () => options.io! } : {}),
    identity: { driver: "modbus", endpoint: "tcp 10.0.0.5:502", unitId: 1 },
    lockersLoaded: () => lockers,
    now: clock.now,
    log,
  });
  return {
    ...f,
    clock,
    log,
    gateway,
    setLockers: (n: number) => {
      lockers = n;
    },
  };
}

function queue(
  db: Database,
  now: Date,
  kind: "write_coil" | "read_inputs",
  address: number,
  count?: number,
) {
  recordHeartbeat(db, true, now);
  const result = requestIo(
    db,
    ADMIN,
    { kind, address, ...(count ? { count } : {}) },
    now,
  );
  if (!result.ok) throw new Error(result.message);
  return result.value.id;
}

describe("gateway io requests", () => {
  it("pulses a coil and reads an input range", async () => {
    const io = fakeIo([false, true, false, true]);
    const t = setup({ io });
    const pulse = queue(t.db, t.clock.now(), "write_coil", 9);
    const read = queue(t.db, t.clock.now(), "read_inputs", 1, 3);
    await t.gateway.tick();
    expect(io.coils).toEqual([9]);
    expect(getIoRequest(t.db, pulse, t.clock.now())?.status).toBe("done");
    expect(getIoRequest(t.db, read, t.clock.now())).toMatchObject({
      status: "done",
      values: [true, false, true],
    });
    expect(
      t.log.lines.some((l) => l.message === "coil pulsed from Sistem page"),
    ).toBe(true);
  });

  it("runs requests even when no locker is mapped yet", async () => {
    const io = fakeIo([true]);
    const t = setup({ io, driver: null });
    const read = queue(t.db, t.clock.now(), "read_inputs", 0, 1);
    await t.gateway.tick();
    expect(getIoRequest(t.db, read, t.clock.now())?.values).toEqual([true]);
  });

  it("stores the Modbus error when a request fails", async () => {
    const io: RawIo = {
      writeCoil: async () => {
        throw new Error("Modbus exception 2: illegal data address");
      },
      readDiscreteInputs: async () => [],
    };
    const t = setup({ io });
    const pulse = queue(t.db, t.clock.now(), "write_coil", 999);
    await t.gateway.tick();
    expect(getIoRequest(t.db, pulse, t.clock.now())).toMatchObject({
      status: "failed",
      error: "Modbus exception 2: illegal data address",
    });
  });

  it("leaves requests pending without a raw io source", async () => {
    const t = setup();
    const pulse = queue(t.db, t.clock.now(), "write_coil", 1);
    await t.gateway.tick();
    expect(getIoRequest(t.db, pulse, t.clock.now())?.status).toBe("pending");
  });

  it("prunes old finished requests", async () => {
    const io = fakeIo();
    const t = setup({ io });
    const old = queue(t.db, t.clock.now(), "write_coil", 1);
    await t.gateway.tick();
    t.clock.advance(IO_REQUEST_KEEP_MS + 1);
    await t.gateway.tick();
    expect(getIoRequest(t.db, old, t.clock.now())).toBeNull();
  });
});

describe("gateway info", () => {
  it("writes identity on start and the last PLC error on a flip", async () => {
    let online = true;
    const driver: LockerDriver = {
      unlock: async () => ({ ok: true }),
      readState: async () =>
        online
          ? { ok: true, states: [] }
          : failure("offline", "connect ETIMEDOUT"),
    };
    const t = setup({ driver });
    await t.gateway.start();
    await t.gateway.stop();
    expect(getGatewayInfo(t.db)).toMatchObject({
      driver: "modbus",
      endpoint: "tcp 10.0.0.5:502",
      unitId: 1,
      pollMs: 200,
      lockersLoaded: 3,
      lastError: null,
    });
    online = false;
    t.clock.advance(1000);
    await t.gateway.tick();
    expect(getGatewayInfo(t.db)).toMatchObject({
      lastError: "offline: connect ETIMEDOUT",
      lastErrorAt: t.clock.now().toISOString(),
    });
    online = true;
    await t.gateway.tick();
    expect(getGatewayInfo(t.db)?.lastError).toBe("offline: connect ETIMEDOUT");
  });

  it("rewrites info when the locker map size changes", async () => {
    const t = setup();
    await t.gateway.tick();
    expect(getGatewayInfo(t.db)?.lockersLoaded).toBe(3);
    t.setLockers(5);
    await t.gateway.tick();
    expect(getGatewayInfo(t.db)?.lockersLoaded).toBe(5);
  });
});

describe("describeIdentity", () => {
  const modbus = {
    transport: "tcp" as const,
    host: "192.168.10.5",
    port: 502,
    serialPath: null,
    baud: 9600,
    unitId: 3,
    timeoutMs: 1000,
  };

  it("summarises tcp, rtu and the simulator", () => {
    expect(describeIdentity({ driver: "modbus", modbus })).toEqual({
      driver: "modbus",
      endpoint: "tcp 192.168.10.5:502",
      unitId: 3,
    });
    expect(
      describeIdentity({
        driver: "modbus",
        modbus: { ...modbus, transport: "rtu", host: null, serialPath: "COM3" },
      }).endpoint,
    ).toBe("rtu COM3 9600");
    expect(describeIdentity({ driver: "simulated", modbus })).toEqual({
      driver: "simulated",
      endpoint: "simulator",
      unitId: null,
    });
  });

  it("shows the listen address in Modbus server mode", () => {
    expect(
      describeIdentity({
        driver: "modbus-server",
        modbus,
        modbusServer: { host: "0.0.0.0", port: 502 },
      }),
    ).toEqual({
      driver: "modbus-server",
      endpoint: "listen 0.0.0.0:502",
      unitId: 3,
    });
  });
});

describe("SimulatedRawIo", () => {
  const lockers = [
    { id: "A01", address: { coil: 10, doorInput: 20 } },
    { id: "A02", address: { coil: 11, doorInput: 21 } },
  ];

  it("unlocks the locker on a mapped coil and shows its door on the input", async () => {
    const driver = new SimulatedDriver({ lockerIds: ["A01", "A02"] });
    const io = new SimulatedRawIo(driver, lockers);
    await io.writeCoil(10, true);
    await io.writeCoil(99, true);
    await io.writeCoil(11, false);
    expect(await io.readDiscreteInputs(19, 4)).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });

  it("reads false everywhere without a driver and surfaces driver errors", async () => {
    expect(await new SimulatedRawIo(null, []).readDiscreteInputs(0, 2)).toEqual(
      [false, false],
    );
    await new SimulatedRawIo(null, lockers).writeCoil(10, true);
    const broken: LockerDriver = {
      unlock: async () => failure("door_stuck", "jammed"),
      readState: async () => failure("offline", "down"),
    };
    const io = new SimulatedRawIo(broken, lockers);
    await expect(io.writeCoil(10, true)).rejects.toThrow("door_stuck: jammed");
    await expect(io.readDiscreteInputs(0, 1)).rejects.toThrow("offline: down");
  });
});

describe("onPlcState", () => {
  it("reports the link state and last error after each read", async () => {
    const clock = fakeClock();
    const f = fixture(clock.now());
    let online = true;
    const seen: [boolean, string | null][] = [];
    const gateway = createGateway({
      db: f.db,
      getDriver: async () => ({
        unlock: async () => ({ ok: true }),
        readState: async () =>
          online ? { ok: true, states: [] } : failure("offline", "timeout"),
      }),
      onPlcState: async (state, reason) => {
        seen.push([state, reason]);
      },
      now: clock.now,
      log: captureLog(),
    });
    await gateway.tick();
    online = false;
    await gateway.tick();
    expect(seen).toEqual([
      [true, null],
      [false, "offline: timeout"],
    ]);
  });
});
