import { createHash, randomBytes } from "node:crypto";
import type { Database } from "./database.js";
import { iso } from "./result.js";
import { findUserById, type User } from "./users.js";

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** Only the hash is stored, so a leaked database does not leak live tokens. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

export type NewSession = { readonly token: string; readonly expiresAt: string };

export function createSession(
  db: Database,
  userId: string,
  now: Date,
): NewSession {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = iso(new Date(now.getTime() + SESSION_TTL_MS));
  db.prepare(
    "INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
  ).run(hashToken(token), userId, iso(now), expiresAt);
  return { token, expiresAt };
}

export function findSessionUser(
  db: Database,
  token: string,
  now: Date,
): User | null {
  const row = db
    .prepare("SELECT user_id, expires_at FROM sessions WHERE id = ?")
    .get(hashToken(token)) as
    { user_id: string; expires_at: string } | undefined;
  if (!row) return null;
  if (row.expires_at <= iso(now)) {
    deleteSession(db, token);
    return null;
  }
  const user = findUserById(db, row.user_id);
  return user?.disabledAt ? null : user;
}

export function deleteSession(db: Database, token: string): void {
  db.prepare("DELETE FROM sessions WHERE id = ?").run(hashToken(token));
}

export function purgeExpiredSessions(db: Database, now: Date): number {
  const result = db
    .prepare("DELETE FROM sessions WHERE expires_at <= ?")
    .run(iso(now));
  return Number(result.changes);
}

/** Signs the user out everywhere, e.g. after a password reset. */
export function deleteUserSessions(db: Database, userId: string): number {
  return Number(
    db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId).changes,
  );
}

/** Signs the user out of every other device after a password change. */
export function deleteOtherSessions(
  db: Database,
  userId: string,
  keepToken: string,
): number {
  return Number(
    db
      .prepare("DELETE FROM sessions WHERE user_id = ? AND id != ?")
      .run(userId, hashToken(keepToken)).changes,
  );
}
