import { describe, expect, it } from "vitest";
import {
  assignmentSchema,
  canTransition,
  commandSchema,
  eventSchema,
  isCommandExpired,
  lockerIdSchema,
  lockerSchema,
} from "./index.js";

const T0 = "2026-12-05T10:00:00.000Z";
const T1 = "2026-12-05T10:00:30.000Z";

const validCommand = {
  id: "0f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b",
  type: "unlock",
  lockerId: "A01",
  requestedBy: "user-1",
  status: "pending",
  error: null,
  createdAt: T0,
  expiresAt: T1,
};

describe("lockerSchema", () => {
  it("accepts a locker with a PLC address", () => {
    const locker = lockerSchema.parse({
      id: "A01",
      label: "Loker A01",
      plcAddress: { coil: 0, doorInput: 0 },
      status: "available",
    });
    expect(locker.plcAddress.coil).toBe(0);
  });

  it("rejects a negative coil address", () => {
    const result = lockerSchema.safeParse({
      id: "A01",
      label: "Loker A01",
      plcAddress: { coil: -1, doorInput: 0 },
      status: "available",
    });
    expect(result.success).toBe(false);
  });

  it("rejects an unknown status", () => {
    const result = lockerSchema.safeParse({
      id: "A01",
      label: "Loker A01",
      plcAddress: { coil: 0, doorInput: 0 },
      status: "broken",
    });
    expect(result.success).toBe(false);
  });
});

describe("assignmentSchema", () => {
  const base = {
    id: "as-1",
    lockerId: "A01",
    userId: "user-1",
    startsAt: T0,
    status: "active",
    phase: "stored",
    releasedAt: null,
  };

  it("accepts an active assignment with a phase", () => {
    expect(assignmentSchema.safeParse(base).success).toBe(true);
  });

  it("accepts a released assignment with its end", () => {
    const result = assignmentSchema.safeParse({
      ...base,
      status: "released",
      releasedAt: T1,
    });
    expect(result.success).toBe(true);
  });

  it("rejects an unknown phase", () => {
    const result = assignmentSchema.safeParse({ ...base, phase: "booked" });
    expect(result.success).toBe(false);
  });
});

describe("commandSchema", () => {
  it("accepts a pending unlock command", () => {
    expect(commandSchema.safeParse(validCommand).success).toBe(true);
  });

  it("rejects a command that expires before it is created", () => {
    const result = commandSchema.safeParse({
      ...validCommand,
      expiresAt: "2026-12-05T09:59:59.000Z",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a non-uuid id", () => {
    const result = commandSchema.safeParse({ ...validCommand, id: "cmd-1" });
    expect(result.success).toBe(false);
  });

  it("rejects a timestamp without a timezone offset", () => {
    const result = commandSchema.safeParse({
      ...validCommand,
      createdAt: "2026-12-05T10:00:00",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a non-UTC offset so SQL string order stays correct", () => {
    const result = commandSchema.safeParse({
      ...validCommand,
      createdAt: "2026-12-05T17:00:00.000+07:00",
    });
    expect(result.success).toBe(false);
  });

  it("rejects timestamps without millisecond precision", () => {
    const result = commandSchema.safeParse({
      ...validCommand,
      createdAt: "2026-12-05T10:00:00Z",
    });
    expect(result.success).toBe(false);
  });

  it("requires an error message on a failed command", () => {
    const result = commandSchema.safeParse({
      ...validCommand,
      status: "failed",
      error: null,
    });
    expect(result.success).toBe(false);
  });

  it("accepts a failed command with an error", () => {
    const result = commandSchema.safeParse({
      ...validCommand,
      status: "failed",
      error: "door_stuck",
    });
    expect(result.success).toBe(true);
  });

  it("rejects an error message on a command that did not fail", () => {
    const result = commandSchema.safeParse({
      ...validCommand,
      status: "done",
      error: "leftover",
    });
    expect(result.success).toBe(false);
  });
});

describe("lockerIdSchema", () => {
  it.each(["A01", "lt-2_b"])("accepts %s", (id) => {
    expect(lockerIdSchema.safeParse(id).success).toBe(true);
  });

  it.each(["../x", "A 01", "A01\n", ""])("rejects %j", (id) => {
    expect(lockerIdSchema.safeParse(id).success).toBe(false);
  });
});

describe("canTransition", () => {
  it("returns false for a value that is not a status", () => {
    expect(canTransition("constructor" as never, "sent")).toBe(false);
  });

  it.each([
    ["pending", "sent"],
    ["pending", "expired"],
    ["sent", "done"],
    ["sent", "failed"],
  ] as const)("allows %s -> %s", (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it.each([
    ["pending", "done"],
    ["sent", "pending"],
    ["done", "failed"],
    ["failed", "sent"],
    ["expired", "sent"],
  ] as const)("forbids %s -> %s", (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });
});

describe("isCommandExpired", () => {
  const command = commandSchema.parse(validCommand);

  it("is not expired before expiresAt", () => {
    expect(
      isCommandExpired(command, new Date("2026-12-05T10:00:29.999Z")),
    ).toBe(false);
  });

  it("is expired at expiresAt", () => {
    expect(isCommandExpired(command, new Date(T1))).toBe(true);
  });

  it("treats an unparseable expiresAt as expired (fail closed)", () => {
    expect(isCommandExpired({ expiresAt: "garbage" }, new Date(T0))).toBe(true);
  });
});

describe("eventSchema", () => {
  it("accepts a door_open event", () => {
    const event = eventSchema.parse({
      id: 1,
      lockerId: "A01",
      kind: "door_open",
      payload: null,
      createdAt: T0,
    });
    expect(event.kind).toBe("door_open");
  });

  it("accepts plc_offline without a locker", () => {
    const result = eventSchema.safeParse({
      id: 2,
      lockerId: null,
      kind: "plc_offline",
      payload: { reason: "timeout" },
      createdAt: T0,
    });
    expect(result.success).toBe(true);
  });

  it("rejects a door event without a locker", () => {
    const result = eventSchema.safeParse({
      id: 3,
      lockerId: null,
      kind: "door_closed",
      payload: null,
      createdAt: T0,
    });
    expect(result.success).toBe(false);
  });

  it("rejects a non-positive id", () => {
    const result = eventSchema.safeParse({
      id: 0,
      lockerId: "A01",
      kind: "door_open",
      payload: null,
      createdAt: T0,
    });
    expect(result.success).toBe(false);
  });
});
