import { describe, expect, it } from "vitest";
import {
  appendAudit,
  assignLocker,
  clampInt,
  DEFAULT_PAGE_SIZE,
  escapeLike,
  listUserOptions,
  USER_OPTIONS_LIMIT,
  MAX_PAGE_SIZE,
  MAX_SEARCH_LENGTH,
  normalizeSearch,
  queryAudit,
  queryLockers,
  queryUsers,
  type Database,
} from "./index.js";
import { addUser, at, DAY, freshDb, T0 } from "./test-helpers.js";

function seedAudit(db: Database, count: number) {
  for (let i = 0; i < count; i++) {
    appendAudit(
      db,
      {
        actor: i % 2 === 0 ? "system" : "gateway",
        action: i % 5 === 0 ? "unlock" : "assign",
        lockerId: i % 3 === 0 ? "A01" : null,
        result: i % 7 === 0 ? "denied" : "ok",
        detail: i === 4 ? "100% done_ok" : null,
      },
      at(i * 1000),
    );
  }
}

describe("paging helpers", () => {
  it("escapes LIKE wildcards and the escape character", () => {
    expect(escapeLike("50%_a\\b")).toBe("50\\%\\_a\\\\b");
    expect(escapeLike("plain")).toBe("plain");
  });

  it("trims and cuts search text", () => {
    expect(normalizeSearch("  ab  ")).toBe("ab");
    expect(normalizeSearch(undefined)).toBe("");
    expect(normalizeSearch("x".repeat(500))).toHaveLength(MAX_SEARCH_LENGTH);
  });

  it("clamps whole numbers and rejects the rest", () => {
    expect(clampInt(5, 1, 10, 3)).toBe(5);
    expect(clampInt(99, 1, 10, 3)).toBe(10);
    expect(clampInt(-4, 1, 10, 3)).toBe(1);
    expect(clampInt(2.5, 1, 10, 3)).toBe(3);
    expect(clampInt(Number.NaN, 1, 10, 3)).toBe(3);
    expect(clampInt(undefined, 1, 10, 3)).toBe(3);
  });
});

