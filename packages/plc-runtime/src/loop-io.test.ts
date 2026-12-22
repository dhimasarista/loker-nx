import {
  getPlcLinkInfo,
  getIoRequest,
  recordHeartbeat,
  releasePlcRuntime,
  requestIo,
  type Database,
} from "@loker/core";
import { SimulatedDriver, failure, type LockerDriver } from "@loker/drivers";
import { describe, expect, it } from "vitest";
import {
  createPlcLoop,
  describeIdentity,
  INFO_REFRESH_MS,
  IO_REQUEST_KEEP_MS,
} from "./loop.js";
import type { RawIo } from "./raw-io.js";
import { SimulatedRawIo } from "./raw-io.js";
import { captureLog, fakeClock, fixture } from "./test-support.js";

const ADMIN = { id: "admin-1", role: "admin" as const };

function fakeIo(
  doors: boolean[] = [],
  lamps: boolean[] = [],
): RawIo & { opened: number[]; taken: number[] } {
  const opened: number[] = [];
  const taken: number[] = [];
  return {
    opened,
    taken,
    async requestOpen(slot) {
      opened.push(slot);
    },
    async requestTake(slot) {
      taken.push(slot);
    },
    async readDoorBits(slot, count) {
      return doors.slice(slot, slot + count);
    },
    async readLampBits(slot, count) {
      return lamps.slice(slot, slot + count);
    },
  };
}

const S7_IDENTITY = {
  driver: "s7" as const,
  endpoint: "s7 10.0.0.5:102 rack 0 slot 1",
  s7: {
    storeByte: 10,
    takeByte: 11,
    doorByte: 20,
    occupiedByte: 21,
    pulseMs: 500,
    doorDebounceMs: 500,
  },
};

function setup(
  options: {
    io?: RawIo;
    driver?: LockerDriver | null;
    lastExchange?: () => string | null;
  } = {},
) {
  const clock = fakeClock();
  const f = fixture(clock.now());
  const log = captureLog();
  const driver =
    options.driver === undefined
      ? new SimulatedDriver({ lockerIds: ["A01", "A02", "A03"] })
      : options.driver;
  let lockers = 3;
  const loop = createPlcLoop({
    db: f.db,
    getDriver: async () => driver,
    ...(options.io ? { getRawIo: async () => options.io! } : {}),
    identity: S7_IDENTITY,
    ...(options.lastExchange ? { lastExchange: options.lastExchange } : {}),
    lockersLoaded: () => lockers,
    now: clock.now,
    log,
  });
  return {
    ...f,
    clock,
    log,
    loop,
    setLockers: (n: number) => {
      lockers = n;
    },
  };
}

function queue(
  db: Database,
  now: Date,
  kind: "write_coil" | "read_inputs" | "pulse_take" | "read_live",
  address: number,
  count?: number,
) {
  recordHeartbeat(db, true, now, "test");
  releasePlcRuntime(db, "test");
  const result = requestIo(
    db,
    ADMIN,
    { kind, address, ...(count ? { count } : {}) },
    now,
  );
  if (!result.ok) throw new Error(result.message);
  return result.value.id;
}

