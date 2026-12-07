import {
  finishIoRequest,
  getGatewayInfo,
  recordGatewayInfo,
  updateLockerAddress,
  type Database,
} from "@loker/core";
import { beforeEach, describe, expect, it } from "vitest";
import {
  BASE_URL,
  addUser,
  gatewayUp,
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
    gatewayUp(db);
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

  it("returns read values once the gateway answers", async () => {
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
    gatewayUp(db);
    recordGatewayInfo(
      db,
      {
        driver: "simulated",
        endpoint: "simulator",
        unitId: null,
        pollMs: 200,
        startedAt: new Date().toISOString(),
        lockersLoaded: 2,
        lastError: null,
        lastErrorAt: null,
      },
      new Date(),
    );
    const data = loadSystem(db, new Date());
    expect(data.gateway.online).toBe(true);
    expect(data.info).toEqual(getGatewayInfo(db));
    expect(data.lockers).toHaveLength(2);
    expect(data.warnings).toEqual([]);
  });

  it("warns about an empty map, a wide input span and a stale gateway map", () => {
    expect(mappingWarnings([], null)[0]).toContain("Belum ada loker");
    const db = useMemoryDb(2);
    updateLockerAddress(
      db,
      "A02",
      { coil: 1, doorInput: 5000 },
      "a",
      new Date(),
    );
    const lockers = loadSystem(db, new Date()).lockers;
    const warnings = mappingWarnings(lockers, {
      driver: "modbus",
      endpoint: "tcp 1.2.3.4:502",
      unitId: 1,
      pollMs: 200,
      startedAt: new Date().toISOString(),
      lockersLoaded: 1,
      lastError: null,
      lastErrorAt: null,
    });
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain("5001");
    expect(warnings[1]).toContain("Gateway memuat 1 loker");
  });
});

describe("adminRewire", () => {
  it("rewires for admins only and passes core errors through", () => {
    const db = useMemoryDb(2);
    const admin = addUser(db, "admin@example.com", "admin").user;
    const user = addUser(db, "budi@example.com").user;
    const now = new Date();
    expect(
      adminRewire(db, admin, { lockerId: "A01", coil: 9, doorInput: 9 }, now)
        .status,
    ).toBe("ok");
    expect(
      adminRewire(db, user, { lockerId: "A01", coil: 8, doorInput: 8 }, now),
    ).toMatchObject({ status: "error" });
    expect(
      adminRewire(db, admin, { lockerId: "A02", coil: 9, doorInput: 7 }, now),
    ).toMatchObject({ status: "error" });
  });
});
