// Demo data for `pnpm demo` only: eight demo users with barcodes and the six
// lockers A01..A06 in a believable state, written through the real core
// functions (scanBarcode, the PLC command path, door readings) with a
// back-dated clock, so assignments, events and audit rows are real rows.
// Runs only while the database has no non-admin user, and never in
// production.
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// DEMO_PASSWORD overrides it, for a demo that is reachable from the internet.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? "demo-12345";
// The site default; SEED_LOCKERS still wins when set (core caps it at 6).
const DEFAULT_LOCKERS = 6;
// Heartbeat owner of the seed's fake PLC loop, released at the end so the
// real loop of the web process takes over at once.
const SEED_OWNER = "demo-seed";
// How long the fake PLC takes to report a door after an unlock or a close.
const DOOR_OPEN_DELAY = 2 * 1000;
const DOOR_CLOSE_DELAY = 40 * 1000;

/** Days ago each demo user registered, demo1 first. */
const REGISTERED_AGO = [12, 10, 9, 6, 5, 3, 2, 1].map((d) => d * DAY);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function demoDbPath(env = process.env) {
  return env.LOKER_DB_PATH
    ? path.resolve(env.LOKER_DB_PATH)
    : path.join(root, "data", "loker.db");
}

/**
 * Station scans, oldest first. `close: true` means the door is opened and
 * closed again afterwards (Simpan -> stored, Ambil -> released). Without it
 * the door is left as it was, so the PLC simulator starting later does not
 * see an open -> closed change and the phase stays as seeded.
 *
 * Result: A01 and A02 stored, A03 depositing, A04 retrieving, A05 used and
 * released yesterday, A06 never used.
 */
const SCANS = [
  { user: 1, intent: "store", locker: "A01", ago: 2 * DAY, close: true },
  { user: 5, intent: "store", locker: "A05", ago: 30 * HOUR, close: true },
  { user: 4, intent: "store", locker: "A04", ago: 26 * HOUR, close: true },
  { user: 5, intent: "retrieve", ago: 12 * HOUR, close: true },
  { user: 2, intent: "store", locker: "A02", ago: 6 * HOUR, close: true },
  { user: 4, intent: "retrieve", ago: 1 * MINUTE },
  { user: 3, intent: "store", locker: "A03", ago: 3 * MINUTE },
].sort((a, b) => b.ago - a.ago);

/** What the PLC loop would do with the unlock the scan queued. */
function runPlc(core, db, at) {
  for (const command of core.takePendingCommands(db, at)) {
    if (core.markCommandSent(db, command.id, at)) {
      core.finishCommand(db, command.id, { ok: true }, at);
    }
  }
}

function playScan(core, db, barcode, scan, at) {
  core.recordHeartbeat(db, true, at, SEED_OWNER);
  const result = core.scanBarcode(
    db,
    barcode,
    scan.intent,
    scan.locker ?? null,
    at,
  );
  if (!result.ok) return false;
  runPlc(core, db, at);
  if (scan.close) {
    const lockerId = result.value.lockerId;
    const opened = new Date(at.getTime() + DOOR_OPEN_DELAY);
    const closed = new Date(at.getTime() + DOOR_CLOSE_DELAY);
    core.applyDoorStates(db, [{ lockerId, door: "open" }], opened);
    core.applyDoorStates(db, [{ lockerId, door: "closed" }], closed);
  }
  return true;
}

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
      at(14 * DAY),
    );
    const others = db
      .prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'user'")
      .get();
    if (others.n > 0) return { seeded: false };

    const passwordHash = await core.hashPassword(DEMO_PASSWORD);
    const users = new Map();
    REGISTERED_AGO.forEach((ago, index) => {
      const n = index + 1;
      const created = core.createUser(
        db,
        {
          email: `demo${n}@loker.local`,
          name: `Demo ${n}`,
          passwordHash,
          role: "user",
        },
        at(ago),
      );
      if (created.ok) users.set(n, created.value);
    });

    let scans = 0;
    for (const scan of SCANS) {
      const user = users.get(scan.user);
      if (user && playScan(core, db, user.barcode, scan, at(scan.ago))) {
        scans++;
      }
    }
    core.releasePlcRuntime(db, SEED_OWNER);
    return { seeded: true, users: users.size, scans };
  } finally {
    db.close();
  }
}
