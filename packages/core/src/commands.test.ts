import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyDoorStates,
  assignLocker,
  backupTo,
  COMMAND_TTL_MS,
  failInterruptedCommands,
  finishCommand,
  getCommand,
  getGatewayStatus,
  GATEWAY_STALE_MS,
  latestEventId,
  listAudit,
  listEventsAfter,
  listLockers,
  markCommandSent,
  markPlcOffline,
  openDatabase,
  recordHeartbeat,
  requestUnlock,
  takePendingCommands,
  transaction,
} from "./index.js";
import { addUser, at, freshDb, gatewayUp, T0 } from "./test-helpers.js";

function bookedDb() {
  const db = freshDb();
  const user = addUser(db, "u@x.io");
  assignLocker(
    db,
    { userId: user.id, lockerId: "A01", days: 1, actor: user.id },
    T0,
  );
  gatewayUp(db);
  return { db, user };
}

describe("requestUnlock", () => {
  it("writes a pending command and an audit row for the owner", () => {
    const { db, user } = bookedDb();
    const result = requestUnlock(db, user, "A01", T0);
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
    const first = requestUnlock(db, user, "A01", T0);
    const second = requestUnlock(db, user, "A01", at(100));
    expect(
      first.ok && second.ok && first.value.commandId === second.value.commandId,
    ).toBe(true);
  });

  it("refuses someone else's locker, unknown and disabled lockers", () => {
    const { db } = bookedDb();
    const other = addUser(db, "o@x.io");
    expect(requestUnlock(db, other, "A01", T0)).toMatchObject({
      code: "forbidden",
    });
    expect(requestUnlock(db, other, "ZZ", T0)).toMatchObject({
      code: "not_found",
    });
    db.prepare("UPDATE lockers SET status = 'disabled' WHERE id = 'A03'").run();
    const admin = addUser(db, "a@x.io", "admin");
    expect(requestUnlock(db, admin, "A03", T0)).toMatchObject({
      code: "forbidden",
    });
    expect(listAudit(db).filter((a) => a.result === "denied")).toHaveLength(3);
  });

  it("lets an admin open any enabled locker", () => {
    const { db } = bookedDb();
    const admin = addUser(db, "a@x.io", "admin");
    expect(requestUnlock(db, admin, "A02", T0)).toMatchObject({ ok: true });
  });

  it("refuses when the gateway heartbeat is stale", () => {
    const { db, user } = bookedDb();
    expect(requestUnlock(db, user, "A01", at(GATEWAY_STALE_MS))).toMatchObject({
      code: "device_offline",
    });
  });
});

describe("gateway command lifecycle", () => {
  it("takes pending, marks sent once, finishes once", () => {
    const { db, user } = bookedDb();
    const r = requestUnlock(db, user, "A01", T0);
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
    const r = requestUnlock(db, user, "A01", T0);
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
    const r = requestUnlock(db, user, "A01", T0);
    if (!r.ok) throw new Error();
    markCommandSent(db, r.value.commandId, at(1));
    expect(failInterruptedCommands(db, at(2))).toBe(1);
    expect(getCommand(db, r.value.commandId)).toMatchObject({
      status: "failed",
      error: "gateway restarted mid-command",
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
    expect(listLockers(db, at(1)).map((l) => l.door)).toEqual([
      "unknown",
      "unknown",
    ]);
    expect(listEventsAfter(db, 0).at(-1)).toMatchObject({
      kind: "plc_offline",
      lockerId: null,
      payload: { reason: "ECONNREFUSED" },
    });
  });

  it("reports the gateway online only while its heartbeat is fresh", () => {
    const db = freshDb(1);
    expect(getGatewayStatus(db, T0)).toEqual({
      online: false,
      plcOnline: false,
      seenAt: null,
    });
    recordHeartbeat(db, false, T0);
    expect(getGatewayStatus(db, at(1))).toMatchObject({
      online: true,
      plcOnline: false,
    });
    recordHeartbeat(db, true, at(2));
    expect(getGatewayStatus(db, at(3)).plcOnline).toBe(true);
    expect(getGatewayStatus(db, at(2 + GATEWAY_STALE_MS)).online).toBe(false);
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
    expect(listLockers(db, T0)[0]?.label).toBe("Loker A01");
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
