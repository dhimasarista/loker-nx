import { unlockResponseSchema } from "@loker/contracts";
import {
  COMMAND_TTL_MS,
  getCommand,
  listAudit,
  setLockerDisabled,
  type Database,
} from "@loker/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BASE_URL,
  addUser,
  makeRequest,
  plcUp,
  sessionCookie,
  useMemoryDb,
  type TestUser,
} from "@/test/helpers";
import { setDb } from "./db";
import { handleGetCommand, handleUnlock } from "./unlock-handlers";

const ORIGIN = { origin: BASE_URL };

function unlockRequest(
  user: TestUser | null,
  headers: Record<string, string> = ORIGIN,
) {
  return makeRequest("/api/lockers/A01/unlock", {
    method: "POST",
    cookies: user ? sessionCookie(user.token) : {},
    headers,
  });
}

describe("POST /api/lockers/{id}/unlock (admin only)", () => {
  let db: Database;
  let admin: TestUser;

  beforeEach(() => {
    db = useMemoryDb();
    admin = addUser(db, "admin@contoh.com", "admin");
    plcUp(db);
  });
  afterEach(() => setDb(undefined));

  it("rejects a request without a session", async () => {
    const response = handleUnlock(unlockRequest(null), "A01");
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("unauthorized");
  });

  it("rejects a cross-origin request", () => {
    const evil = unlockRequest(admin, { origin: "http://evil.example" });
    expect(handleUnlock(evil, "A01").status).toBe(403);
  });

  it("rejects a request with no Origin header", () => {
    expect(handleUnlock(unlockRequest(admin, {}), "A01").status).toBe(403);
  });

  it("refuses a normal user and audits the refusal", async () => {
    const user = addUser(db, "u@contoh.com");
    const response = handleUnlock(unlockRequest(user), "A01");
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden");
    expect(
      listAudit(db, 5).some(
        (e) => e.action === "unlock_request" && e.result === "denied",
      ),
    ).toBe(true);
  });

  it("refuses a disabled locker", () => {
    setLockerDisabled(db, "A01", true, admin.user.id, new Date());
    expect(handleUnlock(unlockRequest(admin), "A01").status).toBe(403);
  });

  it("answers 404 for an unknown locker", () => {
    expect(handleUnlock(unlockRequest(admin), "Z99").status).toBe(404);
  });

  it("rejects a malformed locker id", () => {
    expect(handleUnlock(unlockRequest(admin), "A 01").status).toBe(400);
  });

  it("reports device_offline when the PLC loop is silent", () => {
    const fresh = useMemoryDb();
    const other = addUser(fresh, "admin2@contoh.com", "admin");
    expect(handleUnlock(unlockRequest(other), "A01").status).toBe(503);
  });

  it("writes a pending command and answers 202", async () => {
    const response = handleUnlock(unlockRequest(admin), "A01");
    expect(response.status).toBe(202);
    const body = unlockResponseSchema.parse(await response.json());
    expect(body.status).toBe("pending");
    expect(getCommand(db, body.commandId)?.lockerId).toBe("A01");
    expect(getCommand(db, body.commandId)?.intent).toBe("open");
  });

  it("never rate limits admin unlocks", () => {
    const statuses = Array.from(
      { length: 40 },
      () => handleUnlock(unlockRequest(admin), "A01").status,
    );
    expect(statuses.every((s) => s === 202)).toBe(true);
  });
});

describe("GET /api/commands/{id}", () => {
  let db: Database;
  let admin: TestUser;
  let commandId: string;

  beforeEach(async () => {
    db = useMemoryDb();
    admin = addUser(db, "admin@contoh.com", "admin");
    plcUp(db);
    const response = handleUnlock(unlockRequest(admin), "A01");
    commandId = unlockResponseSchema.parse(await response.json()).commandId;
  });
  afterEach(() => setDb(undefined));

  const get = (user: TestUser | null, id = commandId) =>
    handleGetCommand(
      makeRequest(`/api/commands/${id}`, {
        cookies: user ? sessionCookie(user.token) : {},
      }),
      id,
    );

  it("requires a session", () => {
    expect(get(null).status).toBe(401);
  });

  it("returns the command without requestedBy", async () => {
    const response = get(admin);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ id: commandId, lockerId: "A01" });
    expect(body.requestedBy).toBeUndefined();
  });

  it("hides the command from a normal user", () => {
    expect(get(addUser(db, "x@contoh.com")).status).toBe(404);
  });

  it("lets another admin see it", () => {
    expect(get(addUser(db, "admin2@contoh.com", "admin")).status).toBe(200);
  });

  it("answers 404 for an unknown id", () => {
    expect(get(admin, "00000000-0000-4000-8000-000000000000").status).toBe(404);
  });

  it("reports a stale pending command as expired", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + COMMAND_TTL_MS + 1000);
      expect((await get(admin).json()).status).toBe("expired");
    } finally {
      vi.useRealTimers();
    }
  });
});