describe("loop io requests", () => {
  it("requests an open of a slot and reads door bits of a slot range", async () => {
    const io = fakeIo([false, true, false, true]);
    const t = setup({ io });
    const pulse = queue(t.db, t.clock.now(), "write_coil", 4);
    const read = queue(t.db, t.clock.now(), "read_inputs", 1, 3);
    await t.loop.tick();
    expect(io.opened).toEqual([4]);
    expect(getIoRequest(t.db, pulse, t.clock.now())?.status).toBe("done");
    expect(getIoRequest(t.db, read, t.clock.now())).toMatchObject({
      status: "done",
      values: [true, false, true],
    });
    expect(
      t.log.lines.some((l) => l.message === "open requested from Sistem page"),
    ).toBe(true);
  });

  it("runs requests even when no locker is mapped yet", async () => {
    const io = fakeIo([true]);
    const t = setup({ io, driver: null });
    const read = queue(t.db, t.clock.now(), "read_inputs", 0, 1);
    await t.loop.tick();
    expect(getIoRequest(t.db, read, t.clock.now())?.values).toEqual([true]);
  });

  it("pulses take and reads doors and lamps together, without touching the lockers", async () => {
    const io = fakeIo([false, true, false], [true, false, true]);
    const t = setup({ io });
    const before = JSON.stringify([
      t.db.prepare("SELECT id, status FROM lockers ORDER BY id").all(),
      t.db.prepare("SELECT * FROM assignments").all(),
      t.db.prepare("SELECT * FROM commands").all(),
    ]);
    const take = queue(t.db, t.clock.now(), "pulse_take", 2);
    const live = queue(t.db, t.clock.now(), "read_live", 0, 3);
    await t.loop.tick();
    expect(io.taken).toEqual([2]);
    expect(getIoRequest(t.db, take, t.clock.now())?.status).toBe("done");
    expect(getIoRequest(t.db, live, t.clock.now())?.values).toEqual([
      false,
      true,
      false,
      true,
      false,
      true,
    ]);
    const after = JSON.stringify([
      t.db.prepare("SELECT id, status FROM lockers ORDER BY id").all(),
      t.db.prepare("SELECT * FROM assignments").all(),
      t.db.prepare("SELECT * FROM commands").all(),
    ]);
    expect(after).toBe(before);
  });

  it("stores the error when a request fails", async () => {
    const io: RawIo = {
      requestOpen: async () => {
        throw new Error("register slot 5 has no locker");
      },
      requestTake: async () => undefined,
      readDoorBits: async () => [],
      readLampBits: async () => [],
    };
    const t = setup({ io });
    const pulse = queue(t.db, t.clock.now(), "write_coil", 5);
    await t.loop.tick();
    expect(getIoRequest(t.db, pulse, t.clock.now())).toMatchObject({
      status: "failed",
      error: "register slot 5 has no locker",
    });
  });

  it("leaves requests pending without a raw io source", async () => {
    const t = setup();
    const pulse = queue(t.db, t.clock.now(), "write_coil", 1);
    await t.loop.tick();
    expect(getIoRequest(t.db, pulse, t.clock.now())?.status).toBe("pending");
  });

  it("prunes old finished requests", async () => {
    const io = fakeIo();
    const t = setup({ io });
    const old = queue(t.db, t.clock.now(), "write_coil", 1);
    await t.loop.tick();
    t.clock.advance(IO_REQUEST_KEEP_MS + 1);
    await t.loop.tick();
    expect(getIoRequest(t.db, old, t.clock.now())).toBeNull();
  });
});

describe("loop info", () => {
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
    await t.loop.start();
    await t.loop.stop();
    expect(getPlcLinkInfo(t.db)).toMatchObject({
      ...S7_IDENTITY,
      pollMs: 200,
      lockersLoaded: 3,
      lastError: null,
    });
    online = false;
    t.clock.advance(1000);
    await t.loop.tick();
    expect(getPlcLinkInfo(t.db)).toMatchObject({
      lastError: "offline: connect ETIMEDOUT",
      lastErrorAt: t.clock.now().toISOString(),
    });
    online = true;
    await t.loop.tick();
    expect(getPlcLinkInfo(t.db)?.lastError).toBe("offline: connect ETIMEDOUT");
  });

  it("rewrites info when the locker map size changes", async () => {
    const t = setup();
    await t.loop.tick();
    expect(getPlcLinkInfo(t.db)?.lockersLoaded).toBe(3);
    t.setLockers(5);
    await t.loop.tick();
    expect(getPlcLinkInfo(t.db)?.lockersLoaded).toBe(5);
  });
});

