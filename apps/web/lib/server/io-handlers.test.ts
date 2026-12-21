import {
  finishIoRequest,
  getPlcLinkInfo,
  recordPlcLinkInfo,
  updateLockerAddress,
  type Database,
} from "@loker/core";
import { beforeEach, describe, expect, it } from "vitest";
import {
  BASE_URL,
  addUser,
  plcUp,
  makeRequest,
  sessionCookie,
  useMemoryDb,
  type TestUser,
} from "@/test/helpers";
import { adminRewire } from "./admin-service";
import { handleCreateIo, handleGetIo } from "./io-handlers";
import { loadSystem, mappingWarnings } from "./system-data";

function post(user: TestUser | null, body: unknown, origin = BASE_URL) {
  return makeRequest("/api/system/io", {
    method: "POST",
    cookies: user ? sessionCookie(user.token) : {},
    headers: { origin, "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function get(user: TestUser, id: string) {
  return makeRequest(`/api/system/io/${id}`, {
    cookies: sessionCookie(user.token),
  });
}

describe("POST /api/system/io", () => {
  let db: Database;
  let admin: TestUser;

  beforeEach(() => {
    db = useMemoryDb();
    admin = addUser(db, "admin@example.com", "admin");
    plcUp(db);
  });

  it("queues a coil pulse and returns its id", async () => {
    const response = await handleCreateIo(
      post(admin, { kind: "write_coil", address: 4 }),
    );
    expect(response.status).toBe(202);
    const { id } = (await response.json()) as { id: string };
    const view = await handleGetIo(get(admin, id), id).json();
    expect(view).toMatchObject({
      kind: "write_coil",
      address: 4,
      status: "pending",
    });
  });

  it("returns read values once the PLC loop answers", async () => {
    const response = await handleCreateIo(
      post(admin, { kind: "read_inputs", address: 0, count: 2 }),
    );
    const { id } = (await response.json()) as { id: string };
    finishIoRequest(db, id, { ok: true, values: [true, false] }, new Date());
    expect(await handleGetIo(get(admin, id), id).json()).toMatchObject({
      status: "done",
      values: [true, false],
    });
  });

  it("refuses anonymous users, non-admins and other origins", async () => {
    const user = addUser(db, "budi@example.com");
    const body = { kind: "write_coil", address: 1 };
    expect((await handleCreateIo(post(null, body))).status).toBe(401);
    expect((await handleCreateIo(post(user, body))).status).toBe(403);
    expect(
      (await handleCreateIo(post(admin, body, "http://evil.example"))).status,
    ).toBe(403);
    expect(handleGetIo(get(user, "x"), "x").status).toBe(403);
  });

  it("rejects bad bodies and reports core validation", async () => {
    expect((await handleCreateIo(post(admin, "{oops"))).status).toBe(400);
    expect(
      (await handleCreateIo(post(admin, { kind: "erase", address: 1 }))).status,
    ).toBe(400);
    const tooMany = await handleCreateIo(
      post(admin, { kind: "read_inputs", address: 0, count: 500 }),
    );
    expect(tooMany.status).toBe(400);
  });

  it("returns 404 for an unknown request", () => {
    expect(handleGetIo(get(admin, "nope"), "nope").status).toBe(404);
  });
});

describe("system data", () => {
  it("loads status, info, lockers and no warnings for a healthy map", () => {
    const db = useMemoryDb(2);
    plcUp(db);
    recordPlcLinkInfo(db, {
      driver: "simulated",
      endpoint: "simulator",
      s7: null,
      pollMs: 200,
      startedAt: new Date().toISOString(),
      lockersLoaded: 2,
      lastError: null,
      lastErrorAt: null,
    });
    const data = loadSystem(db, new Date());
    expect(data.plc.loopRunning).toBe(true);
    expect(data.info).toEqual(getPlcLinkInfo(db));
    expect(data.lockers).toHaveLength(2);
    expect(data.warnings).toEqual([]);
  });

  it("warns about an empty map and a stale PLC loop map", () => {
    expect(mappingWarnings([], null)[0]).toContain("No lockers yet");
    const db = useMemoryDb(2);
    const lockers = loadSystem(db, new Date()).lockers;
    const warnings = mappingWarnings(lockers, {
      driver: "simulated",
      endpoint: "simulator",
      s7: null,
      pollMs: 200,
      startedAt: new Date().toISOString(),
      lockersLoaded: 1,
      lastError: null,
      lastErrorAt: null,
    });
    expect(warnings).toEqual([
      "The PLC link loaded 1 lockers but the database has 2. Wait 5 seconds; if it stays different, check the web service log.",
    ]);
  });

  it("checks slots, not door inputs, on the S7 link", () => {
    const db = useMemoryDb(2);
    updateLockerAddress(
      db,
      "A02",
      { coil: 1, doorInput: 5000 },
      "a",
      new Date(),
    );
    db.prepare("UPDATE lockers SET coil = 9 WHERE id = 'A01'").run();
    const lockers = loadSystem(db, new Date()).lockers;
    const warnings = mappingWarnings(lockers, {
      driver: "s7",
      endpoint: "s7 192.168.20.20:102 rack 0 slot 1",
      s7: {
        storeByte: 10,
        takeByte: 11,
        doorByte: 20,
        occupiedByte: 21,
        pulseMs: 500,
      },
      lastExchangeAt: null,
      pollMs: 200,
      startedAt: new Date().toISOString(),
      lockersLoaded: 2,
      lastError: null,
      lastErrorAt: null,
    });
    expect(warnings).toEqual([
      "A01 is on slot 9, but register slots are 0 to 5. The S7 link does not load the locker map until it is moved.",
    ]);
  });
});

describe("adminRewire", () => {
  it("rewires for admins only and passes core errors through", () => {
    const db = useMemoryDb(2);
    const admin = addUser(db, "admin@example.com", "admin").user;
    const user = addUser(db, "budi@example.com").user;
    const now = new Date();
    expect(
      adminRewire(db, admin, { lockerId: "A01", coil: 5, doorInput: 9 }, now),
    ).toEqual({
      status: "ok",
      message: "A01: slot 5. Koneksi PLC memuat dalam 5 detik.",
    });
    expect(
      adminRewire(db, user, { lockerId: "A01", coil: 4, doorInput: 8 }, now),
    ).toMatchObject({ status: "error" });
    expect(
      adminRewire(db, admin, { lockerId: "A02", coil: 5, doorInput: 7 }, now),
    ).toMatchObject({ status: "error" });
    expect(
      adminRewire(db, admin, { lockerId: "A02", coil: 6 }, now),
    ).toMatchObject({ status: "error" });
  });

  it("keeps the door input following the slot when the form sends none", () => {
    const db = useMemoryDb(2);
    const admin = addUser(db, "admin@example.com", "admin").user;
    const now = new Date();
    expect(
      adminRewire(
        db,
        admin,
        { lockerId: "A02", coil: 3, doorInput: Number.NaN },
        now,
      ).status,
    ).toBe("ok");
    expect(loadSystem(db, now).lockers[1]?.plcAddress).toEqual({
      coil: 3,
      doorInput: 3,
    });
  });
});
