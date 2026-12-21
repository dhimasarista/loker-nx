import type { AssignmentPhase } from "@loker/contracts";
import { describe, expect, it } from "vitest";
import {
  applyDoorStates,
  getActiveAssignment,
  getCommand,
  HEARTBEAT_STALE_MS,
  listAudit,
  listEventsAfter,
  listLockers,
  onDoorClosed,
  recordHeartbeat,
  recordPlcLinkInfo,
  requestAdminUnlock,
  scanBarcode,
  SCAN_MESSAGES,
  setUserDisabled,
  type Database,
  type ScanIntent,
} from "./index.js";
import { addUser, at, freshDb, holdLocker, plcUp, T0 } from "./test-helpers.js";

const first = () => 0;

function setup(lockers = 3) {
  const db = freshDb(lockers);
  plcUp(db);
  const user = addUser(db, "budi@x.io");
  return { db, user };
}

function pendingUnlocks(db: Database, lockerId: string): number {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS n FROM commands WHERE locker_id = ? AND status = 'pending'",
    )
    .get(lockerId) as { n: number };
  return row.n;
}

function door(
  db: Database,
  lockerId: string,
  state: "open" | "closed" | "unknown",
  now = T0,
) {
  applyDoorStates(db, [{ lockerId, door: state }], now);
}

describe("scanBarcode, Simpan with no locker", () => {
  it("assigns a free locker, opens it and audits", () => {
    const { db, user } = setup();
    const result = scanBarcode(db, user.barcode, "store", null, T0, {
      randomIndex: first,
    });
    expect(result).toEqual({
      ok: true,
      value: {
        action: "assign",
        userName: "budi",
        lockerId: "A01",
        lockerLabel: "LOKER-01",
      },
    });
    expect(getActiveAssignment(db, user.id)).toMatchObject({
      lockerId: "A01",
      phase: "depositing",
    });
    expect(listLockers(db)[0]?.status).toBe("assigned");
    expect(pendingUnlocks(db, "A01")).toBe(1);
    expect(listAudit(db, 1)[0]).toMatchObject({
      action: "scan_assign",
      lockerId: "A01",
      result: "ok",
    });
  });

  it("picks only available lockers whose door is not open", () => {
    const { db, user } = setup(4);
    const other = addUser(db, "other@x.io");
    holdLocker(db, other.id, "A01");
    db.prepare("UPDATE lockers SET status = 'disabled' WHERE id = 'A02'").run();
    door(db, "A03", "open");
    const seen: number[] = [];
    const result = scanBarcode(db, user.barcode, "store", null, T0, {
      randomIndex: (n) => {
        seen.push(n);
        return n - 1;
      },
    });
    expect(seen).toEqual([1]);
    expect(result).toMatchObject({ value: { lockerId: "A04" } });
  });

  it("uses a real random pick by default and accepts the scanner suffix", () => {
    const { db, user } = setup(3);
    const result = scanBarcode(db, `${user.barcode}\r\n`, "store", null, T0);
    if (!result.ok) throw new Error(result.message);
    expect(["A01", "A02", "A03"]).toContain(result.value.lockerId);
  });

  it("opens the locker the user chose", () => {
    const { db, user } = setup();
    expect(scanBarcode(db, user.barcode, "store", "A03", T0)).toMatchObject({
      value: { action: "assign", lockerId: "A03" },
    });
    expect(pendingUnlocks(db, "A03")).toBe(1);
  });

  it("refuses a chosen locker that was taken, disabled, open or unknown", () => {
    const { db, user } = setup(4);
    const other = addUser(db, "other@x.io");
    holdLocker(db, other.id, "A01");
    db.prepare("UPDATE lockers SET status = 'disabled' WHERE id = 'A02'").run();
    door(db, "A03", "open");
    for (const lockerId of ["A01", "A02", "A03", "ZZ"]) {
      expect(scanBarcode(db, user.barcode, "store", lockerId, T0)).toEqual({
        ok: false,
        code: "conflict",
        message: SCAN_MESSAGES.taken,
      });
    }
    expect(getActiveAssignment(db, user.id)).toBeNull();
    expect(listAudit(db, 1)[0]).toMatchObject({
      action: "scan_assign",
      result: "denied",
      detail: "chosen locker not free",
    });
  });

  it("says so when every locker is in use", () => {
    const { db, user } = setup(1);
    const other = addUser(db, "other@x.io");
    holdLocker(db, other.id, "A01");
    expect(scanBarcode(db, user.barcode, "store", null, T0)).toEqual({
      ok: false,
      code: "conflict",
      message: SCAN_MESSAGES.full,
    });
    expect(getActiveAssignment(db, user.id)).toBeNull();
    expect(listAudit(db, 1)[0]).toMatchObject({
      action: "scan_assign",
      result: "denied",
    });
  });

  it("never gives two users the same locker", () => {
    const { db } = setup(3);
    const users = ["a", "b", "c", "d"].map((n) => addUser(db, `${n}@x.io`));
    const results = users.map((u) =>
      scanBarcode(db, u.barcode, "store", null, T0, { randomIndex: first }),
    );
    const lockers = results.flatMap((r) => (r.ok ? [r.value.lockerId] : []));
    expect(lockers).toEqual(["A01", "A02", "A03"]);
    expect(results[3]).toMatchObject({ code: "conflict" });
  });
});