describe("queryAudit", () => {
  it("returns the newest page first with the default size", () => {
    const db = freshDb(1);
    seedAudit(db, 25);
    const first = queryAudit(db, {});
    expect(first.total).toBeGreaterThanOrEqual(25);
    expect(first.items).toHaveLength(DEFAULT_PAGE_SIZE);
    expect(first.page).toBe(1);
    expect(first.size).toBe(DEFAULT_PAGE_SIZE);
    expect(first.sort).toBe("time");
    expect(first.dir).toBe("desc");
    const ids = first.items.map((e) => e.id);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
  });

  it("never returns more than the cap, whatever size is asked", () => {
    const db = freshDb(1);
    seedAudit(db, 120);
    const page = queryAudit(db, { size: 100_000 });
    expect(page.size).toBe(MAX_PAGE_SIZE);
    expect(page.items).toHaveLength(MAX_PAGE_SIZE);
    expect(queryAudit(db, { size: -3 }).size).toBe(1);
    expect(queryAudit(db, { size: Number.NaN }).size).toBe(DEFAULT_PAGE_SIZE);
  });

  it("walks pages without overlap and clamps a page past the end", () => {
    const db = freshDb(1);
    seedAudit(db, 23);
    const total = queryAudit(db, { size: 10 }).total;
    const seen = new Set<number>();
    const pages = Math.ceil(total / 10);
    for (let p = 1; p <= pages; p++) {
      for (const e of queryAudit(db, { size: 10, page: p }).items) {
        expect(seen.has(e.id)).toBe(false);
        seen.add(e.id);
      }
    }
    expect(seen.size).toBe(total);
    const past = queryAudit(db, { size: 10, page: 9999 });
    expect(past.page).toBe(pages);
    expect(queryAudit(db, { page: 0 }).page).toBe(1);
    expect(queryAudit(db, { page: 1.5 }).page).toBe(1);
  });

  it("searches actor, action, locker, result and detail", () => {
    const db = freshDb(1);
    seedAudit(db, 20);
    expect(
      queryAudit(db, { q: "gateway" }).items.every(
        (e) => e.actor === "gateway",
      ),
    ).toBe(true);
    expect(
      queryAudit(db, { q: "UNLOCK" }).items.every((e) => e.action === "unlock"),
    ).toBe(true);
    expect(
      queryAudit(db, { q: "a01", size: 50 }).items.every(
        (e) => e.lockerId === "A01",
      ),
    ).toBe(true);
    expect(
      queryAudit(db, { q: "denied", size: 50 }).items.every(
        (e) => e.result === "denied",
      ),
    ).toBe(true);
    expect(queryAudit(db, { q: "done_ok" }).total).toBe(1);
  });

  it("treats % and _ in the search as literal characters", () => {
    const db = freshDb(1);
    seedAudit(db, 20);
    expect(queryAudit(db, { q: "100%" }).total).toBe(1);
    expect(queryAudit(db, { q: "%" }).total).toBe(1);
    expect(queryAudit(db, { q: "done_ok" }).total).toBe(1);
    expect(queryAudit(db, { q: "don_ok" }).total).toBe(0);
    expect(queryAudit(db, { q: "\\" }).total).toBe(0);
  });

  it("does not let a quote or SQL in the search change the query", () => {
    const db = freshDb(1);
    seedAudit(db, 5);
    const before = queryAudit(db, {}).total;
    const evil = queryAudit(db, { q: "'; DROP TABLE audit_log; --" });
    expect(evil.total).toBe(0);
    expect(evil.items).toEqual([]);
    expect(evil.pageCount).toBe(1);
    expect(queryAudit(db, {}).total).toBe(before);
  });

  it("resolves actor ids to emails and finds them by email", () => {
    const db = freshDb(1);
    const user = addUser(db, "cari@contoh.com");
    appendAudit(db, { actor: user.id, action: "login", result: "ok" }, T0);
    const found = queryAudit(db, { q: "cari@contoh" });
    expect(found.items).toHaveLength(1);
    expect(found.items[0]?.actor).toBe("cari@contoh.com");
  });

  it("sorts only by whitelisted columns", () => {
    const db = freshDb(1);
    seedAudit(db, 10);
    const byAction = queryAudit(db, { sort: "action", dir: "asc", size: 50 });
    expect(byAction.sort).toBe("action");
    const actions = byAction.items.map((e) => e.action);
    expect(actions).toEqual([...actions].sort());
    const bad = queryAudit(db, {
      sort: "id; DROP TABLE users",
      dir: "sideways",
    });
    expect(bad.sort).toBe("time");
    expect(bad.dir).toBe("desc");
    expect(queryAudit(db, { sort: "toString" }).sort).toBe("time");
  });

  it("reports one empty page when nothing exists", () => {
    const db = freshDb(1);
    const none = queryAudit(db, { q: "tidak-ada" });
    expect(none).toMatchObject({ total: 0, page: 1, pageCount: 1, items: [] });
  });
});

