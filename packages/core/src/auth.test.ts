import { describe, expect, it } from "vitest";
import {
  createSession,
  deleteSession,
  ensureAdmin,
  findSessionUser,
  hashPassword,
  hitRateLimit,
  listAudit,
  listUsers,
  login,
  purgeExpiredSessions,
  register,
  SESSION_TTL_MS,
  setUserRole,
  verifyPassword,
} from "./index.js";
import { addUser, at, freshDb, T0 } from "./test-helpers.js";

const alice = {
  name: "Alice",
  email: " Alice@Example.com ",
  password: "rahasia123",
};

describe("password hashing", () => {
  it("verifies the right password and rejects a wrong one", async () => {
    const hash = await hashPassword("rahasia123");
    expect(hash.startsWith("scrypt$32768$8$1$")).toBe(true);
    expect(await verifyPassword("rahasia123", hash)).toBe(true);
    expect(await verifyPassword("rahasia124", hash)).toBe(false);
  });

  it.each(["", "bcrypt$x", "scrypt$1$8$1$a$b", "scrypt$32768$8$1$$"])(
    "rejects a malformed stored hash %j",
    async (stored) => {
      expect(await verifyPassword("anything", stored)).toBe(false);
    },
  );
});

describe("register and login", () => {
  it("registers a normalised user with a session", async () => {
    const db = freshDb();
    const result = await register(db, alice, T0);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.user).toMatchObject({
      email: "alice@example.com",
      role: "user",
    });
    expect(findSessionUser(db, result.value.session.token, T0)?.id).toBe(
      result.value.user.id,
    );
  });

  it("refuses a duplicate email and invalid input", async () => {
    const db = freshDb();
    await register(db, alice, T0);
    expect(await register(db, alice, T0)).toMatchObject({ code: "conflict" });
    expect(
      await register(db, { ...alice, email: "b@x.io", password: "short" }, T0),
    ).toMatchObject({ code: "validation_failed", message: /Password/ });
    expect(await register(db, { email: "nope" }, T0)).toMatchObject({
      code: "validation_failed",
    });
  });

  it("logs in with the right password only, auditing both", async () => {
    const db = freshDb();
    await register(db, alice, T0);
    const good = await login(
      db,
      { email: "alice@example.com", password: "rahasia123" },
      T0,
    );
    expect(good.ok).toBe(true);
    expect(
      await login(db, { email: "alice@example.com", password: "salah" }, T0),
    ).toMatchObject({ code: "unauthorized" });
    expect(
      await login(db, { email: "ghost@example.com", password: "x" }, T0),
    ).toMatchObject({ code: "unauthorized" });
    expect(await login(db, { email: "bad" }, T0)).toMatchObject({
      code: "validation_failed",
    });
    const actions = listAudit(db).map((a) => `${a.action}:${a.result}`);
    expect(actions).toContain("login:ok");
    expect(actions.filter((a) => a === "login:denied")).toHaveLength(2);
  });

  it("bootstraps an admin idempotently and promotes an existing user", async () => {
    const db = freshDb();
    const admin = {
      email: "Admin@Loker.local",
      name: "Admin",
      password: "admin12345",
    };
    const first = await ensureAdmin(db, admin, T0);
    const again = await ensureAdmin(db, admin, T0);
    expect(first.ok && again.ok && first.value.id === again.value.id).toBe(
      true,
    );
    expect(listUsers(db)).toHaveLength(1);

    addUser(db, "bob@x.io");
    const promoted = await ensureAdmin(db, { ...admin, email: "bob@x.io" }, T0);
    expect(promoted).toMatchObject({ ok: true, value: { role: "admin" } });
    expect(
      await ensureAdmin(db, { email: "c@x.io", name: "", password: "x" }, T0),
    ).toMatchObject({ code: "validation_failed" });
  });
});

describe("sessions", () => {
  it("expires after the TTL and can be deleted", () => {
    const db = freshDb();
    const user = addUser(db, "a@x.io");
    const s1 = createSession(db, user.id, T0);
    expect(
      findSessionUser(db, s1.token, at(SESSION_TTL_MS - 1)),
    ).not.toBeNull();
    expect(findSessionUser(db, s1.token, at(SESSION_TTL_MS))).toBeNull();
    expect(findSessionUser(db, s1.token, T0)).toBeNull();

    const s2 = createSession(db, user.id, T0);
    deleteSession(db, s2.token);
    expect(findSessionUser(db, s2.token, T0)).toBeNull();
    expect(findSessionUser(db, "unknown", T0)).toBeNull();

    createSession(db, user.id, T0);
    expect(purgeExpiredSessions(db, at(SESSION_TTL_MS))).toBe(1);
  });
});

describe("roles", () => {
  it("never demotes the last admin", () => {
    const db = freshDb();
    const admin = addUser(db, "admin@x.io", "admin");
    const user = addUser(db, "u@x.io");
    expect(setUserRole(db, admin.id, "user")).toMatchObject({
      code: "conflict",
    });
    expect(setUserRole(db, user.id, "admin")).toMatchObject({ ok: true });
    expect(setUserRole(db, admin.id, "user")).toMatchObject({ ok: true });
    expect(setUserRole(db, "missing", "admin")).toMatchObject({
      code: "not_found",
    });
  });
});

describe("rate limit", () => {
  it("allows up to the limit per window, then reports retry time", () => {
    const db = freshDb();
    const rule = { limit: 2, windowMs: 1000 };
    expect(hitRateLimit(db, "k", rule, T0).allowed).toBe(true);
    expect(hitRateLimit(db, "k", rule, at(10)).allowed).toBe(true);
    expect(hitRateLimit(db, "k", rule, at(400))).toEqual({
      allowed: false,
      retryAfterMs: 600,
    });
    expect(hitRateLimit(db, "other", rule, at(400)).allowed).toBe(true);
    expect(hitRateLimit(db, "k", rule, at(1000)).allowed).toBe(true);
  });
});
