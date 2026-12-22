import {
  RATE_LIMITS,
  applyDoorStates,
  SCAN_MESSAGES,
  createUser,
  openDatabase,
  recordHeartbeat,
  seedLockers,
  type Database,
  type User,
} from "@loker/core";
import { describe, expect, it } from "vitest";
import {
  BAD_INPUT_MESSAGE,
  MAX_SCAN_LENGTH,
  firstName,
  hintFor,
  hmiScan,
  hmiScanBodySchema,
  instructionFor,
} from "./hmi-scan";

const NOW = new Date("2026-12-20T09:00:00Z");

function addUser(db: Database, email: string, name: string): User {
  const created = createUser(
    db,
    { email, name, passwordHash: "x", role: "user" },
    NOW,
  );
  if (!created.ok) throw new Error(created.message);
  return created.value;
}

function setup(lockers = 3): { db: Database; user: User } {
  const db = openDatabase(":memory:");
  seedLockers(db, lockers, NOW);
  recordHeartbeat(db, true, NOW);
  return { db, user: addUser(db, "budi@example.test", "Budi Santoso Wijaya") };
}

const scan = (db: Database, body: unknown, ip = "10.0.0.5") =>
  hmiScan(db, { body, ip }, NOW);

describe("hmiScanBodySchema", () => {
  it("accepts a store scan with a locker and trims the code", () => {
    expect(
      hmiScanBodySchema.parse({
        code: " LKABC \n",
        intent: "store",
        lockerId: "A01",
      }),
    ).toEqual({ code: "LKABC", intent: "store", lockerId: "A01" });
  });

  it("accepts a missing or null locker", () => {
    expect(
      hmiScanBodySchema.safeParse({ code: "x", intent: "retrieve" }).success,
    ).toBe(true);
    expect(
      hmiScanBodySchema.safeParse({
        code: "x",
        intent: "store",
        lockerId: null,
      }).success,
    ).toBe(true);
  });

  it("rejects bad shapes and unknown keys", () => {
    const bad = [
      undefined,
      "LK1",
      { code: 5, intent: "store" },
      { code: "   ", intent: "store" },
      { code: "x".repeat(MAX_SCAN_LENGTH + 1), intent: "store" },
      { code: "LK1", intent: "steal" },
      { code: "LK1", intent: "store", lockerId: 3 },
      { code: "LK1", intent: "store", lockerId: "" },
      { code: "LK1", intent: "store", lockerId: "x".repeat(33) },
      { code: "LK1", intent: "store", extra: true },
    ];
    for (const body of bad) {
      expect(hmiScanBodySchema.safeParse(body).success).toBe(false);
    }
  });
});

describe("hintFor", () => {
  it("adds a next step only where the message lacks one", () => {
    expect(hintFor("not_found", SCAN_MESSAGES.unknown)).toContain("Bantuan");
    expect(hintFor("conflict", SCAN_MESSAGES.full)).toBe("Coba lagi nanti.");
    expect(hintFor("rate_limited", SCAN_MESSAGES.tooMany)).not.toBeNull();
    expect(hintFor("device_offline", SCAN_MESSAGES.offline)).not.toBeNull();
    expect(hintFor("internal", "boom")).not.toBeNull();
    expect(hintFor("not_found", SCAN_MESSAGES.nothingStored)).toBeNull();
    expect(hintFor("conflict", SCAN_MESSAGES.alreadyStored("A01"))).toBeNull();
  });
});

describe("copy helpers", () => {
  it("firstName keeps the first word only", () => {
    expect(firstName("  Budi Santoso ")).toBe("Budi");
    expect(firstName("")).toBe("");
  });

  it("instructionFor says what to do next", () => {
    expect(instructionFor("assign")).toBe("Taruh barangmu, lalu tutup pintu.");
    expect(instructionFor("reopen")).toBe("Taruh barangmu, lalu tutup pintu.");
    expect(instructionFor("retrieve")).toBe(
      "Ambil barangmu, lalu tutup pintu.",
    );
  });
});

