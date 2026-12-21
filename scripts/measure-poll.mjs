// Cost of one PLC loop cycle: SQL statements, CPU time and bytes written to
// the database files per cycle, for the simulated driver on a temp database.
//
//   pnpm nx run @loker/plc-runtime:build
//   node scripts/measure-poll.mjs [--seconds 20] [--pollMs 200]
//
// Statement counts come from wrapping node:sqlite; nothing here touches data/loker.db.
import { createRequire } from "node:module";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { DatabaseSync, StatementSync } from "node:sqlite";
import os from "node:os";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : fallback;
};
const seconds = arg("seconds", 20);
const pollMs = arg("pollMs", 200);

const counts = { run: 0, get: 0, all: 0, exec: 0, writes: 0 };
for (const name of ["run", "get", "all"]) {
  const original = StatementSync.prototype[name];
  StatementSync.prototype[name] = function (...args) {
    counts[name]++;
    if (name === "run" && /^\s*(INSERT|UPDATE|DELETE)/i.test(this.sourceSQL)) {
      const result = original.apply(this, args);
      if (Number(result.changes) > 0) counts.writes++;
      return result;
    }
    return original.apply(this, args);
  };
}
const originalExec = DatabaseSync.prototype.exec;
DatabaseSync.prototype.exec = function (sql) {
  counts.exec++;
  return originalExec.call(this, sql);
};

const requireFromWeb = createRequire(
  path.join(root, "apps", "web", "package.json"),
);
const core = await import(
  pathToFileURL(requireFromWeb.resolve("@loker/core")).href
);
const runtime = await import(
  pathToFileURL(requireFromWeb.resolve("@loker/plc-runtime")).href
);

const tmp = mkdtempSync(path.join(os.tmpdir(), "loker-poll-"));
const dbPath = path.join(tmp, "loker.db");
const db = core.openDatabase(dbPath);
core.seedLockers(db, 6, new Date());
const config = runtime.loadPlcConfig(
  {
    LOKER_DB_PATH: dbPath,
    DRIVER: "simulated",
    POLL_MS: String(pollMs),
    BACKUP_DIR: path.join(tmp, "b"),
  },
  tmp,
);
const writeBytes = () =>
  Number(
    execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-Command",
        `(Get-CimInstance Win32_Process -Filter "ProcessId=${process.pid}").WriteTransferCount`,
      ],
      { encoding: "utf8" },
    ).trim(),
  );
const quiet = { info() {}, warn() {}, error() {} };
const sizeOfDb = () =>
  readdirSync(tmp)
    .filter((f) => f.startsWith("loker.db"))
    .reduce((sum, f) => sum + statSync(path.join(tmp, f)).size, 0);

const handle = await runtime.startPlcRuntime({ db, config, log: quiet });
await new Promise((r) => setTimeout(r, 2000));
const before = { ...counts };
const cpu0 = process.cpuUsage();
const io0 = writeBytes();
const walStart = statSync(path.join(tmp, "loker.db-wal")).mtimeMs;
await new Promise((r) => setTimeout(r, seconds * 1000));
const cpu = process.cpuUsage(cpu0);
const ioBytes = writeBytes() - io0;
const cycles = (seconds * 1000) / pollMs;
const per = (key) =>
  Math.round(((counts[key] - before[key]) / cycles) * 100) / 100;
console.log(
  JSON.stringify(
    {
      pollMs,
      seconds,
      cyclesApprox: cycles,
      perCycle: {
        run: per("run"),
        get: per("get"),
        all: per("all"),
        exec: per("exec"),
        rowWrites: per("writes"),
      },
      cpuMsPerCycle:
        Math.round(((cpu.user + cpu.system) / 1000 / cycles) * 1000) / 1000,
      writeKBPerHour: Math.round((ioBytes / seconds) * 3.6),
      walTouched: statSync(path.join(tmp, "loker.db-wal")).mtimeMs !== walStart,
      dbFilesBytes: sizeOfDb(),
    },
    null,
    2,
  ),
);
await handle.stop();
db.close();
rmSync(tmp, { recursive: true, force: true });
process.exit(0);
