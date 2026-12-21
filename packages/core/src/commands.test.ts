import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyDoorStates,
  backupTo,
  COMMAND_TTL_MS,
  failInterruptedCommands,
  finishCommand,
  getCommand,
  getPlcStatus,
  recordPlcLinkInfo,
  releasePlcRuntime,
  HEARTBEAT_STALE_MS,
  latestEventId,
  listAudit,
  listEventsAfter,
  listLockers,
  markCommandSent,
  markPlcOffline,
  openDatabase,
  recordHeartbeat,
  requestAdminUnlock,
  takePendingCommands,
  transaction,
} from "./index.js";
import { addUser, at, freshDb, holdLocker, plcUp, T0 } from "./test-helpers.js";

/** A01 held by a user; `user` is the admin who opens lockers from Kelola. */
function bookedDb() {
  const db = freshDb();
  const holder = addUser(db, "u@x.io");
  holdLocker(db, holder.id, "A01");
  const user = addUser(db, "admin@x.io", "admin");
  plcUp(db);
  return { db, user, holder };
}

describe("requestAdminUnlock", () => {
  it("queues an open command: the door opens, nobody changes hands", () => {
    const { db, user } = bookedDb();
    const result = requestAdminUnlock(db, user, "A01", T0);
    if (!result.ok) throw new Error(result.message);
    expect(getCommand(db, result.value.commandId)?.intent).toBe("open");
  });

  it("writes a pending command and an audit row", () => {
    const { db, user } = bookedDb();
    const result = requestAdminUnlock(db, user, "A01", T0);
    expect(result).toMatchObject({ ok: true, value: { status: "pending" } });
    if (!result.ok) return;
    expect(getCommand(db, result.value.commandId)).toMatchObject({
      lockerId: "A01",
      requestedBy: user.id,
      expiresAt: at(COMMAND_TTL_MS).toISOString(),
    });
    expect(listAudit(db)[0]).toMatchObject({
      action: "unlock_request",
      result: "ok",
    });
  });

  it("returns the in-flight command on a double tap", () => {
    const { db, user } = bookedDb();
    const first = requestAdminUnlock(db, user, "A01", T0);
    const second = requestAdminUnlock(db, user, "A01", at(100));
    expect(
      first.ok && second.ok && first.value.commandId === second.value.commandId,
    ).toBe(true);
  });

  it("refuses non-admins (even the holder), unknown and disabled lockers", () => {
    const { db, user, holder } = bookedDb();
    expect(requestAdminUnlock(db, holder, "A01", T0)).toMatchObject({
      code: "forbidden",
    });
    expect(requestAdminUnlock(db, user, "ZZ", T0)).toMatchObject({
      code: "not_found",
    });
    db.prepare("UPDATE lockers SET status = 'disabled' WHERE id = 'A03'").run();
    expect(requestAdminUnlock(db, user, "A03", T0)).toMatchObject({
      code: "forbidden",
    });
    expect(listAudit(db).filter((a) => a.result === "denied")).toHaveLength(3);
  });

  it("lets an admin open any enabled locker, held or free", () => {
    const { db, user } = bookedDb();
    expect(requestAdminUnlock(db, user, "A02", T0)).toMatchObject({ ok: true });
    expect(requestAdminUnlock(db, user, "A01", T0)).toMatchObject({ ok: true });
  });

  it("refuses when the PLC loop heartbeat is stale", () => {
    const { db, user } = bookedDb();
    expect(
      requestAdminUnlock(db, user, "A01", at(HEARTBEAT_STALE_MS)),
    ).toMatchObject({
      code: "device_offline",
    });
  });
});

describe("PLC loop command lifecycle", () => {
  it("takes pending, marks sent once, finishes once", () => {
    const { db, user } = bookedDb();
    const r = requestAdminUnlock(db, user, "A01", T0);
    if (!r.ok) throw new Error();
    const id = r.value.commandId;
    expect(takePendingCommands(db, at(10)).map((c) => c.id)).toEqual([id]);
    expect(markCommandSent(db, id, at(20))).toBe(true);
    expect(markCommandSent(db, id, at(21))).toBe(false);
    expect(takePendingCommands(db, at(30))).toEqual([]);
    expect(finishCommand(db, id, { ok: true }, at(40))).toBe(true);
    expect(finishCommand(db, id, { ok: false, error: "late" }, at(50))).toBe(
      false,
    );
    expect(getCommand(db, id)).toMatchObject({ status: "done", error: null });
    expect(finishCommand(db, "missing", { ok: true }, at(60))).toBe(false);
  });

  it("expires commands not picked up in time and never sends them", () => {
    const { db, user } = bookedDb();
    const r = requestAdminUnlock(db, user, "A01", T0);
    if (!r.ok) throw new Error();
    expect(takePendingCommands(db, at(COMMAND_TTL_MS))).toEqual([]);
    expect(getCommand(db, r.value.commandId)?.status).toBe("expired");
    expect(markCommandSent(db, r.value.commandId, at(COMMAND_TTL_MS))).toBe(
      false,
    );
    expect(listAudit(db)[0]?.action).toBe("unlock_expired");
  });

  it("records failures and closes commands interrupted by a restart", () => {
    const { db, user } = bookedDb();
    const r = requestAdminUnlock(db, user, "A01", T0);
    if (!r.ok) throw new Error();
    markCommandSent(db, r.value.commandId, at(1));
    expect(failInterruptedCommands(db, at(2))).toBe(1);
    expect(getCommand(db, r.value.commandId)).toMatchObject({
      status: "failed",
      error: "restarted mid-command",
    });
  });
});

