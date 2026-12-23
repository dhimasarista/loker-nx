import { randomUUID } from "node:crypto";
import { newUniqueBarcode, normalizeBarcode } from "./barcode.js";
import type { Database } from "./database.js";
import { fail, iso, ok, type Result } from "./result.js";

export type Role = "user" | "admin";

export type User = {
  readonly id: string;
  /** At least one of email and nim is set. */
  readonly email: string | null;
  readonly nim: string | null;
  readonly name: string;
  readonly role: Role;
  readonly createdAt: string;
  /** Set after an admin reset: the temporary password must be replaced. */
  readonly mustChangePassword: boolean;
  /** Disabled accounts cannot sign in; history and audit stay. */
  readonly disabledAt: string | null;
  /** Static code the user scans at the station to open a locker. */
  readonly barcode: string;
};

type UserRow = {
  id: string;
  email: string | null;
  nim: string | null;
  name: string;
  role: Role;
  created_at: string;
  password_hash: string;
  must_change_password: number;
  disabled_at: string | null;
  barcode: string | null;
};

function toUser(row: UserRow): User {
  return {
    id: row.id,
    email: row.email,
    nim: row.nim,
    name: row.name,
    role: row.role,
    createdAt: row.created_at,
    mustChangePassword: row.must_change_password === 1,
    disabledAt: row.disabled_at,
    // Never null after openDatabase: backfillBarcodes fills old rows.
    barcode: row.barcode ?? "",
  };
}

/** The public view of a row that was read together with its hash. */
export function stripHash(user: User & { passwordHash: string }): User {
  return {
    id: user.id,
    email: user.email,
    nim: user.nim,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt,
    mustChangePassword: user.mustChangePassword,
    disabledAt: user.disabledAt,
    barcode: user.barcode,
  };
}

/** What to show for a person in lists, titles and logs: email, else NIM. */
export function userLabel(user: {
  readonly email: string | null;
  readonly nim: string | null;
}): string {
  return user.email ?? user.nim ?? "";
}

export type NewUser = {
  /** Give an email, a NIM, or both; already normalized. */
  readonly email?: string | null | undefined;
  readonly nim?: string | null | undefined;
  readonly name: string;
  readonly passwordHash: string;
  readonly role: Role;
};

export function createUser(
  db: Database,
  input: NewUser,
  now: Date,
): Result<User> {
  const email = input.email ?? null;
  const nim = input.nim ?? null;
  if (email === null && nim === null) {
    return fail("validation_failed", "Isi NIM atau email");
  }
  if (email !== null && findUserByEmail(db, email)) {
    return fail("conflict", "Email sudah terdaftar");
  }
  if (nim !== null && findUserByNim(db, nim)) {
    return fail("conflict", "NIM sudah terdaftar");
  }
  const row: UserRow = {
    id: randomUUID(),
    email,
    nim,
    name: input.name,
    role: input.role,
    created_at: iso(now),
    password_hash: input.passwordHash,
    must_change_password: 0,
    disabled_at: null,
    barcode: newUniqueBarcode(db),
  };
  db.prepare(
    `INSERT INTO users (id, email, nim, name, password_hash, role, created_at, barcode)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.id,
    row.email,
    row.nim,
    row.name,
    row.password_hash,
    row.role,
    row.created_at,
    row.barcode,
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

export function findUserByNim(
  db: Database,
  nim: string,
): (User & { readonly passwordHash: string }) | null {
  const row = db.prepare("SELECT * FROM users WHERE nim = ?").get(nim) as
    UserRow | undefined;
  return row ? { ...toUser(row), passwordHash: row.password_hash } : null;
}

export function findUserById(db: Database, id: string): User | null {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as
    UserRow | undefined;
  return row ? toUser(row) : null;
}

/** Case and scanner suffix do not matter; null for anything not issued here. */
export function findUserByBarcode(db: Database, raw: string): User | null {
  const code = normalizeBarcode(raw);
  if (!code) return null;
  const row = db.prepare("SELECT * FROM users WHERE barcode = ?").get(code) as
    UserRow | undefined;
  return row ? toUser(row) : null;
}

export function findUserWithHash(
  db: Database,
  id: string,
): (User & { readonly passwordHash: string }) | null {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as
    UserRow | undefined;
  return row ? { ...toUser(row), passwordHash: row.password_hash } : null;
}

export function listUsers(db: Database): User[] {
  const rows = db
    .prepare("SELECT * FROM users ORDER BY created_at")
    .all() as UserRow[];
  return rows.map(toUser);
}

export function countAdmins(db: Database): number {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled_at IS NULL",
    )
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

/** Replaces the hash; `mustChange` marks it temporary (admin reset). */
export function updatePasswordHash(
  db: Database,
  userId: string,
  passwordHash: string,
  mustChange = false,
): boolean {
  const result = db
    .prepare(
      "UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?",
    )
    .run(passwordHash, mustChange ? 1 : 0, userId);
  return result.changes === 1;
}

/** Recipients for operational alerts. */
export function listAdminEmails(db: Database): string[] {
  const rows = db
    .prepare(
      "SELECT email FROM users WHERE role = 'admin' AND disabled_at IS NULL AND email IS NOT NULL ORDER BY created_at",
    )
    .all() as { email: string }[];
  return rows.map((r) => r.email);
}
