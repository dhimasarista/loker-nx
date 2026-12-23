import { describe, expect, it } from "vitest";
import {
  PASSWORD_RESET_TTL_MS,
  createPasswordReset,
  createSession,
  findSessionUser,
  isPasswordResetUsable,
  listAdminEmails,
  listAudit,
  login,
  resetPassword,
} from "./index.js";
import { hashPassword } from "./password.js";
import { addNimUser, addUser, at, freshDb, T0 } from "./test-helpers.js";
import { updatePasswordHash } from "./users.js";

async function withPassword(email: string, password: string) {
  const db = freshDb(1);
  const user = addUser(db, email);
  updatePasswordHash(db, user.id, await hashPassword(password));
  return { db, user };
}

describe("password resets", () => {
  it("issues a token for a known email, case-insensitively", async () => {
    const { db } = await withPassword("budi@example.com", "lama12345");
    const reset = createPasswordReset(db, "  BUDI@example.com ", T0);
    expect(reset).toMatchObject({ email: "budi@example.com", name: "budi" });
    expect(reset?.expiresAt).toBe(at(PASSWORD_RESET_TTL_MS).toISOString());
    expect(isPasswordResetUsable(db, reset!.token, T0)).toBe(true);
    expect(listAudit(db, 1)[0]).toMatchObject({
      action: "password_reset_request",
      result: "ok",
    });
  });

  it("returns null for an unknown email and audits it", () => {
    const db = freshDb(1);
    expect(createPasswordReset(db, "nobody@example.com", T0)).toBeNull();
    expect(listAudit(db, 1)[0]).toMatchObject({
      action: "password_reset_request",
      result: "denied",
      detail: "nobody@example.com",
    });
  });

  it("sends nothing for a NIM-only account, whether asked by NIM or by email", () => {
    const db = freshDb(1);
    addNimUser(db, "2021001");
    expect(createPasswordReset(db, "2021001", T0)).toBeNull();
    expect(createPasswordReset(db, "2021001@x.id", T0)).toBeNull();
    expect(
      db.prepare("SELECT count(*) AS n FROM password_resets").get(),
    ).toEqual({ n: 0 });
  });

  it("leaves NIM-only admins out of the alert recipients", () => {
    const db = freshDb(1);
    addNimUser(db, "2021001", "admin");
    addUser(db, "ops@x.id", "admin");
    expect(listAdminEmails(db)).toEqual(["ops@x.id"]);
  });

  it("sets the new password, burns the token and ends all sessions", async () => {
    const { db, user } = await withPassword("budi@example.com", "lama12345");
    const session = createSession(db, user.id, T0);
    const reset = createPasswordReset(db, "budi@example.com", T0)!;

    const result = await resetPassword(db, reset.token, "baru12345", at(1000));
    expect(result).toEqual({ ok: true, value: { userId: user.id } });
    expect(findSessionUser(db, session.token, at(1000))).toBeNull();
    expect(
      (
        await login(
          db,
          { identifier: "budi@example.com", password: "baru12345" },
          at(2000),
        )
      ).ok,
    ).toBe(true);
    expect(
      await resetPassword(db, reset.token, "lagi12345", at(3000)),
    ).toMatchObject({ ok: false, code: "not_found" });
    expect(listAudit(db, 10).map((e) => e.action)).toContain("password_reset");
  });

  it("voids older tokens when a new one is issued", async () => {
    const { db } = await withPassword("budi@example.com", "lama12345");
    const first = createPasswordReset(db, "budi@example.com", T0)!;
    const second = createPasswordReset(db, "budi@example.com", at(1000))!;
    expect(isPasswordResetUsable(db, first.token, at(2000))).toBe(false);
    expect(isPasswordResetUsable(db, second.token, at(2000))).toBe(true);
  });

  it("refuses expired tokens, unknown tokens and bad passwords", async () => {
    const { db } = await withPassword("budi@example.com", "lama12345");
    const reset = createPasswordReset(db, "budi@example.com", T0)!;
    expect(await resetPassword(db, reset.token, "pendek", T0)).toMatchObject({
      code: "validation_failed",
    });
    expect(
      await resetPassword(db, reset.token, "x".repeat(129), T0),
    ).toMatchObject({ code: "validation_failed" });
    expect(
      await resetPassword(db, "bukan-token", "baru12345", T0),
    ).toMatchObject({ code: "not_found" });
    expect(
      await resetPassword(
        db,
        reset.token,
        "baru12345",
        at(PASSWORD_RESET_TTL_MS),
      ),
    ).toMatchObject({ code: "not_found" });
  });

  it("lets only one of two concurrent submits win", async () => {
    const { db } = await withPassword("budi@example.com", "lama12345");
    const reset = createPasswordReset(db, "budi@example.com", T0)!;
    const [a, b] = await Promise.all([
      resetPassword(db, reset.token, "satu12345", at(1)),
      resetPassword(db, reset.token, "dua123456", at(1)),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
  });
});

describe("listAdminEmails", () => {
  it("lists admins only, oldest first", () => {
    const db = freshDb(1);
    addUser(db, "budi@example.com");
    addUser(db, "admin1@example.com", "admin");
    addUser(db, "admin2@example.com", "admin");
    expect(listAdminEmails(db)).toEqual([
      "admin1@example.com",
      "admin2@example.com",
    ]);
  });
});
