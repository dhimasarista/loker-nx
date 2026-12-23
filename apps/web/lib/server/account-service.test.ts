import {
  createSession,
  findSessionUser,
  findUserById,
  hashPassword,
  login,
  updatePasswordHash,
  type Database,
} from "@loker/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { addUser, useMemoryDb, type TestUser } from "@/test/helpers";
import {
  performAdminResetPassword,
  performChangePassword,
  performSetUserDisabled,
} from "./account-service";
import { setDb } from "./db";

describe("account service", () => {
  let db: Database;
  let admin: TestUser;
  let budi: TestUser;

  beforeEach(async () => {
    db = useMemoryDb();
    admin = addUser(db, "admin@contoh.com", "admin");
    budi = addUser(db, "budi@contoh.com");
    updatePasswordHash(db, budi.user.id, await hashPassword("lama-12345"));
  });
  afterEach(() => setDb(undefined));

  it("changes the password and reports signed-out devices", async () => {
    const other = createSession(db, budi.user.id, new Date());
    const state = await performChangePassword(
      db,
      budi.user,
      budi.token,
      {
        currentPassword: "lama-12345",
        newPassword: "baru-12345",
        confirm: "baru-12345",
      },
      new Date(),
    );
    expect(state).toEqual({
      status: "ok",
      message: "Password diganti. 1 perangkat lain sudah dikeluarkan.",
    });
    expect(findSessionUser(db, other.token, new Date())).toBeNull();
    expect(findSessionUser(db, budi.token, new Date())?.id).toBe(budi.user.id);
  });

  it("says plainly when no other device was signed in", async () => {
    const state = await performChangePassword(
      db,
      budi.user,
      budi.token,
      {
        currentPassword: "lama-12345",
        newPassword: "baru-12345",
        confirm: "baru-12345",
      },
      new Date(),
    );
    expect(state).toEqual({ status: "ok", message: "Password diganti." });
  });

  it("rejects a mismatched confirmation and a wrong current password", async () => {
    const input = {
      currentPassword: "lama-12345",
      newPassword: "baru-12345",
      confirm: "beda-12345",
    };
    expect(
      await performChangePassword(db, budi.user, budi.token, input, new Date()),
    ).toMatchObject({
      status: "error",
      message: "Konfirmasi password tidak sama",
    });
    expect(
      await performChangePassword(
        db,
        budi.user,
        budi.token,
        { ...input, currentPassword: "salah-1234", confirm: "baru-12345" },
        new Date(),
      ),
    ).toMatchObject({ status: "error", message: "Password saat ini salah" });
  });

  it("issues a temporary password the user can sign in with", async () => {
    const state = await performAdminResetPassword(
      db,
      admin.user,
      budi.user.id,
      new Date(),
    );
    if (state.status !== "issued") throw new Error("not issued");
    expect(state.label).toBe("budi@contoh.com");
    const signedIn = await login(
      db,
      { identifier: "budi@contoh.com", password: state.tempPassword },
      new Date(),
    );
    expect(signedIn.ok && signedIn.value.user.mustChangePassword).toBe(true);
    expect(
      await performAdminResetPassword(db, budi.user, admin.user.id, new Date()),
    ).toMatchObject({ status: "error" });
  });

  it("disables and enables accounts with readable messages", () => {
    expect(
      performSetUserDisabled(db, admin.user, budi.user.id, true, new Date()),
    ).toEqual({ status: "ok", message: "budi@contoh.com dinonaktifkan" });
    expect(findUserById(db, budi.user.id)?.disabledAt).not.toBeNull();
    expect(
      performSetUserDisabled(db, admin.user, budi.user.id, false, new Date()),
    ).toEqual({ status: "ok", message: "budi@contoh.com diaktifkan" });
    expect(
      performSetUserDisabled(db, admin.user, admin.user.id, true, new Date()),
    ).toMatchObject({ status: "error" });
  });
});
