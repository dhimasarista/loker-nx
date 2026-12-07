import {
  deleteSession,
  findSessionUser,
  type NewSession,
  type User,
} from "@loker/core";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "./db";
import { isSecureDeployment } from "./env";

export const SESSION_COOKIE = "loker_session";

type CookieReader = {
  get(name: string): { value: string } | undefined;
};

export function sessionCookieOptions(expiresAt: string) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isSecureDeployment(),
    path: "/",
    expires: new Date(expiresAt),
  };
}

export function userFromToken(
  token: string | undefined,
  now: Date = new Date(),
): User | null {
  if (!token) return null;
  return findSessionUser(getDb(), token, now);
}

/** Route handlers read cookies from the request itself. */
export function userFromCookies(store: CookieReader): User | null {
  return userFromToken(store.get(SESSION_COOKIE)?.value);
}

export async function getCurrentUser(): Promise<User | null> {
  return userFromCookies(await cookies());
}

/** Shown when a user still holding a temporary password calls an API. */
export const MUST_CHANGE_MESSAGE = "Ganti password dulu di halaman Akun";

/**
 * For Server Actions other than changing the password: a user holding an
 * admin-issued temporary password may do nothing else until it is replaced.
 */
export async function getReadyUser(): Promise<
  { user: User } | { error: "signed_out" | "must_change" }
> {
  const user = await getCurrentUser();
  if (!user) return { error: "signed_out" };
  if (user.mustChangePassword) return { error: "must_change" };
  return { user };
}

export async function requireUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export const ACCOUNT_PATH = "/app/account";

/**
 * For every page except Akun: a user holding an admin-issued temporary
 * password is sent to change it first.
 */
export async function requireReadyUser(): Promise<User> {
  const user = await requireUser();
  if (user.mustChangePassword) redirect(`${ACCOUNT_PATH}?wajib=1`);
  return user;
}

export async function requireAdmin(): Promise<User> {
  const user = await requireReadyUser();
  if (user.role !== "admin") redirect("/app/dashboard");
  return user;
}

/** Raw session token of this request, to keep it alive on password change. */
export async function currentSessionToken(): Promise<string | null> {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? null;
}

export async function startSession(session: NewSession): Promise<void> {
  const store = await cookies();
  store.set(
    SESSION_COOKIE,
    session.token,
    sessionCookieOptions(session.expiresAt),
  );
}

export async function endSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) deleteSession(getDb(), token);
  store.delete(SESSION_COOKIE);
}
