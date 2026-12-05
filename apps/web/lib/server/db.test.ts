import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { findUserByEmail, listLockers, openDatabase } from "@loker/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { dbReady, getDb, initializeDatabase, resolveDbPath, setDb } from "./db";
import { getEnv } from "./env";

describe("db", () => {
  const dirs: string[] = [];

  afterEach(() => {
    setDb(undefined);
    vi.unstubAllEnvs();
    dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }));
  });

  it("defaults to data/loker.db at the repo root", () => {
    const env = getEnv({});
    expect(resolveDbPath(env)).toBe(
      path.resolve(process.cwd(), "../../data/loker.db"),
    );
    expect(resolveDbPath({ ...env, LOKER_DB_PATH: "x/y.db" })).toBe(
      path.resolve("x/y.db"),
    );
  });

  it("seeds lockers and bootstraps the admin once", async () => {
    const db = openDatabase(":memory:");
    setDb(db);
    const env = getEnv({
      SEED_LOCKERS: "2",
      ADMIN_EMAIL: "Admin@Contoh.com",
      ADMIN_PASSWORD: "rahasia-123",
    });
    await initializeDatabase(db, env);
    await initializeDatabase(db, env);
    expect(listLockers(db, new Date())).toHaveLength(2);
    expect(findUserByEmail(db, "admin@contoh.com")?.role).toBe("admin");
  });

  it("logs instead of crashing when the admin env is invalid", async () => {
    const db = openDatabase(":memory:");
    setDb(db);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await initializeDatabase(
      db,
      getEnv({ ADMIN_EMAIL: "bukan-email", ADMIN_PASSWORD: "rahasia-123" }),
    );
    expect(error).toHaveBeenCalledOnce();
    error.mockRestore();
  });

  it("opens the file from LOKER_DB_PATH, creating its folder", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "loker-web-"));
    dirs.push(dir);
    const file = path.join(dir, "nested", "loker.db");
    vi.stubEnv("LOKER_DB_PATH", file);
    vi.stubEnv("SEED_LOCKERS", "1");
    setDb(undefined);
    const db = await dbReady();
    expect(existsSync(file)).toBe(true);
    expect(getDb()).toBe(db);
    expect(listLockers(db, new Date())).toHaveLength(1);
    db.close();
  });
});
