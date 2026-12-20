import type { AssignmentPhase } from "@loker/contracts";
import {
  applyDoorStates,
  createSession,
  createUser,
  openDatabase,
  recordHeartbeat,
  scanBarcode,
  seedLockers,
  type Database,
  type Role,
  type User,
} from "@loker/core";
import { NextRequest } from "next/server";
import { setDb } from "@/lib/server/db";
import { SESSION_COOKIE } from "@/lib/server/session";

export const BASE_URL = "http://192.168.1.10:3000";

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

export function plcUp(db: Database, now = new Date()): void {
  recordHeartbeat(db, true, now);
}

function scanOrThrow(
  db: Database,
  barcode: string,
  intent: "store" | "retrieve",
  lockerId: string | null,
  now: Date,
): void {
  const result = scanBarcode(db, barcode, intent, lockerId, now);
  if (!result.ok) throw new Error(result.message);
}

/**
 * Drives the real station flow up to `phase`: Simpan scan (depositing), the
 * door opening and closing (stored), then the Ambil scan (retrieving). The
 * PLC loop is marked running at `now`, since a scan needs it.
 */
export function holdLocker(
  db: Database,
  user: Pick<User, "barcode">,
  lockerId: string,
  phase: AssignmentPhase = "stored",
  now = new Date(),
): void {
  plcUp(db, now);
  scanOrThrow(db, user.barcode, "store", lockerId, now);
  if (phase === "depositing") return;
  applyDoorStates(db, [{ lockerId, door: "open" }], now);
  applyDoorStates(db, [{ lockerId, door: "closed" }], now);
  if (phase === "retrieving") {
    scanOrThrow(db, user.barcode, "retrieve", null, now);
  }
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
