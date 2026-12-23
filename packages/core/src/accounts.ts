import { getActiveAssignment } from "./assignments.js";
import { appendAudit } from "./audit.js";
import { newUniqueBarcode } from "./barcode.js";
import { transaction, type Database } from "./database.js";
import {
  generateTempPassword,
  hashPassword,
  newPasswordProblem,
  verifyPassword,
} from "./password.js";
import { RATE_LIMITS, hitRateLimit } from "./rate-limit.js";
import { fail, iso, ok, type Result } from "./result.js";
import { deleteOtherSessions, deleteUserSessions } from "./sessions.js";
import {
  countAdmins,
  findUserById,
  findUserWithHash,
  updatePasswordHash,
  userLabel,
  type User,
} from "./users.js";

/**
 * Signed-in user changes their own password. Other devices are signed out;
 * the session doing the change (keepToken) stays. Also clears the
 * must-change flag left by an admin reset.
 */
export async function changePassword(
  db: Database,
  input: {
    readonly userId: string;
    readonly currentPassword: string;
    readonly newPassword: string;
    readonly keepToken: string;
  },
  now: Date,
): Promise<Result<{ signedOut: number }>> {
  const user = findUserWithHash(db, input.userId);
  if (!user || user.disabledAt) {
    return fail("unauthorized", "Sesi berakhir, silakan masuk lagi");
  }
  // A stolen session must not become a way to guess the password.
  const limit = hitRateLimit(
    db,
    `password:${user.id}`,
    RATE_LIMITS.changePassword,
    now,
  );
  if (!limit.allowed) {
    return fail("rate_limited", "Terlalu banyak percobaan, coba lagi nanti");
  }
  if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
    appendAudit(
      db,
      { actor: user.id, action: "password_change", result: "denied" },
      now,
    );
    return fail("forbidden", "Password saat ini salah");
  }
  const problem = newPasswordProblem(input.newPassword);
  if (problem) return fail("validation_failed", problem);
  if (input.newPassword === input.currentPassword) {
    return fail("validation_failed", "Password baru harus berbeda");
  }
  const hash = await hashPassword(input.newPassword);
  return transaction(db, () => {
    updatePasswordHash(db, user.id, hash);
    const signedOut = deleteOtherSessions(db, user.id, input.keepToken);
    appendAudit(
      db,
      { actor: user.id, action: "password_change", result: "ok" },
      now,
    );
    return ok({ signedOut });
  });
}

type Actor = Pick<User, "id" | "role">;

function adminOnly(actor: Actor) {
  return actor.role === "admin"
    ? null
    : fail("forbidden", "Hanya admin yang boleh melakukan ini");
}

/**
 * Fallback for a site without email: the admin hands the user a one-time
 * password (shown once, never stored in clear). The user is signed out
 * everywhere, pending reset links die, and the next sign-in must set a new
 * password.
 */
export async function adminResetPassword(
  db: Database,
  actor: Actor,
  userId: string,
  now: Date,
): Promise<Result<{ label: string; tempPassword: string }>> {
  const denied = adminOnly(actor);
  if (denied) return denied;
  if (userId === actor.id) {
    return fail("conflict", "Ganti password sendiri lewat halaman Akun");
  }
  const user = findUserById(db, userId);
  if (!user) return fail("not_found", "Pengguna tidak ditemukan");
  const tempPassword = generateTempPassword();
  const hash = await hashPassword(tempPassword);
  return transaction(db, () => {
    updatePasswordHash(db, user.id, hash, true);
    deleteUserSessions(db, user.id);
    db.prepare(
      "UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL",
    ).run(iso(now), user.id);
    appendAudit(
      db,
      {
        actor: actor.id,
        action: "admin_password_reset",
        result: "ok",
        detail: userLabel(user),
      },
      now,
    );
    return ok({ label: userLabel(user), tempPassword });
  });
}

/**
 * Disabling signs the user out and blocks sign-in; nothing is deleted, so
 * assignments and audit keep their owner. Refused for yourself, for the last
 * active admin, and while the user still holds a locker.
 */
export function setUserDisabled(
  db: Database,
  actor: Actor,
  userId: string,
  disabled: boolean,
  now: Date,
): Result<User> {
  const denied = adminOnly(actor);
  if (denied) return denied;
  return transaction(db, () => {
    const user = findUserById(db, userId);
    if (!user) return fail("not_found", "Pengguna tidak ditemukan");
    if ((user.disabledAt !== null) === disabled) return ok(user);
    if (disabled) {
      if (userId === actor.id) {
        return fail("conflict", "Kamu tidak bisa menonaktifkan akunmu sendiri");
      }
      if (user.role === "admin" && countAdmins(db) <= 1) {
        return fail(
          "conflict",
          "Admin aktif terakhir tidak bisa dinonaktifkan",
        );
      }
      const holding = getActiveAssignment(db, userId);
      if (holding) {
        return fail(
          "conflict",
          `Masih memakai ${holding.lockerLabel}, lepas lokernya dulu`,
        );
      }
    }
    const disabledAt = disabled ? iso(now) : null;
    db.prepare("UPDATE users SET disabled_at = ? WHERE id = ?").run(
      disabledAt,
      userId,
    );
    if (disabled) deleteUserSessions(db, userId);
    appendAudit(
      db,
      {
        actor: actor.id,
        action: disabled ? "user_disable" : "user_enable",
        result: "ok",
        detail: userLabel(user),
      },
      now,
    );
    return ok({ ...user, disabledAt });
  });
}

/**
 * Issues a new barcode, e.g. when a printed one was lost or copied. The old
 * code stops working at once; an active assignment stays with the user.
 */
export function regenerateBarcode(
  db: Database,
  userId: string,
  actor: Actor,
  now: Date,
): Result<{ label: string; barcode: string }> {
  const denied = adminOnly(actor);
  if (denied) return denied;
  return transaction(db, () => {
    const user = findUserById(db, userId);
    if (!user) return fail("not_found", "Pengguna tidak ditemukan");
    const barcode = newUniqueBarcode(db);
    db.prepare("UPDATE users SET barcode = ? WHERE id = ?").run(
      barcode,
      userId,
    );
    appendAudit(
      db,
      {
        actor: actor.id,
        action: "barcode_regenerate",
        result: "ok",
        detail: userLabel(user),
      },
      now,
    );
    return ok({ label: userLabel(user), barcode });
  });
}
