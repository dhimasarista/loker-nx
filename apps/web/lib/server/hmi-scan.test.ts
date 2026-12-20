import {
  RATE_LIMITS,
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
  MAX_SCAN_LENGTH,
  firstName,
  hintFor,
  hmiScan,
  parseScanInput,
} from "./hmi-scan";

const NOW = new Date("2026-12-20T09:00:00Z");

function setup(lockers = 3): { db: Database; user: User } {
  const db = openDatabase(":memory:");
  seedLockers(db, lockers, NOW);
  recordHeartbeat(db, true, NOW);
  const created = createUser(
    db,
    {
      email: "budi@example.test",
      name: "Budi Santoso Wijaya",
      passwordHash: "x",
      role: "user",
    },
    NOW,
  );
  if (!created.ok) throw new Error(created.message);
  return { db, user: created.value };
}

describe("parseScanInput", () => {
  it("accepts a store scan with a locker and trims the code", () => {
    expect(
      parseScanInput({ code: " LKABC \n", intent: "store", lockerId: "A01" }),
    ).toEqual({ code: "LKABC", intent: "store", lockerId: "A01" });
  });

  it("drops the locker for Ambil", () => {
    expect(
      parseScanInput({ code: "LK1", intent: "retrieve", lockerId: "A01" }),
    ).toEqual({ code: "LK1", intent: "retrieve", lockerId: null });
  });

  it("rejects bad shapes", () => {
    const bad = [
      { code: 5, intent: "store", lockerId: null },
      { code: "   ", intent: "store", lockerId: null },
      {
        code: "x".repeat(MAX_SCAN_LENGTH + 1),
        intent: "store",
        lockerId: null,
      },
      { code: "LK1", intent: "steal", lockerId: null },
      { code: "LK1", intent: "store", lockerId: 3 },
      { code: "LK1", intent: "store", lockerId: "" },
      { code: "LK1", intent: "store", lockerId: "x".repeat(33) },
    ];
    for (const input of bad) expect(parseScanInput(input)).toBeNull();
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

describe("firstName", () => {
  it("keeps the first word only", () => {
    expect(firstName("  Budi Santoso ")).toBe("Budi");
    expect(firstName("")).toBe("");
  });
});

describe("hmiScan", () => {
  it("assigns the chosen locker and shows only the first name", () => {
    const { db, user } = setup();
    const reply = hmiScan(
      db,
      "10.0.0.5",
      { code: user.barcode, intent: "store", lockerId: "A02" },
      NOW,
    );
    expect(reply).toEqual({
      ok: true,
      outcome: {
        action: "assign",
        firstName: "Budi",
        lockerLabel: "Loker A02",
      },
    });
    expect(JSON.stringify(reply)).not.toContain("budi@");
    expect(JSON.stringify(reply)).not.toContain(user.barcode);
  });

  it("retrieves the user's locker", () => {
    const { db, user } = setup();
    hmiScan(
      db,
      "ip",
      { code: user.barcode, intent: "store", lockerId: "A01" },
      NOW,
    );
    const reply = hmiScan(
      db,
      "ip",
      { code: user.barcode, intent: "retrieve", lockerId: null },
      NOW,
    );
    expect(reply).toMatchObject({ ok: true, outcome: { action: "retrieve" } });
  });

  it("routes a taken locker as kind taken", () => {
    const { db, user } = setup();
    const other = createUser(
      db,
      {
        email: "sari@example.test",
        name: "Sari",
        passwordHash: "x",
        role: "user",
      },
      NOW,
    );
    if (!other.ok) throw new Error(other.message);
    hmiScan(
      db,
      "ip",
      { code: other.value.barcode, intent: "store", lockerId: "A01" },
      NOW,
    );
    const reply = hmiScan(
      db,
      "ip",
      { code: user.barcode, intent: "store", lockerId: "A01" },
      NOW,
    );
    expect(reply).toEqual({
      ok: false,
      kind: "taken",
      message: SCAN_MESSAGES.taken,
      hint: null,
    });
  });

  it("answers an unknown barcode generically with a next step", () => {
    const { db } = setup();
    const reply = hmiScan(
      db,
      "ip",
      { code: "LKZZZZZZZZZZ", intent: "retrieve", lockerId: null },
      NOW,
    );
    expect(reply).toMatchObject({
      ok: false,
      kind: "error",
      message: SCAN_MESSAGES.unknown,
    });
    expect(reply.ok === false && reply.hint).toBeTruthy();
  });

  it("refuses junk input without calling core", () => {
    const { db } = setup();
    const reply = hmiScan(
      db,
      "ip",
      { code: "", intent: "store", lockerId: null },
      NOW,
    );
    expect(reply).toMatchObject({
      ok: false,
      message: "Barcode tidak terbaca",
    });
  });

  it("limits scans per IP", () => {
    const { db } = setup();
    const input = { code: "LKZZZZZZZZZZ", intent: "retrieve", lockerId: null };
    for (let i = 0; i < RATE_LIMITS.scan.limit; i++) {
      hmiScan(db, "1.2.3.4", { ...input, code: `X${i}` }, NOW);
    }
    expect(hmiScan(db, "1.2.3.4", input, NOW)).toMatchObject({
      ok: false,
      message: SCAN_MESSAGES.tooMany,
    });
    // Another device is not affected.
    expect(hmiScan(db, "5.6.7.8", input, NOW)).toMatchObject({
      message: SCAN_MESSAGES.unknown,
    });
  });
});
