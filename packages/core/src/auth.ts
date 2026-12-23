import { loginRequestSchema, registerRequestSchema } from "@loker/contracts";
import { appendAudit } from "./audit.js";
import type { Database } from "./database.js";
import { dummyPasswordHash, hashPassword, verifyPassword } from "./password.js";
import { fail, ok, type Result } from "./result.js";
import { createSession, type NewSession } from "./sessions.js";
import {
  createUser,
  findUserByEmail,
  findUserByNim,
  setUserRole,
  stripHash,
  type User,
} from "./users.js";

export type AuthSuccess = { readonly user: User; readonly session: NewSession };

function firstIssue(error: { issues: readonly { path: PropertyKey[] }[] }) {
  const field = String(error.issues[0]?.path[0] ?? "input");
  const messages: Record<string, string> = {
    name: "Nama wajib diisi",
    email: "Email tidak valid",
    nim: "NIM tidak valid",
    identifier: "NIM atau email tidak valid",
    password: "Password minimal 8 karakter",
  };
  return messages[field] ?? "Data tidak valid";
}

export async function register(
  db: Database,
  raw: unknown,
  now: Date,
): Promise<Result<AuthSuccess>> {
  const parsed = registerRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return fail("validation_failed", firstIssue(parsed.error));
  }
  const passwordHash = await hashPassword(parsed.data.password);
  const created = createUser(
    db,
    {
      email: parsed.data.email,
      nim: parsed.data.nim,
      name: parsed.data.name,
      passwordHash,
      role: "user",
    },
    now,
  );
  if (!created.ok) return created;
  appendAudit(
    db,
    { actor: created.value.id, action: "register", result: "ok" },
    now,
  );
  return ok({
    user: created.value,
    session: createSession(db, created.value.id, now),
  });
}

export async function login(
  db: Database,
  raw: unknown,
  now: Date,
): Promise<Result<AuthSuccess>> {
  const parsed = loginRequestSchema.safeParse(raw);
  if (!parsed.success)
    return fail("validation_failed", firstIssue(parsed.error));
  const { kind, identifier } = parsed.data;
  const found =
    kind === "email"
      ? findUserByEmail(db, identifier)
      : findUserByNim(db, identifier);
  const valid = await verifyPassword(
    parsed.data.password,
    found?.passwordHash ?? (await dummyPasswordHash()),
  );
  if (!found || !valid) {
    appendAudit(
      db,
      {
        actor: found?.id ?? "anonymous",
        action: "login",
        result: "denied",
        detail: found ? null : identifier,
      },
      now,
    );
    return fail("unauthorized", "NIM/email atau password salah");
  }
  const user = stripHash(found);
  // Only after the password matched, so a disabled account is not revealed
  // to someone guessing.
  if (user.disabledAt) {
    appendAudit(
      db,
      { actor: user.id, action: "login", result: "denied", detail: "disabled" },
      now,
    );
    return fail("forbidden", "Akun dinonaktifkan. Hubungi admin.");
  }
  appendAudit(db, { actor: user.id, action: "login", result: "ok" }, now);
  return ok({ user, session: createSession(db, user.id, now) });
}

/** Bootstraps the admin from environment on start; idempotent. */
export async function ensureAdmin(
  db: Database,
  input: { email: string; name: string; password: string },
  now: Date,
): Promise<Result<User>> {
  const email = input.email.trim().toLowerCase();
  const existing = findUserByEmail(db, email);
  if (existing) {
    if (existing.role === "admin") {
      return ok(stripHash(existing));
    }
    return setUserRole(db, existing.id, "admin");
  }
  const parsed = registerRequestSchema.safeParse({ ...input, email });
  if (!parsed.success) {
    return fail("validation_failed", firstIssue(parsed.error));
  }
  return createUser(
    db,
    {
      email: parsed.data.email,
      name: parsed.data.name,
      passwordHash: await hashPassword(parsed.data.password),
      role: "admin",
    },
    now,
  );
}
