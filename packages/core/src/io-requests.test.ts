import { describe, expect, it } from "vitest";
import {
  IO_REQUEST_TTL_MS,
  MAX_IO_READ_COUNT,
  finishIoRequest,
  getPlcLinkInfo,
  getIoRequest,
  listAudit,
  listLockers,
  pruneIoRequests,
  recordPlcLinkInfo,
  requestIo,
  takePendingIoRequests,
  updateLockerAddress,
  type PlcLinkInfo,
} from "./index.js";
import { addUser, at, freshDb, plcUp, T0 } from "./test-helpers.js";

const ADMIN = { id: "admin-1", role: "admin" as const };

function queued(result: ReturnType<typeof requestIo>): string {
  if (!result.ok) throw new Error(result.message);
  return result.value.id;
}

describe("io requests", () => {
  it("queues a coil pulse for an admin and audits it", () => {
    const db = freshDb(1);
    plcUp(db);
    const id = queued(
      requestIo(db, ADMIN, { kind: "write_coil", address: 7 }, T0),
    );
    expect(getIoRequest(db, id, T0)).toMatchObject({
      kind: "write_coil",
      address: 7,
      count: 1,
      status: "pending",
      values: null,
    });
    expect(listAudit(db, 10)[0]).toMatchObject({
      action: "io_write_coil",
      result: "ok",
      detail: "coil 7",
    });
  });

  it("audits a take pulse, but not the live read, and leaves lockers alone", () => {
    const db = freshDb(2);
    plcUp(db);
    const lockersBefore = JSON.stringify(listLockers(db));
    const take = queued(
      requestIo(db, ADMIN, { kind: "pulse_take", address: 1 }, T0),
    );
    const live = queued(
      requestIo(db, ADMIN, { kind: "read_live", address: 0, count: 6 }, T0),
    );
    expect(getIoRequest(db, take, T0)).toMatchObject({
      kind: "pulse_take",
      count: 1,
    });
    expect(getIoRequest(db, live, T0)?.count).toBe(6);
    expect(
      listAudit(db, 50)
        .map((e) => e.action)
        .filter((a) => a.startsWith("io_")),
    ).toEqual(["io_pulse_take"]);
    expect(JSON.stringify(listLockers(db))).toBe(lockersBefore);
    expect(
      requestIo(
        db,
        ADMIN,
        { kind: "read_live", address: 0, count: MAX_IO_READ_COUNT + 1 },
        T0,
      ).ok,
    ).toBe(false);
  });

  it("does not audit reads", () => {
    const db = freshDb(1);
    plcUp(db);
    const before = listAudit(db, 100).length;
    queued(
      requestIo(db, ADMIN, { kind: "read_inputs", address: 0, count: 8 }, T0),
    );
    expect(listAudit(db, 100)).toHaveLength(before);
  });

  it("refuses non-admins, bad ranges and a stopped PLC loop", () => {
    const db = freshDb(1);
    const user = addUser(db, "budi@example.com");
    expect(
      requestIo(db, user, { kind: "write_coil", address: 1 }, T0),
    ).toMatchObject({ ok: false, code: "forbidden" });
    expect(
      requestIo(db, ADMIN, { kind: "write_coil", address: 1 }, T0),
    ).toMatchObject({ ok: false, code: "device_offline" });
    plcUp(db);
    expect(
      requestIo(db, ADMIN, { kind: "write_coil", address: -1 }, T0),
    ).toMatchObject({ ok: false, code: "validation_failed" });
    expect(
      requestIo(
        db,
        ADMIN,
        { kind: "read_inputs", address: 0, count: MAX_IO_READ_COUNT + 1 },
        T0,
      ),
    ).toMatchObject({ ok: false, code: "validation_failed" });
    expect(
      requestIo(
        db,
        ADMIN,
        { kind: "read_inputs", address: 65_535, count: 2 },
        T0,
      ),
    ).toMatchObject({ ok: false, code: "validation_failed" });
    expect(
      requestIo(db, ADMIN, { kind: "read_inputs", address: 0, count: 1.5 }, T0),
    ).toMatchObject({ ok: false, code: "validation_failed" });
  });

  it("hands pending requests to the PLC loop and stores read results", () => {
    const db = freshDb(1);
    plcUp(db);
    const id = queued(
      requestIo(db, ADMIN, { kind: "read_inputs", address: 4, count: 3 }, T0),
    );
    expect(takePendingIoRequests(db, at(100)).map((r) => r.id)).toEqual([id]);
    expect(
      finishIoRequest(
        db,
        id,
        { ok: true, values: [true, false, true] },
        at(200),
      ),
    ).toBe(true);
    expect(getIoRequest(db, id, at(200))).toMatchObject({
      status: "done",
      values: [true, false, true],
    });
    expect(finishIoRequest(db, id, { ok: true }, at(300))).toBe(false);
  });

  it("records failures", () => {
    const db = freshDb(1);
    plcUp(db);
    const id = queued(
      requestIo(db, ADMIN, { kind: "write_coil", address: 2 }, T0),
    );
    finishIoRequest(db, id, { ok: false, error: "timeout" }, at(50));
    expect(getIoRequest(db, id, at(50))).toMatchObject({
      status: "failed",
      error: "timeout",
      values: null,
    });
  });

  it("expires requests the PLC loop did not pick up in time", () => {
    const db = freshDb(1);
    plcUp(db);
    const id = queued(
      requestIo(db, ADMIN, { kind: "write_coil", address: 2 }, T0),
    );
    const late = at(IO_REQUEST_TTL_MS);
    expect(getIoRequest(db, id, late)?.status).toBe("expired");
    expect(takePendingIoRequests(db, late)).toEqual([]);
    expect(getIoRequest(db, id, T0)?.status).toBe("expired");
    expect(getIoRequest(db, "missing", T0)).toBeNull();
  });

  it("prunes finished requests older than the cutoff", () => {
    const db = freshDb(1);
    plcUp(db);
    const old = queued(
      requestIo(db, ADMIN, { kind: "write_coil", address: 1 }, T0),
    );
    finishIoRequest(db, old, { ok: true }, T0);
    plcUp(db, at(60_000));
    const fresh = queued(
      requestIo(db, ADMIN, { kind: "write_coil", address: 1 }, at(60_000)),
    );
    expect(pruneIoRequests(db, at(30_000))).toBe(1);
    expect(getIoRequest(db, old, T0)).toBeNull();
    expect(getIoRequest(db, fresh, at(60_000))?.status).toBe("pending");
  });
});

