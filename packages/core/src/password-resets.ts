import { randomBytes } from "node:crypto";
import { MIN_PASSWORD_LENGTH } from "@loker/contracts";
import { appendAudit } from "./audit.js";
import { transaction, type Database } from "./database.js";
import { hashPassword } from "./password.js";
import { fail, iso, ok, type Result } from "./result.js";
import { deleteUserSessions, hashToken } from "./sessions.js";
import { findUserByEmail, updatePasswordHash } from "./users.js";

export const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000;
const MAX_PASSWORD_LENGTH = 128;

export type NewPasswordReset = {
  /** Goes into the emailed link only; the database keeps its hash. */
  readonly token: string;
  readonly email: string;
  readonly name: string;
  readonly expiresAt: string;
};

/**
 * Issues a single-use reset token and voids older unused ones. Returns null
 * for an unknown email; the caller shows the same message either way so the
 * form does not reveal who has an account.
 */
export function createPasswordReset(
  db: Database,
  rawEmail: string,
  now: Date,
): NewPasswordReset | null {
  const email = rawEmail.trim().toLowerCase();
  const user = findUserByEmail(db, email);
  if (!user) {
    appendAudit(
      db,
      {
        actor: "anonymous",
        action: "password_reset_request",
        result: "denied",
        detail: email.slice(0, 254),
      },
      now,
    );
    return null;
  }
  const token = randomBytes(32).toString("base64url");
  const expiresAt = iso(new Date(now.getTime() + PASSWORD_RESET_TTL_MS));
  transaction(db, () => {
    db.prepare(
      "UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL",
    ).run(iso(now), user.id);
    db.prepare(
      `INSERT INTO password_resets (token_hash, user_id, created_at, expires_at, used_at)
       VALUES (?, ?, ?, ?, NULL)`,
    ).run(hashToken(token), user.id, iso(now), expiresAt);
    appendAudit(
      db,
      { actor: user.id, action: "password_reset_request", result: "ok" },
      now,
    );
  });
  return { token, email: user.email, name: user.name, expiresAt };
}

type ResetRow = { user_id: string; expires_at: string; used_at: string | null };

function findUsable(db: Database, token: string, now: Date): ResetRow | null {
  const row = db
    .prepare(
      "SELECT user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?",
    )
    .get(hashToken(token)) as ResetRow | undefined;
  if (!row || row.used_at !== null || row.expires_at <= iso(now)) return null;
  return row;
}

/** For the reset page: show the form only while the link still works. */
export function isPasswordResetUsable(
  db: Database,
  token: string,
  now: Date,
): boolean {
  return findUsable(db, token, now) !== null;
}

/**
 * Sets the new password, burns the token and signs the user out everywhere,
 * so whoever might hold an old session loses it.
 */
export async function resetPassword(
  db: Database,
  token: string,
  password: string,
  now: Date,
): Promise<Result<{ userId: string }>> {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return fail(
      "validation_failed",
      `Password minimal ${MIN_PASSWORD_LENGTH} karakter`,
    );
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return fail(
      "validation_failed",
      `Password maksimal ${MAX_PASSWORD_LENGTH} karakter`,
    );
  }
  if (!findUsable(db, token, now)) {
    return fail("not_found", "Tautan tidak berlaku atau sudah dipakai");
  }
  const passwordHash = await hashPassword(password);
  return transaction(db, () => {
    // Re-check inside the lock: the same link may be submitted twice.
    const row = findUsable(db, token, now);
    if (!row)
      return fail("not_found", "Tautan tidak berlaku atau sudah dipakai");
    db.prepare(
      "UPDATE password_resets SET used_at = ? WHERE token_hash = ?",
    ).run(iso(now), hashToken(token));
    updatePasswordHash(db, row.user_id, passwordHash);
    deleteUserSessions(db, row.user_id);
    appendAudit(
      db,
      { actor: row.user_id, action: "password_reset", result: "ok" },
      now,
    );
    return ok({ userId: row.user_id });
  });
}