describe("hmiScan", () => {
  it("assigns the chosen locker and shows only the first name", () => {
    const { db, user } = setup();
    const reply = scan(db, {
      code: user.barcode,
      intent: "store",
      lockerId: "A02",
    });
    expect(reply).toEqual({
      ok: true,
      outcome: {
        action: "assign",
        firstName: "Budi",
        lockerId: "A02",
        lockerLabel: "LOKER-02",
        instruction: "Taruh barangmu, lalu tutup pintu.",
      },
    });
    expect(JSON.stringify(reply)).not.toContain("budi@");
    expect(JSON.stringify(reply)).not.toContain(user.barcode);
    expect(JSON.stringify(reply)).not.toContain("Santoso");
  });

  it("queues store for Simpan and take for Ambil", () => {
    const { db, user } = setup();
    scan(db, { code: user.barcode, intent: "store", lockerId: "A01" });
    db.prepare("UPDATE commands SET status = 'done'").run();
    scan(db, { code: user.barcode, intent: "retrieve" });
    expect(
      db.prepare("SELECT intent FROM commands ORDER BY rowid").all(),
    ).toEqual([{ intent: "store" }, { intent: "take" }]);
  });

  it("retrieves the user's locker and ignores a locker for Ambil", () => {
    const { db, user } = setup();
    scan(db, { code: user.barcode, intent: "store", lockerId: "A01" });
    const reply = scan(db, {
      code: user.barcode,
      intent: "retrieve",
      lockerId: "A03",
    });
    expect(reply).toMatchObject({
      ok: true,
      outcome: { action: "retrieve", lockerId: "A01" },
    });
  });

  it("marks a taken locker as chooseAgain", () => {
    const { db, user } = setup();
    const other = addUser(db, "sari@example.test", "Sari");
    scan(db, { code: other.barcode, intent: "store", lockerId: "A01" });
    expect(
      scan(db, { code: user.barcode, intent: "store", lockerId: "A01" }),
    ).toEqual({
      ok: false,
      code: "conflict",
      message: SCAN_MESSAGES.taken,
      hint: null,
      chooseAgain: true,
    });
  });

  it("answers an unknown barcode generically with a next step", () => {
    const { db } = setup();
    const reply = scan(db, { code: "LKZZZZZZZZZZ", intent: "retrieve" });
    expect(reply).toMatchObject({
      ok: false,
      code: "not_found",
      message: SCAN_MESSAGES.unknown,
      chooseAgain: false,
    });
    expect(reply.ok === false && reply.hint).toBeTruthy();
  });

  it("refuses junk input as validation_failed", () => {
    const { db } = setup();
    expect(scan(db, { code: "", intent: "store" })).toMatchObject({
      ok: false,
      code: "validation_failed",
      message: BAD_INPUT_MESSAGE,
    });
  });

  it.each(["local", "127.0.0.1", "::1", "192.168.16.40", "10.0.0.5"])(
    "never limits scans from the local address %s, neither per IP nor per code",
    (ip) => {
      const { db, user } = setup();
      for (let i = 0; i < RATE_LIMITS.scan.limit + 20; i++) {
        const reply = scan(db, { code: user.barcode, intent: "retrieve" }, ip);
        expect(reply).not.toMatchObject({ code: "rate_limited" });
      }
      for (let i = 0; i < RATE_LIMITS.scanCode.limit + 20; i++) {
        const reply = scan(
          db,
          { code: "LKZZZZZZZZZZ", intent: "retrieve" },
          ip,
        );
        expect(reply).toMatchObject({ code: "not_found" });
      }
    },
  );

  it("still limits one barcode per minute for a public address", () => {
    const { db } = setup();
    for (let i = 0; i < RATE_LIMITS.scanCode.limit; i++) {
      scan(db, { code: "LKZZZZZZZZZZ", intent: "retrieve" }, `1.2.3.${i}`);
    }
    expect(
      scan(db, { code: "LKZZZZZZZZZZ", intent: "retrieve" }, "1.2.3.99"),
    ).toMatchObject({ ok: false, code: "rate_limited" });
  });

  it("limits scans per IP, junk included, with a retry time", () => {
    const { db } = setup();
    for (let i = 0; i < RATE_LIMITS.scan.limit; i++) {
      scan(db, { code: `X${i}`, intent: "retrieve" }, "1.2.3.4");
    }
    const refused = scan(
      db,
      { code: "LKZZZZZZZZZZ", intent: "retrieve" },
      "1.2.3.4",
    );
    expect(refused).toMatchObject({
      ok: false,
      code: "rate_limited",
      message: SCAN_MESSAGES.tooMany,
    });
    expect(refused.ok === false && refused.retryAfterMs).toBeGreaterThan(0);
    expect(
      scan(db, { code: "LKZZZZZZZZZZ", intent: "retrieve" }, "5.6.7.8"),
    ).toMatchObject({ message: SCAN_MESSAGES.unknown });
  });
});

describe("hmiScan with a door left open", () => {
  it("is refused with door_open, no rate limit hit, until the door is shut", () => {
    const { db, user } = setup();
    applyDoorStates(db, [{ lockerId: "A01", door: "open" }], NOW);
    const later = new Date(NOW.getTime() + 61_000);
    const body = { code: user.barcode, intent: "store" };
    for (let i = 0; i < RATE_LIMITS.scan.limit + 2; i++) {
      const r = hmiScan(db, { body, ip: "10.0.0.5" }, later);
      expect(r).toMatchObject({
        ok: false,
        code: "door_open",
        message: "Ada pintu yang belum tertutup, mohon tutup dulu",
      });
    }
    applyDoorStates(db, [{ lockerId: "A01", door: "closed" }], later);
    const after = new Date(later.getTime() + 4_000);
    recordHeartbeat(db, true, after);
    expect(hmiScan(db, { body, ip: "10.0.0.5" }, after).ok).toBe(true);
  });
});
