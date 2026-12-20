import {
  appendAudit,
  createUser,
  findUserByEmail,
  openDatabase,
  seedLockers,
  type Database,
} from "@loker/core";
import { describe, expect, it } from "vitest";
import { parseTableParams } from "../table-params";
import { loadAdminTab } from "./admin-data";

const NOW = new Date("2026-12-18T07:00:00.000Z");

function setup(): Database {
  const db = openDatabase(":memory:");
  seedLockers(db, 4, NOW);
  for (let i = 0; i < 70; i++) {
    createUser(
      db,
      { email: `u${i}@x.io`, name: `U ${i}`, passwordHash: "x", role: "user" },
      NOW,
    );
    appendAudit(db, { actor: "system", action: "tick", result: "ok" }, NOW);
  }
  return db;
}

describe("loadAdminTab", () => {
  it("reads only the active tab and never more than 50 rows", () => {
    const db = setup();
    const request = parseTableParams({ size: "99999" });
    const users = loadAdminTab(db, "users", request);
    expect(users.tab).toBe("users");
    expect(users.page.items).toHaveLength(50);
    expect(users.page.total).toBe(70);
    const audit = loadAdminTab(db, "audit", request);
    expect(audit.page.items.length).toBeLessThanOrEqual(50);
    expect(audit.page.total).toBeGreaterThanOrEqual(70);
  });

  it("returns one page of lockers", () => {
    const db = setup();
    const data = loadAdminTab(db, "lockers", parseTableParams({ q: "A0" }));
    if (data.tab !== "lockers") throw new Error("wrong tab");
    expect(data.page.items.map((l) => l.id)).toEqual([
      "A01",
      "A02",
      "A03",
      "A04",
    ]);
  });

  it("applies search and page from the URL params", () => {
    const db = setup();
    const data = loadAdminTab(
      db,
      "users",
      // A space never appears in a barcode, so only the names "U 6*" match.
      parseTableParams({ q: "U 6", page: "2", size: "5" }),
    );
    expect(data.page.q).toBe("U 6");
    expect(data.page.total).toBe(11);
    expect(data.page.page).toBe(2);
    expect(data.page.items).toHaveLength(5);
  });

  it("finds a user by barcode", () => {
    const db = setup();
    const target = findUserByEmail(db, "u42@x.io");
    if (!target) throw new Error("missing user");
    const data = loadAdminTab(
      db,
      "users",
      parseTableParams({ q: target.barcode.toLowerCase() }),
    );
    if (data.tab !== "users") throw new Error("wrong tab");
    expect(data.page.items.map((u) => u.email)).toEqual(["u42@x.io"]);
  });
});
