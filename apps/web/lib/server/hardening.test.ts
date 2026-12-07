import {
  RATE_LIMITS,
  appendEvent,
  assignLocker,
  createSession,
  ensureAdmin,
  hitRateLimit,
  updatePasswordHash,
  type Database,
  type RateLimitRule,
} from "@loker/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BASE_URL,
  addUser,
  gatewayUp,
  makeRequest,
  presenceToken,
  sessionCookie,
  useMemoryDb,
} from "@/test/helpers";
import { performLogin } from "./auth-service";
import { setDb } from "./db";
import { getEnv, placeholderSecrets } from "./env";
import { handleCreateIo } from "./io-handlers";
import { PRESENCE_COOKIE } from "./presence";
import { SESSION_COOKIE } from "./session";
import {
  MAX_STREAMS_PER_CLIENT,
  MAX_STREAMS_TOTAL,
  acquireStream,
  createEventStream,
  eventStreamResponse,
  redactEvent,
} from "./sse";
import { handleUnlock } from "./unlock-handlers";

const SECRET = "x".repeat(40);
const PASSWORD = "rahasia-123";

describe("login rate limits", () => {
  let db: Database;
  beforeEach(async () => {
    db = useMemoryDb();
    await ensureAdmin(
      db,
      { email: "admin@contoh.com", name: "Admin", password: PASSWORD },
      new Date(),
    );
  });
  afterEach(() => setDb(undefined));

  // The windows are filled through hitRateLimit directly: thirty real
  // logins would run thirty scrypt hashes and time out on a busy machine.
  function fill(key: string, rule: RateLimitRule, now: Date) {
    for (let i = 0; i < rule.limit; i++) hitRateLimit(db, key, rule, now);
  }

  it("does not let a stranger lock the owner out from another device", async () => {
    const now = new Date();
    fill("login:admin@contoh.com:10.0.0.66", RATE_LIMITS.login, now);
    const stranger = await performLogin(
      db,
      { email: "admin@contoh.com", password: PASSWORD },
      "10.0.0.66",
      now,
    );
    expect(stranger).toMatchObject({ ok: false });
    const owner = await performLogin(
      db,
      { email: "admin@contoh.com", password: PASSWORD },
      "10.0.0.5",
      now,
    );
    expect(owner.ok).toBe(true);
  });

  it("caps one source across rotating emails", async () => {
    const now = new Date();
    fill("login-ip:10.0.0.66", RATE_LIMITS.loginIp, now);
    const next = await performLogin(
      db,
      { email: "admin@contoh.com", password: PASSWORD },
      "10.0.0.66",
      now,
    );
    expect(next).toMatchObject({ ok: false });
  });
});

describe("production secrets", () => {
  const base = {
    NODE_ENV: "production",
    QR_SECRET: SECRET,
    KIOSK_TOKEN: SECRET,
  };

  it("refuses values copied from the example or dev defaults", () => {
    expect(() =>
      getEnv({
        ...base,
        QR_SECRET: "replace-with-at-least-32-random-characters",
      }),
    ).toThrow(/QR_SECRET masih berisi contoh/);
    expect(() =>
      getEnv({
        ...base,
        KIOSK_TOKEN: "dev-only-kiosk-token-not-for-production-01",
      }),
    ).toThrow(/KIOSK_TOKEN/);
    expect(() =>
      getEnv({ ...base, ADMIN_PASSWORD: "replace-me-min-8-chars" }),
    ).toThrow(/ADMIN_PASSWORD/);
    expect(getEnv(base).QR_SECRET).toBe(SECRET);
  });

  it("allows dev placeholders outside production", () => {
    expect(placeholderSecrets({ QR_SECRET: "change-me-0123456789" })).toEqual([
      "QR_SECRET",
    ]);
    expect(() =>
      getEnv({ QR_SECRET: "replace-with-at-least-32-random-characters" }),
    ).not.toThrow();
  });
});