type Expected =
  | { readonly action: "reopen" | "retrieve"; readonly phase: AssignmentPhase }
  | { readonly error: string };

const STORED_ELSEWHERE = SCAN_MESSAGES.alreadyStored("LOKER-02");

const CASES: readonly {
  phase: AssignmentPhase;
  intent: ScanIntent;
  expected: Expected;
}[] = [
  {
    phase: "depositing",
    intent: "store",
    expected: { action: "reopen", phase: "depositing" },
  },
  { phase: "stored", intent: "store", expected: { error: STORED_ELSEWHERE } },
  {
    phase: "retrieving",
    intent: "store",
    expected: { error: STORED_ELSEWHERE },
  },
  {
    phase: "depositing",
    intent: "retrieve",
    expected: { action: "retrieve", phase: "retrieving" },
  },
  {
    phase: "stored",
    intent: "retrieve",
    expected: { action: "retrieve", phase: "retrieving" },
  },
  {
    phase: "retrieving",
    intent: "retrieve",
    expected: { action: "retrieve", phase: "retrieving" },
  },
];

describe("scanBarcode, every intent in every phase", () => {
  for (const { phase, intent, expected } of CASES) {
    it(`${intent} while ${phase}`, () => {
      const { db, user } = setup();
      holdLocker(db, user.id, "A02", phase);
      const result = scanBarcode(db, user.barcode, intent, null, T0);
      if ("error" in expected) {
        expect(result).toEqual({
          ok: false,
          code: "conflict",
          message: expected.error,
        });
        expect(getActiveAssignment(db, user.id)?.phase).toBe(phase);
        expect(pendingUnlocks(db, "A02")).toBe(0);
        return;
      }
      expect(result).toEqual({
        ok: true,
        value: {
          action: expected.action,
          userName: "budi",
          lockerId: "A02",
          lockerLabel: "LOKER-02",
        },
      });
      expect(getActiveAssignment(db, user.id)?.phase).toBe(expected.phase);
      expect(pendingUnlocks(db, "A02")).toBe(1);
    });
  }

  it("Ambil with nothing stored points to Simpan", () => {
    const { db, user } = setup();
    expect(scanBarcode(db, user.barcode, "retrieve", null, T0)).toEqual({
      ok: false,
      code: "not_found",
      message: SCAN_MESSAGES.nothingStored,
    });
    expect(getActiveAssignment(db, user.id)).toBeNull();
  });

  it("a repeated scan reuses the unlock already in flight", () => {
    const { db, user } = setup();
    holdLocker(db, user.id, "A02", "stored");
    scanBarcode(db, user.barcode, "retrieve", null, T0);
    scanBarcode(db, user.barcode, "retrieve", null, at(100));
    expect(pendingUnlocks(db, "A02")).toBe(1);
    expect(listAudit(db, 2).map((a) => a.action)).toEqual([
      "scan_retrieve",
      "scan_retrieve",
    ]);
  });
});