describe("queryUsers", () => {
  it("searches name and email, pages, and returns no hash", () => {
    const db = freshDb(1);
    for (let i = 0; i < 30; i++) addUser(db, `warga${i}@contoh.com`);
    addUser(db, "budi@kantor.id", "admin");
    const all = queryUsers(db, { size: 10 });
    expect(all.total).toBe(31);
    expect(all.pageCount).toBe(4);
    expect(all.items[0]).not.toHaveProperty("passwordHash");
    const budi = queryUsers(db, { q: "KANTOR" });
    expect(budi.items.map((u) => u.email)).toEqual(["budi@kantor.id"]);
    expect(budi.items[0]).toMatchObject({
      role: "admin",
      mustChangePassword: false,
      disabledAt: null,
    });
    expect(queryUsers(db, { q: "warga1", size: 50 }).total).toBe(11);
  });

  it("sorts by name in both directions and falls back on bad keys", () => {
    const db = freshDb(1);
    for (const n of ["bayu", "Adi", "citra"]) addUser(db, `${n}@x.id`);
    const asc = queryUsers(db, { sort: "name", dir: "asc" });
    expect(asc.items.map((u) => u.name)).toEqual(["Adi", "bayu", "citra"]);
    const desc = queryUsers(db, { sort: "name", dir: "desc" });
    expect(desc.items.map((u) => u.name)).toEqual(["citra", "bayu", "Adi"]);
    expect(queryUsers(db, { sort: "password_hash" }).sort).toBe("createdAt");
  });

  it("reads the flags of a user that must change password", () => {
    const db = freshDb(1);
    const user = addUser(db, "flag@x.id");
    db.prepare(
      "UPDATE users SET must_change_password = 1, disabled_at = ? WHERE id = ?",
    ).run(T0.toISOString(), user.id);
    expect(queryUsers(db, { q: "flag" }).items[0]).toMatchObject({
      mustChangePassword: true,
      disabledAt: T0.toISOString(),
    });
  });
});

describe("queryLockers", () => {
  it("pages lockers and shows the holder", () => {
    const db = freshDb(12);
    const user = addUser(db, "pemegang@x.id");
    const assigned = assignLocker(
      db,
      { userId: user.id, lockerId: "A03", days: 2, actor: user.id },
      T0,
    );
    expect(assigned.ok).toBe(true);
    const page = queryLockers(db, { size: 5 }, at(1000));
    expect(page.total).toBe(12);
    expect(page.pageCount).toBe(3);
    expect(page.items.map((l) => l.id)).toEqual([
      "A01",
      "A02",
      "A03",
      "A04",
      "A05",
    ]);
    expect(page.items[2]).toMatchObject({
      status: "assigned",
      holder: "pemegang@x.id",
    });
    expect(page.items[0]?.plcAddress).toEqual({ coil: 0, doorInput: 0 });
    expect(
      queryLockers(db, { q: "pemegang" }, at(1000)).items.map((l) => l.id),
    ).toEqual(["A03"]);
    expect(queryLockers(db, { q: "a1", size: 50 }, at(1000)).total).toBe(3);
  });

  it("releases expired rentals before listing", () => {
    const db = freshDb(2);
    const user = addUser(db, "lewat@x.id");
    assignLocker(
      db,
      { userId: user.id, lockerId: "A01", days: 1, actor: user.id },
      T0,
    );
    const later = queryLockers(db, {}, at(3 * DAY));
    expect(later.items[0]).toMatchObject({ status: "available", holder: null });
  });

  it("sorts by status and falls back on unknown keys", () => {
    const db = freshDb(3);
    const byLabel = queryLockers(db, { sort: "label", dir: "desc" }, T0);
    expect(byLabel.items.map((l) => l.id)).toEqual(["A03", "A02", "A01"]);
    expect(queryLockers(db, { sort: "coil" }, T0).sort).toBe("id");
  });
});

describe("listUserOptions", () => {
  it("lists active users by name and respects the cap", () => {
    const db = freshDb(1);
    for (const n of ["citra", "Adi", "bayu"]) addUser(db, `${n}@x.id`);
    const off = addUser(db, "off@x.id");
    db.prepare("UPDATE users SET disabled_at = ? WHERE id = ?").run(
      T0.toISOString(),
      off.id,
    );
    expect(listUserOptions(db).map((u) => u.name)).toEqual([
      "Adi",
      "bayu",
      "citra",
    ]);
    expect(listUserOptions(db, 2)).toHaveLength(2);
    expect(listUserOptions(db, 0)).toHaveLength(1);
    expect(listUserOptions(db, 99_999)).toHaveLength(3);
    expect(USER_OPTIONS_LIMIT).toBe(200);
  });
});