describe("PLC link info", () => {
  const info: PlcLinkInfo = {
    driver: "s7",
    endpoint: "s7 192.168.10.5:102 rack 0 slot 1",
    s7: {
      storeByte: 10,
      takeByte: 11,
      doorByte: 20,
      occupiedByte: 21,
      pulseMs: 500,
    },
    lastExchangeAt: T0.toISOString(),
    pollMs: 200,
    startedAt: T0.toISOString(),
    lockersLoaded: 3,
    lastError: null,
    lastErrorAt: null,
  };

  it("is null until the PLC loop writes it, then round-trips", () => {
    const db = freshDb(1);
    expect(getPlcLinkInfo(db)).toBeNull();
    recordPlcLinkInfo(db, info);
    expect(getPlcLinkInfo(db)).toEqual(info);
  });

  it("keeps the heartbeat when info changes", () => {
    const db = freshDb(1);
    plcUp(db);
    recordPlcLinkInfo(db, { ...info, lastError: "offline: timeout" });
    expect(getPlcLinkInfo(db)?.lastError).toBe("offline: timeout");
    const row = db
      .prepare("SELECT plc_online FROM plc_status WHERE id = 1")
      .get() as { plc_online: number };
    expect(row.plc_online).toBe(1);
  });

  it("ignores a corrupt info column", () => {
    const db = freshDb(1);
    plcUp(db);
    db.prepare("UPDATE plc_status SET info = '{nope'").run();
    expect(getPlcLinkInfo(db)).toBeNull();
  });
});

describe("updateLockerAddress", () => {
  it("rewires a locker, resets its door and audits old and new", () => {
    const db = freshDb(2);
    const result = updateLockerAddress(
      db,
      "A01",
      { coil: 5, doorInput: 30 },
      "admin-1",
      T0,
    );
    expect(result.ok).toBe(true);
    expect(listLockers(db)[0]).toMatchObject({
      plcAddress: { coil: 5, doorInput: 30 },
      door: "unknown",
    });
    expect(listAudit(db, 1)[0]).toMatchObject({
      action: "locker_rewire",
      detail: "coil 0->5, input 0->30",
    });
  });

  it("keeps a door input another locker uses unique by taking a free one", () => {
    const db = freshDb(2);
    const result = updateLockerAddress(
      db,
      "A01",
      { coil: 4, doorInput: 1 },
      "a",
      T0,
    );
    expect(result).toEqual({
      ok: true,
      value: { id: "A01", plcAddress: { coil: 4, doorInput: 2 } },
    });
  });

  it("allows keeping its own address and refuses another locker's", () => {
    const db = freshDb(2);
    expect(
      updateLockerAddress(db, "A01", { coil: 0, doorInput: 5 }, "a", T0).ok,
    ).toBe(true);
    expect(
      updateLockerAddress(db, "A01", { coil: 1, doorInput: 5 }, "a", T0),
    ).toMatchObject({ ok: false, code: "conflict" });
    expect(
      updateLockerAddress(db, "ZZ", { coil: 4, doorInput: 9 }, "a", T0),
    ).toMatchObject({ ok: false, code: "not_found" });
    expect(
      updateLockerAddress(db, "A01", { coil: 6, doorInput: 9 }, "a", T0),
    ).toMatchObject({ ok: false, code: "validation_failed" });
    expect(
      updateLockerAddress(db, "A01", { coil: 70_000, doorInput: 9 }, "a", T0),
    ).toMatchObject({ ok: false, code: "validation_failed" });
  });
});
