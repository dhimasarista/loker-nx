import { ensureAdmin, type Database } from "@loker/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useMemoryDb } from "@/test/helpers";
import { performLogin, performRegister } from "./auth-service";
import { setDb } from "./db";

const PASSWORD = "rahasia-123";

describe("performRegister", () => {
  let db: Database;
  beforeEach(() => {
    db = useMemoryDb();
  });
  afterEach(() => setDb(undefined));

  it("creates the user and a session", async () => {
    const outcome = await performRegister(
      db,
      { name: "Budi", email: "Budi@Contoh.com", password: PASSWORD },
      "10.0.0.1",
      new Date(),
    );
    expect(outcome.ok).toBe(true);
  });

  it("returns field errors for invalid input", async () => {
    const outcome = await performRegister(
      db,
      { name: "", email: "bukan-email", password: "123" },
      "10.0.0.1",
      new Date(),
    );
    expect(outcome).toMatchObject({
      ok: false,
      fieldErrors: {
        name: expect.any(String),
        email: "Email tidak valid",
        password: "Password minimal 8 karakter",
      },
    });
  });

  it("flags a taken email on the email field", async () => {
    const input = { name: "Budi", email: "b@contoh.com", password: PASSWORD };
    await performRegister(db, input, "10.0.0.1", new Date());
    const again = await performRegister(db, input, "10.0.0.2", new Date());
    expect(again).toMatchObject({
      ok: false,
      fieldErrors: { email: "Email sudah terdaftar" },
    });
  });

  it("registers with a NIM only", async () => {
    const outcome = await performRegister(
      db,
      { name: "Sari", nim: "0021001", password: PASSWORD },
      "10.0.0.1",
      new Date(),
    );
    expect(outcome.ok).toBe(true);
  });

  it("flags a bad or taken NIM on the nim field", async () => {
    const bad = await performRegister(
      db,
      { name: "Sari", nim: "12ab5", password: PASSWORD },
      "10.0.0.1",
      new Date(),
    );
    expect(bad).toMatchObject({
      ok: false,
      fieldErrors: { nim: "NIM tidak valid" },
    });
    const input = { name: "Sari", nim: "0021001", password: PASSWORD };
    await performRegister(db, input, "10.0.0.1", new Date());
    const again = await performRegister(db, input, "10.0.0.2", new Date());
    expect(again).toMatchObject({
      ok: false,
      fieldErrors: { nim: "NIM sudah terdaftar" },
    });
  });

  it("rate limits registrations per IP", async () => {
    const attempt = (i: number) =>
      performRegister(
        db,
        { name: "X", email: `x${i}@contoh.com`, password: PASSWORD },
        "10.0.0.3",
        new Date(),
      );
    for (let i = 0; i < 5; i++) await attempt(i);
    const blocked = await performRegister(
      db,
      { name: "X", email: "late@contoh.com", password: PASSWORD },
      "10.0.0.3",
      new Date(),
    );
    expect(blocked).toMatchObject({ ok: false, fieldErrors: {} });
    if (!blocked.ok) expect(blocked.message).toMatch(/Terlalu banyak/);
  });
});

describe("performLogin", () => {
  let db: Database;
  beforeEach(async () => {
    db = useMemoryDb();
    await ensureAdmin(
      db,
      { email: "admin@contoh.com", name: "Admin", password: PASSWORD },
      new Date(),
    );
  });
  afterEach(() => setDb(undefined));

  it("logs in with the right password", async () => {
    const outcome = await performLogin(
      db,
      { identifier: "ADMIN@contoh.com ", password: PASSWORD },
      "10.0.0.9",
      new Date(),
    );
    expect(outcome.ok).toBe(true);
  });

  it("rejects a wrong password with a generic message", async () => {
    const outcome = await performLogin(
      db,
      { identifier: "admin@contoh.com", password: "salah-salah" },
      "10.0.0.9",
      new Date(),
    );
    expect(outcome).toMatchObject({
      ok: false,
      message: "NIM/email atau password salah",
    });
  });

  it("validates the fields before touching the database", async () => {
    const outcome = await performLogin(
      db,
      { identifier: "x", password: "" },
      "10.0.0.9",
      new Date(),
    );
    expect(outcome).toMatchObject({
      ok: false,
      fieldErrors: {
        identifier: "NIM atau email tidak valid",
        password: "Password wajib diisi",
      },
    });
  });

  it("logs in with a NIM and rejects an unknown one with the same message", async () => {
    await performRegister(
      db,
      { name: "Sari", nim: "0021001", password: PASSWORD },
      "10.0.0.1",
      new Date(),
    );
    const ok = await performLogin(
      db,
      { identifier: " 0021001 ", password: PASSWORD },
      "10.0.0.9",
      new Date(),
    );
    expect(ok.ok).toBe(true);
    const wrong = await performLogin(
      db,
      { identifier: "0021001", password: "salah-salah" },
      "10.0.0.9",
      new Date(),
    );
    const ghost = await performLogin(
      db,
      { identifier: "7777777", password: PASSWORD },
      "10.0.0.9",
      new Date(),
    );
    expect(wrong).toMatchObject({
      ok: false,
      message: "NIM/email atau password salah",
    });
    expect(ghost).toEqual(wrong);
  });

  it("rate limits logins per NIM and IP", async () => {
    const now = new Date();
    const wrong = { identifier: "0021001", password: "salah-salah" };
    for (let i = 0; i < 10; i++) await performLogin(db, wrong, "10.0.0.9", now);
    const blocked = await performLogin(db, wrong, "10.0.0.9", now);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.message).toMatch(/Terlalu banyak/);
    const otherIp = await performLogin(db, wrong, "10.0.0.10", now);
    if (!otherIp.ok) expect(otherIp.message).not.toMatch(/Terlalu banyak/);
  });

  it("rate limits logins per email", async () => {
    const now = new Date();
    const wrong = { identifier: "admin@contoh.com", password: "salah-salah" };
    for (let i = 0; i < 10; i++) await performLogin(db, wrong, "10.0.0.9", now);
    const blocked = await performLogin(
      db,
      { identifier: "admin@contoh.com", password: PASSWORD },
      "10.0.0.9",
      now,
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.message).toMatch(/Terlalu banyak/);
  });
});
