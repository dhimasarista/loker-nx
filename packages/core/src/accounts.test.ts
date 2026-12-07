import { describe, expect, it } from "vitest";
import {
  TEMP_PASSWORD_LENGTH,
  adminResetPassword,
  assignLocker,
  changePassword,
  countAdmins,
  createPasswordReset,
  createSession,
  findSessionUser,
  findUserById,
  generateTempPassword,
  hashPassword,
  isPasswordResetUsable,
  listAdminEmails,
  listAudit,
  login,
  newPasswordProblem,
  setUserDisabled,
  updatePasswordHash,
  type Database,
  type User,
} from "./index.js";
import { addUser, at, freshDb, T0 } from "./test-helpers.js";

async function withPassword(
  db: Database,
  email: string,
  password: string,
  role: "user" | "admin" = "user",
) {
  const user = addUser(db, email, role);
  updatePasswordHash(db, user.id, await hashPassword(password));
  return user;
}

function signIn(db: Database, email: string, password: string, now = T0) {
  return login(db, { email, password }, now);
}

describe("password rules", () => {
  it("checks length bounds", () => {
    expect(newPasswordProblem("1234567")).toContain("minimal");
    expect(newPasswordProblem("x".repeat(129))).toContain("maksimal");
    expect(newPasswordProblem("cukup-panjang")).toBeNull();
  });

  it("generates unambiguous temporary passwords", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) {
      const pw = generateTempPassword();
      expect(pw).toHaveLength(TEMP_PASSWORD_LENGTH);
      expect(pw).not.toMatch(/[01lIO]/);
      seen.add(pw);
    }
    expect(seen.size).toBe(50);
  });
});

describe("changePassword", () => {
  it("changes it, keeps this session and ends the others", async () => {
    const db = freshDb(1);
    const budi = await withPassword(db, "budi@x.id", "lama-12345");
    const here = createSession(db, budi.id, T0);
    const phone = createSession(db, budi.id, T0);
    const result = await changePassword(
      db,
      {
        userId: budi.id,
        currentPassword: "lama-12345",
        newPassword: "baru-12345",
        keepToken: here.token,
      },
      at(1000),
    );
    expect(result).toEqual({ ok: true, value: { signedOut: 1 } });
    expect(findSessionUser(db, here.token, at(1000))?.id).toBe(budi.id);
    expect(findSessionUser(db, phone.token, at(1000))).toBeNull();
    expect((await signIn(db, "budi@x.id", "baru-12345")).ok).toBe(true);
    expect(listAudit(db, 5).map((e) => e.action)).toContain("password_change");
  });

  it("refuses a wrong current password, a weak or unchanged one", async () => {
    const db = freshDb(1);
    const budi = await withPassword(db, "budi@x.id", "lama-12345");
    const base = { userId: budi.id, keepToken: "t" };
    expect(
      await changePassword(
        db,
        { ...base, currentPassword: "salah-123", newPassword: "baru-12345" },
        T0,
      ),
    ).toMatchObject({ ok: false, code: "forbidden" });
    expect(listAudit(db, 1)[0]).toMatchObject({
      action: "password_change",
      result: "denied",
    });
    expect(
      await changePassword(
        db,
        { ...base, currentPassword: "lama-12345", newPassword: "pendek" },
        T0,
      ),
    ).toMatchObject({ code: "validation_failed" });
    expect(
      await changePassword(
        db,
        { ...base, currentPassword: "lama-12345", newPassword: "lama-12345" },
        T0,
      ),
    ).toMatchObject({ code: "validation_failed" });
    expect(
      await changePassword(
        db,
        {
          ...base,
          userId: "missing",
          currentPassword: "x",
          newPassword: "baru-12345",
        },
        T0,
      ),
    ).toMatchObject({ code: "unauthorized" });
  });
});