describe("loop info, last S7 exchange", () => {
  it("stores the last exchange and refreshes it every few seconds", async () => {
    let last: string | null = null;
    const t = setup({ lastExchange: () => last });
    await t.loop.tick();
    expect(getPlcLinkInfo(t.db)?.lastExchangeAt).toBeNull();
    last = "2026-12-05T10:00:01.000Z";
    t.clock.advance(INFO_REFRESH_MS - 1);
    await t.loop.tick();
    expect(getPlcLinkInfo(t.db)?.lastExchangeAt).toBeNull();
    t.clock.advance(1);
    await t.loop.tick();
    expect(getPlcLinkInfo(t.db)?.lastExchangeAt).toBe(last);
  });

  it("does not rewrite the info when the exchange did not move", async () => {
    const t = setup({ lastExchange: () => "2026-12-05T10:00:00.000Z" });
    await t.loop.tick();
    const written = getPlcLinkInfo(t.db);
    t.clock.advance(INFO_REFRESH_MS * 3);
    await t.loop.tick();
    expect(getPlcLinkInfo(t.db)).toEqual(written);
  });
});

describe("describeIdentity", () => {
  const s7 = {
    host: "192.168.10.5",
    port: 102,
    rack: 0,
    slot: 1,
    storeByte: 10,
    takeByte: 11,
    doorByte: 20,
    occupiedByte: 21,
    pulseMs: 500,
    doorDebounceMs: 500,
    doorOpenLevel: 0 as const,
    timeoutMs: 2000,
  };

  it("summarises the S7 endpoint and Merker bytes, and the simulator", () => {
    expect(describeIdentity({ driver: "s7", s7 })).toEqual({
      driver: "s7",
      endpoint: "s7 192.168.10.5:102 rack 0 slot 1",
      s7: {
        storeByte: 10,
        takeByte: 11,
        doorByte: 20,
        occupiedByte: 21,
        pulseMs: 500,
        doorDebounceMs: 500,
        doorOpenLevel: 0 as const,
      },
    });
    expect(
      describeIdentity({ driver: "s7", s7: { ...s7, host: null } }).endpoint,
    ).toBe("s7 ?:102 rack 0 slot 1");
    expect(describeIdentity({ driver: "simulated", s7 })).toEqual({
      driver: "simulated",
      endpoint: "simulator",
      s7: null,
    });
  });
});

describe("SimulatedRawIo", () => {
  const lockers = [
    { id: "A01", address: { coil: 1, doorInput: 20 } },
    { id: "A02", address: { coil: 2, doorInput: 21 } },
  ];

  it("unlocks the locker of a mapped slot and shows its door on that slot", async () => {
    const driver = new SimulatedDriver({ lockerIds: ["A01", "A02"] });
    const io = new SimulatedRawIo(driver, lockers);
    await io.requestOpen(1);
    await io.requestOpen(5);
    expect(await io.readDoorBits(0, 4)).toEqual([false, true, false, false]);
  });

  it("lights the lamp on open and clears it on take, shared across instances", async () => {
    const driver = new SimulatedDriver({ lockerIds: ["A01", "A02"] });
    const lamps = new Set<number>();
    await new SimulatedRawIo(driver, lockers, lamps).requestOpen(1);
    const io = new SimulatedRawIo(driver, lockers, lamps);
    expect(await io.readLampBits(0, 3)).toEqual([false, true, false]);
    await io.requestTake(1);
    expect(await io.readLampBits(0, 3)).toEqual([false, false, false]);
  });

  it("reads false everywhere without a driver and surfaces driver errors", async () => {
    expect(await new SimulatedRawIo(null, []).readDoorBits(0, 2)).toEqual([
      false,
      false,
    ]);
    await new SimulatedRawIo(null, lockers).requestOpen(1);
    const broken: LockerDriver = {
      unlock: async () => failure("door_stuck", "jammed"),
      readState: async () => failure("offline", "down"),
    };
    const io = new SimulatedRawIo(broken, lockers);
    await expect(io.requestOpen(1)).rejects.toThrow("door_stuck: jammed");
    await expect(io.readDoorBits(0, 1)).rejects.toThrow("offline: down");
  });
});

describe("onPlcState", () => {
  it("reports the link state and last error after each read", async () => {
    const clock = fakeClock();
    const f = fixture(clock.now());
    let online = true;
    const seen: [boolean, string | null][] = [];
    const loop = createPlcLoop({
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
    await loop.tick();
    online = false;
    await loop.tick();
    expect(seen).toEqual([
      [true, null],
      [false, "offline: timeout"],
    ]);
  });
});
