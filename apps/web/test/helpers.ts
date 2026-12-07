import {
  createSession,
  createUser,
  openDatabase,
  recordHeartbeat,
  seedLockers,
  type Database,
  type Role,
  type User,
} from "@loker/core";
import { NextRequest } from "next/server";
import { setDb } from "@/lib/server/db";
import { createPresenceToken, KIOSK_ID } from "@/lib/server/presence";
import { SESSION_COOKIE } from "@/lib/server/session";

export const BASE_URL = "http://192.168.1.10:3000";
export const KIOSK_TOKEN = "test-kiosk-token-0123456789abcdefghijklmn";

/** Fresh in-memory database with three lockers, injected into getDb(). */
export function useMemoryDb(lockers = 3): Database {
  const db = openDatabase(":memory:");
  seedLockers(db, lockers, new Date());
  setDb(db);
  return db;
}

export type TestUser = { readonly user: User; readonly token: string };

export function addUser(
  db: Database,
  email: string,
  role: Role = "user",
): TestUser {
  const created = createUser(
    db,
    { email, name: email.split("@")[0] ?? email, passwordHash: "x", role },
    new Date(),
  );
  if (!created.ok) throw new Error(created.message);
  const session = createSession(db, created.value.id, new Date());
  return { user: created.value, token: session.token };
}

export function gatewayUp(db: Database): void {
  recordHeartbeat(db, true, new Date());
}

export function presenceToken(now = new Date()): string {
  return createPresenceToken(KIOSK_ID, now);
}

type RequestOptions = {
  readonly method?: string;
  readonly cookies?: Readonly<Record<string, string>>;
  readonly headers?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
  readonly body?: string;
};

export function makeRequest(
  path: string,
  options: RequestOptions = {},
): NextRequest {
  const cookie = Object.entries(options.cookies ?? {})
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
  const headers: Record<string, string> = {
    host: new URL(BASE_URL).host,
    ...(cookie ? { cookie } : {}),
    ...options.headers,
  };
  return new NextRequest(new URL(path, BASE_URL), {
    method: options.method ?? "GET",
    headers,
    signal: options.signal,
    ...(options.body === undefined ? {} : { body: options.body }),
  });
}

export function sessionCookie(token: string): Record<string, string> {
  return { [SESSION_COOKIE]: token };
}