describe("scanBarcode refusals", () => {
  it("throttles one barcode to 10 attempts a minute", () => {
    const { db, user } = setup();
    holdLocker(db, user.id, "A01", "stored");
    for (let i = 0; i < 10; i++) {
      expect(
        scanBarcode(db, user.barcode.toLowerCase(), "retrieve", null, at(i)),
      ).toMatchObject({ ok: true });
    }
    expect(scanBarcode(db, user.barcode, "retrieve", null, at(10))).toEqual({
      ok: false,
      code: "rate_limited",
      message: SCAN_MESSAGES.tooMany,
    });
    plcUp(db, at(60_000));
    expect(
      scanBarcode(db, user.barcode, "retrieve", null, at(60_000)),
    ).toMatchObject({ ok: true });
    for (let i = 0; i < 10; i++) scanBarcode(db, "junk", "store", null, T0);
    expect(scanBarcode(db, " JUNK ", "store", null, T0)).toMatchObject({
      code: "rate_limited",
    });
  });

  it("does not throttle a barcode when the caller is exempt", () => {
    const { db, user } = setup();
    holdLocker(db, user.id, "A01", "stored");
    for (let i = 0; i < 30; i++) {
      const result = scanBarcode(db, user.barcode, "retrieve", null, at(i), {
        skipRateLimit: true,
      });
      expect(result).not.toMatchObject({ code: "rate_limited" });
    }
    expect(
      db
        .prepare("SELECT 1 FROM rate_limits WHERE key LIKE 'scan-code:%'")
        .get(),
    ).toBeUndefined();
  });

  it("refuses an unknown barcode and audits it", () => {
    const { db } = setup();
    for (const code of ["LKZZZZZZZZZZ", "rubbish", ""]) {
      expect(scanBarcode(db, code, "store", null, T0)).toEqual({
        ok: false,
        code: "not_found",
        message: SCAN_MESSAGES.unknown,
      });
    }
    expect(listAudit(db, 1)[0]).toMatchObject({
      action: "scan_denied",
      actor: "station",
      detail: "unknown barcode",
    });
  });

  it("refuses a disabled user like an unknown code", () => {
    const { db, user } = setup();
    const admin = addUser(db, "admin@x.io", "admin");
    setUserDisabled(db, admin, user.id, true, T0);
    expect(
      scanBarcode(db, user.barcode, "store", null, T0, {
        stationActor: "hmi:1",
      }),
    ).toMatchObject({ code: "not_found", message: SCAN_MESSAGES.unknown });
    expect(listAudit(db, 1)[0]).toMatchObject({
      actor: "hmi:1",
      detail: "disabled budi@x.io",
    });
  });

  it("changes nothing while the PLC loop is not running", () => {
    const { db, user } = setup();
    expect(
      scanBarcode(db, user.barcode, "store", null, at(HEARTBEAT_STALE_MS)),
    ).toMatchObject({ code: "device_offline" });
    expect(getActiveAssignment(db, user.id)).toBeNull();
  });
});

