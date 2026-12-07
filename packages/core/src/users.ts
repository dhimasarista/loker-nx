import { randomUUID } from "node:crypto";
import type { Database } from "./database.js";
import { fail, iso, ok, type Result } from "./result.js";

export type Role = "user" | "admin";

export type User = {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly role: Role;
  readonly createdAt: string;
};

type UserRow = {
  id: string;
  email: string;
  name: string;
  role: Role;
  created_at: string;
  password_hash: string;
};

function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    createdAt: row.created_at,
  };
}

export type NewUser = {
  readonly email: string;
  readonly name: string;
  readonly passwordHash: string;
  readonly role: Role;
};

export function createUser(
  db: Database,
  input: NewUser,
  now: Date,
): Result<User> {
  const exists = db
    .prepare("SELECT 1 FROM users WHERE email = ?")
    .get(input.email);
  if (exists) return fail("conflict", "Email sudah terdaftar");
  const row: UserRow = {
    id: randomUUID(),
    email: input.email,
    name: input.name,
    role: input.role,
    created_at: iso(now),
    password_hash: input.passwordHash,
  };
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, role, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.email,
    row.name,
    row.password_hash,
    row.role,
    row.created_at,
  );
  return ok(toUser(row));
}

export function findUserByEmail(
  db: Database,
  email: string,
): (User & { readonly passwordHash: string }) | null {
  const row = db.prepare("SELECT * FROM users WHERE email = ?").get(email) as
    UserRow | undefined;
  return row ? { ...toUser(row), passwordHash: row.password_hash } : null;
}

export function findUserById(db: Database, id: string): User | null {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as
    UserRow | undefined;
  return row ? toUser(row) : null;
}

export function listUsers(db: Database): User[] {
  const rows = db
    .prepare("SELECT * FROM users ORDER BY created_at")
    .all() as UserRow[];
  return rows.map(toUser);
}

export function countAdmins(db: Database): number {
  const row = db
    .prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'")
    .get() as { n: number };
  return row.n;
}

export function setUserRole(
  db: Database,
  id: string,
  role: Role,
): Result<User> {
  const user = findUserById(db, id);
  if (!user) return fail("not_found", "Pengguna tidak ditemukan");
  if (user.role === "admin" && role === "user" && countAdmins(db) <= 1) {
    return fail("conflict", "Admin terakhir tidak bisa diturunkan");
  }
  db.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, id);
  return ok({ ...user, role });
}

export function updatePasswordHash(
  db: Database,
  userId: string,
  passwordHash: string,
): boolean {
  const result = db
    .prepare("UPDATE users SET password_hash = ? WHERE id = ?")
    .run(passwordHash, userId);
  return result.changes === 1;
}

/** Recipients for operational alerts. */
export function listAdminEmails(db: Database): string[] {
  const rows = db
    .prepare("SELECT email FROM users WHERE role = 'admin' ORDER BY created_at")
    .all() as { email: string }[];
  return rows.map((r) => r.email);
}