describe("adminResetPassword", () => {
  it("issues a working temp password that must be changed, and signs the user out", async () => {
    const db = freshDb(1);
    const admin = addUser(db, "admin@x.id", "admin");
    const budi = await withPassword(db, "budi@x.id", "lama-12345");
    const session = createSession(db, budi.id, T0);
    const link = createPasswordReset(db, "budi@x.id", T0)!;

    const result = await adminResetPassword(db, admin, budi.id, at(1000));
    if (!result.ok) throw new Error(result.message);
    expect(result.value.email).toBe("budi@x.id");
    expect(findSessionUser(db, session.token, at(1000))).toBeNull();
    expect(isPasswordResetUsable(db, link.token, at(1000))).toBe(false);
    expect((await signIn(db, "budi@x.id", "lama-12345")).ok).toBe(false);

    const signedIn = await signIn(db, "budi@x.id", result.value.tempPassword);
    if (!signedIn.ok) throw new Error(signedIn.message);
    expect(signedIn.value.user.mustChangePassword).toBe(true);

    await changePassword(
      db,
      {
        userId: budi.id,
        currentPassword: result.value.tempPassword,
        newPassword: "punyaku-123",
        keepToken: signedIn.value.session.token,
      },
      at(2000),
    );
    expect(findUserById(db, budi.id)?.mustChangePassword).toBe(false);
    expect(listAudit(db, 10).map((e) => e.action)).toContain(
      "admin_password_reset",
    );
  });

  it("is admin-only, not for yourself, and needs a real user", async () => {
    const db = freshDb(1);
    const admin = addUser(db, "admin@x.id", "admin");
    const budi = addUser(db, "budi@x.id");
    expect(await adminResetPassword(db, budi, admin.id, T0)).toMatchObject({
      code: "forbidden",
    });
    expect(await adminResetPassword(db, admin, admin.id, T0)).toMatchObject({
      code: "conflict",
    });
    expect(await adminResetPassword(db, admin, "missing", T0)).toMatchObject({
      code: "not_found",
    });
  });
});

describe("setUserDisabled", () => {
  async function setup() {
    const db = freshDb(2);
    const admin = await withPassword(db, "admin@x.id", "admin-12345", "admin");
    const budi = await withPassword(db, "budi@x.id", "budi-12345");
    return { db, admin, budi };
  }

  it("blocks sign-in, ends sessions, and hides the account from resets", async () => {
    const { db, admin, budi } = await setup();
    const session = createSession(db, budi.id, T0);
    const result = setUserDisabled(db, admin, budi.id, true, at(1000));
    expect(result).toMatchObject({
      ok: true,
      value: { disabledAt: at(1000).toISOString() },
    });
    expect(findSessionUser(db, session.token, at(1000))).toBeNull();
    expect(await signIn(db, "budi@x.id", "budi-12345")).toMatchObject({
      ok: false,
      code: "forbidden",
      message: "Akun dinonaktifkan. Hubungi admin.",
    });
    expect(await signIn(db, "budi@x.id", "salah-12345")).toMatchObject({
      code: "unauthorized",
    });
    expect(createPasswordReset(db, "budi@x.id", T0)).toBeNull();
    expect(listAudit(db, 20).map((e) => e.action)).toContain("user_disable");
  });

  it("re-enables, and treats a repeat as a no-op", async () => {
    const { db, admin, budi } = await setup();
    setUserDisabled(db, admin, budi.id, true, T0);
    expect(setUserDisabled(db, admin, budi.id, false, at(1))).toMatchObject({
      ok: true,
      value: { disabledAt: null },
    });
    expect((await signIn(db, "budi@x.id", "budi-12345")).ok).toBe(true);
    const before = listAudit(db, 100).length;
    expect(setUserDisabled(db, admin, budi.id, false, at(2)).ok).toBe(true);
    expect(listAudit(db, 100)).toHaveLength(before);
  });

  it("refuses yourself, the last active admin, a locker holder and non-admins", async () => {
    const { db, admin, budi } = await setup();
    expect(setUserDisabled(db, admin, admin.id, true, T0)).toMatchObject({
      code: "conflict",
    });
    const other: User = addUser(db, "admin2@x.id", "admin");
    expect(setUserDisabled(db, other, admin.id, true, T0).ok).toBe(true);
    expect(countAdmins(db)).toBe(1);
    expect(listAdminEmails(db)).toEqual(["admin2@x.id"]);
    const third = addUser(db, "admin3@x.id", "admin");
    setUserDisabled(db, third, other.id, true, T0);
    expect(setUserDisabled(db, admin, third.id, true, T0)).toMatchObject({
      code: "conflict",
      message: "Admin aktif terakhir tidak bisa dinonaktifkan",
    });

    assignLocker(
      db,
      { userId: budi.id, lockerId: "A01", days: 1, actor: budi.id },
      T0,
    );
    expect(setUserDisabled(db, third, budi.id, true, T0)).toMatchObject({
      code: "conflict",
      message: "Masih memakai Loker A01, lepas lokernya dulu",
    });
    expect(setUserDisabled(db, budi, third.id, true, T0)).toMatchObject({
      code: "forbidden",
    });
    expect(setUserDisabled(db, third, "missing", true, T0)).toMatchObject({
      code: "not_found",
    });
  });
});