function snapshot(db: Database) {
  const count = (table: string) =>
    (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  return {
    assignments: count("assignments"),
    commands: count("commands"),
    audit: count("audit_log"),
    phases: db.prepare("SELECT id, phase FROM assignments ORDER BY id").all(),
  };
}

describe("scanBarcode while the PLC link is down", () => {
  const offline = { ok: false, code: "device_offline" } as const;

  it("refuses Simpan, Ambil and a second Simpan, and writes nothing", () => {
    const { db, user } = setup();
    const other = addUser(db, "ani@x.io");
    const fresh = addUser(db, "cici@x.io");
    holdLocker(db, user.id, "A01", "depositing");
    holdLocker(db, other.id, "A02", "stored");
    recordHeartbeat(db, false, T0); // the loop beats, the PLC does not answer
    const before = snapshot(db);
    for (const [who, intent] of [
      [fresh, "store"],
      [fresh, "retrieve"],
      [user, "store"],
      [user, "retrieve"],
      [other, "retrieve"],
    ] as const) {
      expect(scanBarcode(db, who.barcode, intent, null, T0)).toMatchObject({
        ...offline,
        message: SCAN_MESSAGES.offline,
      });
    }
    expect(snapshot(db)).toEqual(before);
  });

  it("refuses before any locker is chosen, even a chosen one", () => {
    const { db, user } = setup();
    recordHeartbeat(db, false, T0);
    expect(scanBarcode(db, user.barcode, "store", "A01", T0)).toMatchObject(
      offline,
    );
    expect(getActiveAssignment(db, user.id)).toBeNull();
    expect(pendingUnlocks(db, "A01")).toBe(0);
  });

  it("accepts again once the PLC is back", () => {
    const { db, user } = setup();
    recordHeartbeat(db, false, T0);
    expect(scanBarcode(db, user.barcode, "store", null, T0)).toMatchObject(
      offline,
    );
    recordHeartbeat(db, true, at(200));
    expect(
      scanBarcode(db, user.barcode, "store", null, at(200), {
        randomIndex: first,
      }),
    ).toMatchObject({ ok: true, value: { action: "assign" } });
  });

  it("accepts while the PLC is online and the loop is fresh", () => {
    const { db, user } = setup();
    expect(
      scanBarcode(db, user.barcode, "store", null, at(HEARTBEAT_STALE_MS - 1)),
    ).toMatchObject({ ok: true });
  });

  it("refuses when the heartbeat row is stale, even if it said online", () => {
    const { db, user } = setup();
    expect(
      scanBarcode(db, user.barcode, "store", null, at(HEARTBEAT_STALE_MS)),
    ).toMatchObject(offline);
  });

  it("refuses before the first PLC connection and with no status at all", () => {
    const db = freshDb(3);
    const user = addUser(db, "budi@x.io");
    expect(scanBarcode(db, user.barcode, "store", null, T0)).toMatchObject(
      offline,
    );
    recordPlcLinkInfo(db, {
      driver: "s7",
      endpoint: "s7 x",
      pollMs: 200,
      startedAt: T0.toISOString(),
      lockersLoaded: 3,
      lastError: null,
      lastErrorAt: null,
    });
    expect(scanBarcode(db, user.barcode, "store", null, T0)).toMatchObject(
      offline,
    );
    recordHeartbeat(db, false, T0);
    expect(scanBarcode(db, user.barcode, "store", null, T0)).toMatchObject(
      offline,
    );
  });

  it("adds no audit row for a refused scan", () => {
    const { db, user } = setup();
    recordHeartbeat(db, false, T0);
    const before = listAudit(db, 50).length;
    for (let i = 0; i < 5; i++) {
      scanBarcode(db, user.barcode, "store", null, at(i));
    }
    expect(listAudit(db, 50).length).toBe(before);
  });
});

describe("door closing after a scan", () => {
  function assigned() {
    const t = setup();
    const r = scanBarcode(t.db, t.user.barcode, "store", null, T0, {
      randomIndex: first,
    });
    if (!r.ok) throw new Error(r.message);
    return t;
  }

  it("depositing: open then closed locks the items in", () => {
    const { db, user } = assigned();
    door(db, "A01", "closed");
    door(db, "A01", "open", at(1));
    door(db, "A01", "closed", at(2));
    expect(getActiveAssignment(db, user.id)?.phase).toBe("stored");
    expect(listLockers(db)[0]?.status).toBe("assigned");
    expect(listAudit(db, 1)[0]).toMatchObject({
      action: "door_stored",
      actor: "budi@x.io",
    });
    // The same door events as before the scan flow.
    expect(listEventsAfter(db, 0).map((e) => e.kind)).toEqual([
      "door_closed",
      "door_open",
      "door_closed",
    ]);
  });

  it("retrieving: open then closed releases the locker and cancels unlocks", () => {
    const { db, user } = assigned();
    door(db, "A01", "open");
    door(db, "A01", "closed", at(1));
    scanBarcode(db, user.barcode, "retrieve", null, at(2));
    door(db, "A01", "open", at(3));
    // Pretend the first unlock ran and another one is still queued.
    db.prepare("UPDATE commands SET status = 'done'").run();
    const admin = addUser(db, "admin@x.io", "admin");
    const extra = requestAdminUnlock(db, admin, "A01", at(3));
    if (!extra.ok) throw new Error(extra.message);
    door(db, "A01", "closed", at(4));

    expect(getActiveAssignment(db, user.id)).toBeNull();
    expect(listLockers(db)[0]).toMatchObject({
      status: "available",
      holder: null,
    });
    expect(getCommand(db, extra.value.commandId)?.status).toBe("expired");
    expect(listAudit(db, 1)[0]).toMatchObject({ action: "door_released" });
    expect(
      db.prepare("SELECT status, released_at FROM assignments").get(),
    ).toEqual({ status: "released", released_at: at(4).toISOString() });
    // Free again for the next person.
    expect(
      scanBarcode(db, user.barcode, "store", null, at(5), {
        randomIndex: first,
      }),
    ).toMatchObject({ value: { action: "assign", lockerId: "A01" } });
  });

  it("a door that never opened changes nothing", () => {
    const { db, user } = assigned();
    door(db, "A01", "closed");
    door(db, "A01", "closed", at(1));
    expect(getActiveAssignment(db, user.id)?.phase).toBe("depositing");
  });

  it("an unknown reading changes nothing; the first known state is compared with the last known one", () => {
    const { db, user } = assigned();
    door(db, "A01", "open");
    door(db, "A01", "unknown", at(1));
    door(db, "A01", "open", at(2));
    expect(getActiveAssignment(db, user.id)?.phase).toBe("depositing");
    door(db, "A01", "unknown", at(3));
    door(db, "A01", "closed", at(4));
    expect(getActiveAssignment(db, user.id)?.phase).toBe("stored");
  });

  it("a locker never read before: unknown -> closed is no close", () => {
    const { db, user } = assigned();
    door(db, "A01", "unknown", at(1));
    door(db, "A01", "closed", at(2));
    expect(getActiveAssignment(db, user.id)?.phase).toBe("depositing");
  });

  it("stored: the door opening and closing by itself changes nothing", () => {
    const { db, user } = setup();
    holdLocker(db, user.id, "A01", "stored");
    door(db, "A01", "open");
    door(db, "A01", "closed", at(1));
    expect(getActiveAssignment(db, user.id)?.phase).toBe("stored");
    expect(onDoorClosed(db, "A01", at(2))).toBeNull();
  });

  it("a free locker closing changes nothing", () => {
    const { db } = setup();
    door(db, "A02", "open");
    door(db, "A02", "closed", at(1));
    expect(listLockers(db)[1]?.status).toBe("available");
    expect(onDoorClosed(db, "A02", at(2))).toBeNull();
  });
});

describe("scanBarcode, command intent", () => {
  function intents(db: Database, lockerId: string): string[] {
    return (
      db
        .prepare(
          "SELECT intent FROM commands WHERE locker_id = ? ORDER BY created_at",
        )
        .all(lockerId) as { intent: string }[]
    ).map((r) => r.intent);
  }

  it("Simpan with no locker queues a store command", () => {
    const { db, user } = setup();
    const result = scanBarcode(db, user.barcode, "store", null, T0, {
      randomIndex: first,
    });
    expect(result.ok).toBe(true);
    expect(intents(db, "A01")).toEqual(["store"]);
  });

  it("Simpan again while depositing (reopen) queues a store command", () => {
    const { db, user } = setup();
    holdLocker(db, user.id, "A02", "depositing");
    expect(scanBarcode(db, user.barcode, "store", null, T0).ok).toBe(true);
    expect(intents(db, "A02")).toEqual(["store"]);
  });

  it("Ambil queues a take command", () => {
    const { db, user } = setup();
    holdLocker(db, user.id, "A02", "stored");
    expect(scanBarcode(db, user.barcode, "retrieve", null, T0).ok).toBe(true);
    expect(intents(db, "A02")).toEqual(["take"]);
  });

  it("Ambil again while retrieving queues a take command", () => {
    const { db, user } = setup();
    holdLocker(db, user.id, "A02", "retrieving");
    expect(scanBarcode(db, user.barcode, "retrieve", null, T0).ok).toBe(true);
    expect(intents(db, "A02")).toEqual(["take"]);
  });
});