describe("temporary password blocks the APIs", () => {
  let db: Database;
  afterEach(() => setDb(undefined));

  it("refuses unlock and raw io until the password is changed", async () => {
    db = useMemoryDb();
    const admin = addUser(db, "admin@contoh.com", "admin");
    updatePasswordHash(db, admin.user.id, "x", true);
    gatewayUp(db);
    assignLocker(
      db,
      { userId: admin.user.id, lockerId: "A01", days: 1, actor: admin.user.id },
      new Date(),
    );
    const cookies = {
      ...sessionCookie(admin.token),
      [PRESENCE_COOKIE]: presenceToken(),
    };
    const unlock = handleUnlock(
      makeRequest("/api/lockers/A01/unlock", {
        method: "POST",
        cookies,
        headers: { origin: BASE_URL },
      }),
      "A01",
    );
    expect(unlock.status).toBe(403);
    const io = await handleCreateIo(
      makeRequest("/api/system/io", {
        method: "POST",
        cookies,
        headers: { origin: BASE_URL },
        body: JSON.stringify({ kind: "write_coil", address: 0 }),
      }),
    );
    expect(io.status).toBe(403);
  });
});

describe("event streams", () => {
  let db: Database;
  beforeEach(() => {
    db = useMemoryDb();
    gatewayUp(db);
  });
  afterEach(() => setDb(undefined));

  it("caps streams per client and in total, and frees slots", () => {
    const mine = Array.from({ length: MAX_STREAMS_PER_CLIENT }, () =>
      acquireStream("u1"),
    );
    expect(mine.every(Boolean)).toBe(true);
    expect(acquireStream("u1")).toBeNull();
    mine[0]!();
    mine[0]!();
    expect(acquireStream("u1")).not.toBeNull();

    const others: (() => void)[] = [];
    for (let i = 0; others.length < MAX_STREAMS_TOTAL; i++) {
      const slot = acquireStream(`c${i % 50}`);
      if (!slot) break;
      others.push(slot);
    }
    expect(acquireStream("someone-else")).toBeNull();
    for (const release of others) release();
    for (const release of mine) release?.();
  });

  it("answers 429 when a client opens too many streams", () => {
    const held = Array.from({ length: MAX_STREAMS_PER_CLIENT }, () =>
      acquireStream("greedy"),
    );
    const response = eventStreamResponse(makeRequest("/api/events"), {
      client: "greedy",
      mayReplay: false,
      redact: true,
    });
    expect(response.status).toBe(429);
    for (const release of held) release?.();
  });

  it("strips payloads for non-admins and releases on close", async () => {
    appendEvent(
      db,
      {
        lockerId: null,
        kind: "plc_offline",
        payload: { reason: "tcp 10.0.0.5" },
      },
      new Date(),
    );
    expect(
      redactEvent({
        id: 1,
        lockerId: null,
        kind: "plc_offline",
        payload: { reason: "x" },
        createdAt: "t",
      }).payload,
    ).toBeNull();

    let closed = 0;
    const controller = new AbortController();
    const stream = createEventStream({
      db,
      wifiName: "",
      lastEventId: 0,
      signal: controller.signal,
      redact: true,
      onClose: () => closed++,
    });
    const reader = stream.getReader();
    let text = "";
    while (!text.includes("event: door")) {
      const chunk = await reader.read();
      if (chunk.done) break;
      text += new TextDecoder().decode(chunk.value);
    }
    expect(text).toContain('"payload":null');
    expect(text).not.toContain("10.0.0.5");
    reader.releaseLock();
    controller.abort();
    expect(closed).toBe(1);
  });

  it("does not replay history to regular users", () => {
    const user = addUser(db, "budi@contoh.com");
    const session = createSession(db, user.user.id, new Date());
    const response = eventStreamResponse(
      makeRequest("/api/events", {
        cookies: { [SESSION_COOKIE]: session.token },
        headers: { "last-event-id": "0" },
      }),
      { client: user.user.id, mayReplay: false, redact: true },
    );
    expect(response.status).toBe(200);
    void response.body?.cancel();
  });
});