describe("door states, events and heartbeat", () => {
  it("emits an event only when a door changes", () => {
    const db = freshDb(2);
    const readings = [
      { lockerId: "A01", door: "closed" as const },
      { lockerId: "A02", door: "unknown" as const },
      { lockerId: "ZZ", door: "open" as const },
    ];
    expect(applyDoorStates(db, readings, T0)).toBe(1);
    expect(applyDoorStates(db, readings, at(1))).toBe(0);
    expect(
      applyDoorStates(db, [{ lockerId: "A01", door: "open" }], at(2)),
    ).toBe(1);
    const events = listEventsAfter(db, 0);
    expect(events.map((e) => e.kind)).toEqual(["door_closed", "door_open"]);
    expect(listEventsAfter(db, events[0]!.id).map((e) => e.id)).toEqual([
      events[1]!.id,
    ]);
    expect(latestEventId(db)).toBe(events[1]!.id);
  });

  it("marks every door unknown when the PLC goes offline", () => {
    const db = freshDb(2);
    applyDoorStates(db, [{ lockerId: "A01", door: "closed" }], T0);
    markPlcOffline(db, "ECONNREFUSED", at(1));
    expect(listLockers(db).map((l) => l.door)).toEqual(["unknown", "unknown"]);
    expect(listEventsAfter(db, 0).at(-1)).toMatchObject({
      kind: "plc_offline",
      lockerId: null,
      payload: { reason: "ECONNREFUSED" },
    });
  });

  it("reports the PLC online only while the loop beats and the link is up", () => {
    const db = freshDb(1);
    expect(getPlcStatus(db, T0)).toEqual({
      online: false,
      loopRunning: false,
      seenAt: null,
    });
    recordHeartbeat(db, false, T0);
    expect(getPlcStatus(db, at(1))).toMatchObject({
      online: false,
      loopRunning: true,
    });
    recordHeartbeat(db, true, at(2));
    expect(getPlcStatus(db, at(3)).online).toBe(true);
    expect(getPlcStatus(db, at(2 + HEARTBEAT_STALE_MS))).toMatchObject({
      online: false,
      loopRunning: false,
    });
  });

  it("lets one PLC loop own the heartbeat at a time", () => {
    const db = freshDb(1);
    expect(recordHeartbeat(db, true, T0, "web-a")).toBe(true);
    // A second runtime on the same database stands by while A beats.
    expect(recordHeartbeat(db, false, at(100), "web-b")).toBe(false);
    expect(getPlcStatus(db, at(100)).online).toBe(true);
    expect(recordHeartbeat(db, true, at(200), "web-a")).toBe(true);
    // A goes silent: B takes over once the heartbeat is stale.
    expect(
      recordHeartbeat(db, false, at(200 + HEARTBEAT_STALE_MS), "web-b"),
    ).toBe(true);
    expect(recordHeartbeat(db, true, at(5300), "web-a")).toBe(false);
  });

  it("frees the slot at once on release", () => {
    const db = freshDb(1);
    recordHeartbeat(db, true, T0, "web-a");
    releasePlcRuntime(db, "web-b");
    expect(getPlcStatus(db, at(1)).online).toBe(true);
    releasePlcRuntime(db, "web-a");
    expect(getPlcStatus(db, at(1))).toMatchObject({ online: false });
    expect(recordHeartbeat(db, true, at(2), "web-b")).toBe(true);
  });

  it("keeps the slot free when only the link info was written", () => {
    const db = freshDb(1);
    recordPlcLinkInfo(db, {
      driver: "simulated",
      endpoint: "simulator",
      s7: null,
      pollMs: 200,
      startedAt: T0.toISOString(),
      lockersLoaded: 1,
      lastError: null,
      lastErrorAt: null,
    });
    expect(getPlcStatus(db, T0)).toEqual({
      online: false,
      loopRunning: false,
      seenAt: null,
    });
    expect(recordHeartbeat(db, true, T0, "web-a")).toBe(true);
  });
});

describe("database", () => {
  it("rolls back a failed transaction", () => {
    const db = freshDb(1);
    expect(() =>
      transaction(db, () => {
        db.prepare("UPDATE lockers SET label = 'changed'").run();
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(listLockers(db)[0]?.label).toBe("LOKER-01");
  });

  it("opens a file in WAL mode, reopens without re-migrating, and backs up", () => {
    const dir = mkdtempSync(join(tmpdir(), "loker-core-"));
    try {
      const path = join(dir, "loker.db");
      const db = openDatabase(path);
      const mode = db.prepare("PRAGMA journal_mode").get() as {
        journal_mode: string;
      };
      expect(mode.journal_mode).toBe("wal");
      db.close();
      const again = openDatabase(path);
      const target = join(dir, "backup's.db");
      backupTo(again, target);
      again.close();
      expect(existsSync(target)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
