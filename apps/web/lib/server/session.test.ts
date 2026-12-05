import { createSession, findSessionUser } from "@loker/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addUser, useMemoryDb } from "@/test/helpers";
import { setDb } from "./db";

type Jar = Map<string, string>;
const jar: Jar = new Map();
const setCalls: { name: string; options: Record<string, unknown> }[] = [];

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      jar.has(name) ? { name, value: jar.get(name) ?? "" } : undefined,
    set: (name: string, value: string, options: Record<string, unknown>) => {
      jar.set(name, value);
      setCalls.push({ name, options });
    },
    delete: (name: string) => jar.delete(name),
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT ${url}`);
  },
}));

const session = await import("./session");

describe("session", () => {
  beforeEach(() => {
    jar.clear();
    setCalls.length = 0;
  });
  afterEach(() => setDb(undefined));

  it("resolves the current user from the cookie", async () => {
    const db = useMemoryDb();
    const { user, token } = addUser(db, "u@contoh.com");
    expect(await session.getCurrentUser()).toBeNull();
    jar.set(session.SESSION_COOKIE, token);
    expect((await session.getCurrentUser())?.id).toBe(user.id);
    expect(session.userFromToken("not-a-token")).toBeNull();
  });

  it("requireUser redirects guests to /login", async () => {
    useMemoryDb();
    await expect(session.requireUser()).rejects.toThrow("REDIRECT /login");
  });

  it("requireAdmin sends plain users back to the dashboard", async () => {
    const db = useMemoryDb();
    jar.set(session.SESSION_COOKIE, addUser(db, "u@contoh.com").token);
    await expect(session.requireAdmin()).rejects.toThrow(
      "REDIRECT /app/dashboard",
    );
    jar.set(session.SESSION_COOKIE, addUser(db, "a@contoh.com", "admin").token);
    expect((await session.requireAdmin()).role).toBe("admin");
  });

  it("startSession sets an httpOnly lax cookie", async () => {
    const db = useMemoryDb();
    const { user } = addUser(db, "u@contoh.com");
    const created = createSession(db, user.id, new Date());
    await session.startSession(created);
    expect(jar.get(session.SESSION_COOKIE)).toBe(created.token);
    expect(setCalls[0]?.options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      secure: false,
      path: "/",
    });
  });

  it("endSession deletes the session row and the cookie", async () => {
    const db = useMemoryDb();
    const { token } = addUser(db, "u@contoh.com");
    jar.set(session.SESSION_COOKIE, token);
    await session.endSession();
    expect(jar.has(session.SESSION_COOKIE)).toBe(false);
    expect(findSessionUser(db, token, new Date())).toBeNull();
    await session.endSession();
  });
});
