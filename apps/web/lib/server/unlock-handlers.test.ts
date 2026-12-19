import { unlockResponseSchema } from "@loker/contracts";
import {
  COMMAND_TTL_MS,
  assignLocker,
  savePresenceSettings,
  getCommand,
  type Database,
} from "@loker/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BASE_URL,
  addUser,
  plcUp,
  makeRequest,
  geoToken,
  sessionCookie,
  useMemoryDb,
  type TestUser,
} from "@/test/helpers";
import { setDb } from "./db";
import { GEO_COOKIE } from "./presence";
import { PRESENCE_MESSAGE } from "./presence-policy";
import { handleGetCommand, handleUnlock } from "./unlock-handlers";

const ORIGIN = { origin: BASE_URL };

function unlockRequest(
  user: TestUser | null,
  options: { geo?: string; headers?: Record<string, string> } = {},
) {
  const cookies = {
    ...(user ? sessionCookie(user.token) : {}),
    ...(options.geo === undefined ? {} : { [GEO_COOKIE]: options.geo }),
  };
  return makeRequest("/api/lockers/A01/unlock", {
    method: "POST",
    cookies,
    headers: options.headers ?? ORIGIN,
  });
}

function book(db: Database, user: TestUser, lockerId = "A01") {
  const result = assignLocker(
    db,
    { userId: user.user.id, actor: user.user.id, lockerId, days: 1 },
    new Date(),
  );
  if (!result.ok) throw new Error(result.message);
}

describe("POST /api/lockers/{id}/unlock", () => {
  let db: Database;
  let owner: TestUser;

  beforeEach(() => {
    db = useMemoryDb();
    owner = addUser(db, "owner@contoh.com");
    book(db, owner);
    plcUp(db);
  });
  afterEach(() => setDb(undefined));

  it("rejects a request without a session", async () => {
    const response = handleUnlock(unlockRequest(null), "A01");
    expect(response.status).toBe(401);
    expect((await response.json()).error.code).toBe("unauthorized");
  });

  it("rejects a cross-origin request", () => {
    const evil = unlockRequest(owner, {
      headers: { origin: "http://evil.example" },
    });
    expect(handleUnlock(evil, "A01").status).toBe(403);
  });

  it("rejects a request with no Origin header", () => {
    const response = handleUnlock(unlockRequest(owner, { headers: {} }), "A01");
    expect(response.status).toBe(403);
  });

  describe("with the GPS check on", () => {
    beforeEach(() => {
      const saved = savePresenceSettings(
        db,
        {
          network: { enabled: false, cidrs: [] },
          gps: { enabled: true, lat: 1.1, lon: 104, radiusM: 100 },
        },
        "admin",
        new Date(),
      );
      if (!saved.ok) throw new Error(saved.message);
    });

    it("asks for the location when no geo cookie is present", async () => {
      const response = handleUnlock(unlockRequest(owner), "A01");
      expect(response.status).toBe(403);
      expect((await response.json()).error.message).toBe(PRESENCE_MESSAGE.gps);
    });

    it("rejects an expired geo cookie", () => {
      const stale = geoToken(new Date(Date.now() - 6 * 60 * 1000));
      const response = handleUnlock(
        unlockRequest(owner, { geo: stale }),
        "A01",
      );
      expect(response.status).toBe(403);
    });

    it("accepts a fresh geo cookie", () => {
      const response = handleUnlock(
        unlockRequest(owner, { geo: geoToken() }),
        "A01",
      );
      expect(response.status).toBe(202);
    });
  });

  it("refuses a user who does not own the locker", async () => {
    const other = addUser(db, "other@contoh.com");
    const response = handleUnlock(unlockRequest(other), "A01");
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden");
  });

  it("rejects a malformed locker id", () => {
    expect(handleUnlock(unlockRequest(owner), "A 01").status).toBe(400);
  });

  it("reports device_offline when the PLC loop is silent", () => {
    const fresh = useMemoryDb();
    const user = addUser(fresh, "u@contoh.com");
    book(fresh, user);
    expect(handleUnlock(unlockRequest(user), "A01").status).toBe(503);
  });

  it("writes a pending command and answers 202", async () => {
    const response = handleUnlock(unlockRequest(owner), "A01");
    expect(response.status).toBe(202);
    const body = unlockResponseSchema.parse(await response.json());
    expect(body.status).toBe("pending");
    expect(getCommand(db, body.commandId)?.lockerId).toBe("A01");
  });

  it("rate limits repeated unlocks per user", () => {
    const statuses = Array.from(
      { length: 7 },
      () => handleUnlock(unlockRequest(owner), "A01").status,
    );
    expect(statuses.slice(0, 6).every((s) => s === 202)).toBe(true);
    expect(statuses[6]).toBe(429);
  });
});

describe("GET /api/commands/{id}", () => {
  let db: Database;
  let owner: TestUser;
  let commandId: string;

  beforeEach(async () => {
    db = useMemoryDb();
    owner = addUser(db, "owner@contoh.com");
    book(db, owner);
    plcUp(db);
    const response = handleUnlock(unlockRequest(owner), "A01");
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

  it("returns the owner's command without requestedBy", async () => {
    const response = get(owner);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ id: commandId, lockerId: "A01" });
    expect(body.requestedBy).toBeUndefined();
  });

  it("hides another user's command", () => {
    expect(get(addUser(db, "x@contoh.com")).status).toBe(404);
  });

  it("lets an admin see every command", () => {
    expect(get(addUser(db, "admin@contoh.com", "admin")).status).toBe(200);
  });

  it("answers 404 for an unknown id", () => {
    expect(get(owner, "00000000-0000-4000-8000-000000000000").status).toBe(404);
  });

  it("reports a stale pending command as expired", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + COMMAND_TTL_MS + 1000);
      expect((await get(owner).json()).status).toBe("expired");
    } finally {
      vi.useRealTimers();
    }
  });
});
