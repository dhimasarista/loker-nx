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
      { identifier: "alice@example.com", password: "rahasia123" },
      T0,
    );
    expect(good.ok).toBe(true);
    expect(
      await login(
        db,
        { identifier: "alice@example.com", password: "salah" },
        T0,
      ),
    ).toMatchObject({ code: "unauthorized" });
    expect(
      await login(db, { identifier: "ghost@example.com", password: "x" }, T0),
    ).toMatchObject({ code: "unauthorized" });
    expect(await login(db, { identifier: "bad@" }, T0)).toMatchObject({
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

describe("register and login with a NIM", () => {
  const sari = { name: "Sari", nim: " 0021001 ", password: "rahasia123" };

  it("registers a NIM-only account and keeps the leading zeros", async () => {
    const db = freshDb();
    const result = await register(db, sari, T0);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.user).toMatchObject({ nim: "0021001", email: null });
    expect(findSessionUser(db, result.value.session.token, T0)?.nim).toBe(
      "0021001",
    );
  });

  it("registers an account with both and signs in with either", async () => {
    const db = freshDb();
    await register(db, { ...alice, nim: "2021002" }, T0);
    for (const identifier of ["alice@example.com", "2021002"]) {
      const result = await login(
        db,
        { identifier, password: "rahasia123" },
        T0,
      );
      expect(result).toMatchObject({
        ok: true,
        value: { user: { email: "alice@example.com", nim: "2021002" } },
      });
    }
  });

  it("signs in by NIM or by email, never mixing the two accounts", async () => {
    const db = freshDb();
    await register(db, sari, T0);
    await register(db, alice, T0);
    expect(
      await login(db, { identifier: "0021001", password: "rahasia123" }, T0),
    ).toMatchObject({ ok: true, value: { user: { name: "Sari" } } });
    expect(
      await login(
        db,
        { identifier: " ALICE@example.com", password: "rahasia123" },
        T0,
      ),
    ).toMatchObject({ ok: true, value: { user: { name: "Alice" } } });
    // 0021001 is not the same NIM as 21001
    expect(
      await login(db, { identifier: "21001", password: "rahasia123" }, T0),
    ).toMatchObject({ code: "unauthorized" });
  });

  it("answers a wrong password and an unknown NIM the same way, and audits both", async () => {
    const db = freshDb();
    await register(db, sari, T0);
    const wrong = await login(
      db,
      { identifier: "0021001", password: "salah" },
      T0,
    );
    const ghost = await login(
      db,
      { identifier: "9999999", password: "salah" },
      T0,
    );
    expect(wrong).toMatchObject({
      code: "unauthorized",
      message: "NIM/email atau password salah",
    });
    expect(ghost).toEqual(wrong);
    const denied = listAudit(db).filter((a) => a.result === "denied");
    expect(denied).toHaveLength(2);
  });

  it("refuses a duplicate NIM, also across accounts that have an email", async () => {
    const db = freshDb();
    await register(db, sari, T0);
    expect(await register(db, { ...sari, name: "Lain" }, T0)).toMatchObject({
      code: "conflict",
      message: "NIM sudah terdaftar",
    });
    expect(await register(db, { ...alice, nim: "0021001" }, T0)).toMatchObject({
      code: "conflict",
      message: "NIM sudah terdaftar",
    });
    expect(listUsers(db)).toHaveLength(1);
  });

  it("rejects a malformed NIM and a registration with neither", async () => {
    const db = freshDb();
    expect(await register(db, { ...sari, nim: "12ab5" }, T0)).toMatchObject({
      code: "validation_failed",
      message: "NIM tidak valid",
    });
    expect(
      await register(db, { name: "X", password: "rahasia123" }, T0),
    ).toMatchObject({ code: "validation_failed" });
  });

  it("does not let a disabled NIM account in", async () => {
    const db = freshDb();
    const made = await register(db, sari, T0);
    if (!made.ok) throw new Error("setup");
    db.prepare("UPDATE users SET disabled_at = ? WHERE id = ?").run(
      T0.toISOString(),
      made.value.user.id,
    );
    expect(
      await login(db, { identifier: "0021001", password: "rahasia123" }, T0),
    ).toMatchObject({ code: "forbidden" });
  });
});
