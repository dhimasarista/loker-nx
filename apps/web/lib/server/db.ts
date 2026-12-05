import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  ensureAdmin,
  openDatabase,
  seedLockers,
  type Database,
} from "@loker/core";
import { getEnv, type WebEnv } from "./env";

type DbHolder = {
  db?: Database;
  ready?: Promise<void>;
};

// Cached on globalThis so dev HMR reuses one connection per process.
const holder = globalThis as typeof globalThis & { __lokerDb?: DbHolder };

function state(): DbHolder {
  holder.__lokerDb ??= {};
  return holder.__lokerDb;
}

export function resolveDbPath(env: WebEnv): string {
  return env.LOKER_DB_PATH
    ? path.resolve(env.LOKER_DB_PATH)
    : path.resolve(process.cwd(), "../../data/loker.db");
}

async function bootstrapAdmin(db: Database, env: WebEnv): Promise<void> {
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) return;
  const result = await ensureAdmin(
    db,
    {
      email: env.ADMIN_EMAIL,
      password: env.ADMIN_PASSWORD,
      name: env.ADMIN_NAME ?? "Admin",
    },
    new Date(),
  );
  if (!result.ok) {
    console.error(`[loker] admin awal gagal dibuat: ${result.message}`);
  }
}

/** Seeds lockers and starts the admin bootstrap; used on first open. */
export function initializeDatabase(db: Database, env: WebEnv): Promise<void> {
  seedLockers(db, env.SEED_LOCKERS, new Date());
  return bootstrapAdmin(db, env);
}

function openFromEnv(): DbHolder {
  const env = getEnv();
  const file = resolveDbPath(env);
  mkdirSync(path.dirname(file), { recursive: true });
  const db = openDatabase(file);
  return { db, ready: initializeDatabase(db, env) };
}

/** The process-wide connection, opened and seeded on first use. */
export function getDb(): Database {
  const current = state();
  if (current.db) return current.db;
  const opened = openFromEnv();
  holder.__lokerDb = opened;
  return opened.db as Database;
}

/** Resolves once the admin bootstrap of the first open has finished. */
export async function dbReady(): Promise<Database> {
  const db = getDb();
  await state().ready;
  return db;
}

/** Tests inject an in-memory database here; undefined resets. */
export function setDb(db: Database | undefined): void {
  holder.__lokerDb = db ? { db, ready: Promise.resolve() } : {};
}
