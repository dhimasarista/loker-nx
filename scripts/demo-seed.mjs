// Demo data for `pnpm demo` only: eight demo users and seven rentals of
// different lengths, written through the real core functions with a
// back-dated clock, so assignments and audit rows are real rows. Runs only
// while the database has no non-admin user, and never in production.
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// DEMO_PASSWORD overrides it, for a demo that is reachable from the internet.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? "demo-12345";
// Explicit override of the site default (6): the demo rentals below use
// lockers up to A10. SEED_LOCKERS still wins when set.
const DEFAULT_LOCKERS = 12;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function demoDbPath(env = process.env) {
  return env.LOKER_DB_PATH
    ? path.resolve(env.LOKER_DB_PATH)
    : path.join(root, "data", "loker.db");
}

/**
 * Rentals in start order, because each call expires what has already ended
 * at its own clock. `startAgo`, `releaseAgo` and `extendAgo` count back from now.
 */
const RENTALS = [
  { user: 4, locker: "A05", startAgo: 3 * DAY, days: 1 }, // expired
  { user: 2, locker: "A02", startAgo: 30 * HOUR, days: 2 }, // ends in 18 h
  { user: 1, locker: "A01", startAgo: 23 * HOUR, days: 1 }, // ends in 1 h
  {
    user: 6,
    locker: "A08",
    startAgo: 20 * HOUR,
    days: 1,
    releaseAgo: 12 * HOUR,
  },
  { user: 3, locker: "A03", startAgo: 10 * HOUR, days: 3 },
  { user: 7, locker: "A10", startAgo: 8 * HOUR, days: 2 },
  { user: 5, locker: "A07", startAgo: 5 * HOUR, days: 5, extendAgo: 2 * HOUR },
];

export async function seedDemo(dbPath = demoDbPath()) {
  if (process.env.NODE_ENV === "production") return { seeded: false };
  const core = await import("../packages/core/dist/index.js");
  const db = core.openDatabase(dbPath);
  try {
    const now = Date.now();
    const at = (ago) => new Date(now - ago);
    core.seedLockers(
      db,
      Number(process.env.SEED_LOCKERS ?? DEFAULT_LOCKERS),
      at(4 * DAY),
    );
    const others = db
      .prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'user'")
      .get();
    if (others.n > 0) return { seeded: false };

    const passwordHash = await core.hashPassword(DEMO_PASSWORD);
    const ids = new Map();
    for (let i = 1; i <= 8; i++) {
      const created = core.createUser(
        db,
        {
          email: `demo${i}@loker.local`,
          name: `Demo ${i}`,
          passwordHash,
          role: "user",
        },
        at(4 * DAY),
      );
      if (created.ok) ids.set(i, created.value.id);
    }

    let rentals = 0;
    for (const r of RENTALS) {
      const userId = ids.get(r.user);
      if (!userId) continue;
      const result = core.assignLocker(
        db,
        { userId, lockerId: r.locker, days: r.days, actor: userId },
        at(r.startAgo),
      );
      if (!result.ok) continue;
      rentals++;
      if (r.releaseAgo) core.releaseOwnLocker(db, userId, at(r.releaseAgo));
      if (r.extendAgo) core.extendOwnAssignment(db, userId, 1, at(r.extendAgo));
    }
    core.expireAssignments(db, new Date(now));
    return { seeded: true, users: ids.size, rentals };
  } finally {
    db.close();
  }
}
