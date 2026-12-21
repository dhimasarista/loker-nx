// Measures the production runtime (server.mjs): memory, CPU, startup, latency,
// log volume and a simple load shaped like the VB HMI. Windows (PowerShell/CIM).
//
//   pnpm nx run @loker/web:build
//   node scripts/measure-runtime.mjs [--driver simulated|s7] [--port 3071]
//        [--idle 300] [--load 120] [--sse 1] [--label baseline] [--json out.json]
//
// Optional: MEASURE_NODE_ARGS="--max-old-space-size=256" adds node flags.
// Uses a temporary database and never touches data/loker.db. Pick a port that
// is free: this script starts its own server and stops it at the end.
import { spawn, execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const webDir = path.join(root, "apps", "web");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const driver = arg("driver", "simulated");
const port = Number(arg("port", "3071"));
const idleSec = Number(arg("idle", "300"));
const loadSec = Number(arg("load", "120"));
const sseCount = Number(arg("sse", "1"));
const label = arg("label", "run");
const jsonOut = arg("json", null);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tmp = mkdtempSync(path.join(os.tmpdir(), "loker-measure-"));
const dbPath = path.join(tmp, "loker.db");
const heapFile = path.join(tmp, "heap.json");

function ps(script) {
  return execFileSync(
    "powershell",
    ["-NoProfile", "-NonInteractive", "-Command", script],
    { encoding: "utf8" },
  ).trim();
}

/** Working set, private working set, commit and CPU seconds of a pid. */
function sample(pid) {
  const out = ps(
    `$p=Get-Process -Id ${pid}; $c=Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Filter 'IDProcess=${pid}'; ` +
      `@{ws=$p.WorkingSet64;priv=[int64]$c.WorkingSetPrivate;commit=$p.PrivateMemorySize64;cpu=$p.TotalProcessorTime.TotalSeconds;handles=$p.HandleCount;threads=$p.Threads.Count} | ConvertTo-Json -Compress`,
  );
  return JSON.parse(out);
}

function childCount(pid) {
  return Number(
    ps(
      `(Get-CimInstance Win32_Process | Where-Object { $_.ParentProcessId -eq ${pid} } | Measure-Object).Count`,
    ),
  );
}

const mb = (n) => Math.round((n / 1048576) * 10) / 10;
const round1 = (n) => Math.round(n * 10) / 10;
const heap = () => {
  try {
    return JSON.parse(readFileSync(heapFile, "utf8"));
  } catch {
    return null;
  }
};

const env = {
  ...process.env,
  NODE_ENV: "production",
  PORT: String(port),
  HOSTNAME: "127.0.0.1",
  LOKER_DB_PATH: dbPath,
  BACKUP_DIR: path.join(tmp, "backups"),
  DRIVER: driver,
  ADMIN_EMAIL: "measure@example.test",
  ADMIN_PASSWORD: randomUUID(),
  MEASURE_HEAP_FILE: heapFile,
  NEXT_TELEMETRY_DISABLED: "1",
  ...(driver === "s7" ? { S7_HOST: "127.0.0.1", S7_PORT: "1" } : {}),
};

const t0 = performance.now();
const extraArgs =
  process.env.MEASURE_NODE_ARGS?.split(" ").filter(Boolean) ?? [];
const child = spawn(
  process.execPath,
  [
    "--import",
    pathToFileURL(path.join(root, "scripts", "measure-preload.mjs")).href,
    ...extraArgs,
    "server.mjs",
  ],
  { cwd: webDir, env, stdio: ["ignore", "pipe", "pipe"] },
);
let logBytes = 0;
let logLines = 0;
const count = (chunk) => {
  logBytes += chunk.length;
  logLines += chunk.toString().split("\n").length - 1;
};
child.stdout.on("data", count);
child.stderr.on("data", count);
child.on("exit", (code) => {
  if (!result.done) {
    console.error("server exited early", code);
    process.exit(1);
  }
});
if (process.env.MEASURE_ECHO) {
  child.stdout.pipe(process.stdout);
  child.stderr.pipe(process.stderr);
}

const base = `http://127.0.0.1:${port}`;
const timed = async (url, init) => {
  const s = performance.now();
  const res = await fetch(url, init);
  await res.arrayBuffer();
  return { status: res.status, ms: performance.now() - s };
};

async function waitFirst200() {
  for (;;) {
    try {
      const r = await timed(`${base}/api/hmi/lockers`);
      if (r.status === 200) return;
    } catch {
      // not listening yet
    }
    await sleep(50);
  }
}

function seedSession() {
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA busy_timeout = 5000");
  const user = db.prepare("SELECT id FROM users LIMIT 1").get();
  const token = randomUUID() + randomUUID();
  const id = createHash("sha256").update(token).digest("base64url");
  const now = new Date();
  db.prepare(
    "INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
  ).run(
    id,
    user.id,
    now.toISOString(),
    new Date(now.getTime() + 36e5).toISOString(),
  );
  db.close();
  return token;
}

async function openSse(token, counter) {
  const ctrl = new AbortController();
  const res = await fetch(`${base}/api/events`, {
    headers: { cookie: `loker_session=${token}` },
    signal: ctrl.signal,
  });
  if (res.status !== 200) throw new Error(`SSE status ${res.status}`);
  void (async () => {
    try {
      for await (const chunk of res.body) counter.bytes += chunk.length;
    } catch {
      // aborted at the end
    }
  })();
  return ctrl;
}

const row = (name, s, h) => ({
  name,
  wsMB: mb(s.ws),
  privateWsMB: mb(s.priv),
  commitMB: mb(s.commit),
  heapUsedMB: h ? mb(h.heapUsed) : null,
  heapTotalMB: h ? mb(h.heapTotal) : null,
  externalMB: h ? mb(h.external + h.arrayBuffers) : null,
  handles: s.handles,
  threads: s.threads,
});

const result = { done: false, label, driver, node: process.version };
try {
  await waitFirst200();
  result.startupToFirst200Ms = Math.round(performance.now() - t0);
  const hmi2 = await timed(`${base}/api/hmi/lockers`);
  const login = await timed(`${base}/login`);
  const login2 = await timed(`${base}/login`);
  result.secondHmiRequestMs = round1(hmi2.ms);
  result.loginColdMs = Math.round(login.ms);
  result.loginWarmMs = round1(login2.ms);
  await sleep(5000);

  const rows = [];
  const s1 = sample(child.pid);
  rows.push(row("after start (+5s)", s1, heap()));
  result.childProcesses = childCount(child.pid);

  const logAt1 = { bytes: logBytes, lines: logLines };
  await sleep(idleSec * 1000);
  const s2 = sample(child.pid);
  rows.push(row(`idle ${idleSec}s`, s2, heap()));
  result.cpuIdlePercentOfOneCore = round1(((s2.cpu - s1.cpu) / idleSec) * 100);
  result.logBytesPerHourIdle = Math.round(
    ((logBytes - logAt1.bytes) / idleSec) * 3600,
  );
  result.logLinesPerHourIdle = Math.round(
    ((logLines - logAt1.lines) / idleSec) * 3600,
  );

  if (loadSec > 0) {
    const token = seedSession();
    const sse = { bytes: 0 };
    const streams = [];
    for (let i = 0; i < sseCount; i++) streams.push(await openSse(token, sse));
    const lat = [];
    const loadStart = performance.now();
    let n = 0;
    // The VB HMI: lockers every 3 s, help every 30 s.
    while ((performance.now() - loadStart) / 1000 < loadSec) {
      lat.push((await timed(`${base}/api/hmi/lockers`)).ms);
      if (n++ % 10 === 0) await timed(`${base}/api/hmi/help`);
      await sleep(3000);
    }
    const s3 = sample(child.pid);
    rows.push(row(`load ${loadSec}s (HMI + ${sseCount} SSE)`, s3, heap()));
    result.cpuLoadPercentOfOneCore = round1(
      ((s3.cpu - s2.cpu) / ((performance.now() - loadStart) / 1000)) * 100,
    );
    lat.sort((a, b) => a - b);
    result.hmiPollP50Ms = round1(lat[Math.floor(lat.length / 2)]);
    result.hmiPollMaxMs = round1(lat[lat.length - 1]);
    result.sseBytesPerMinute = Math.round((sse.bytes / loadSec) * 60);
    for (const s of streams) s.abort();
  }
  result.rows = rows;

  const db = new DatabaseSync(dbPath, { readOnly: true });
  const rowsOf = (t) => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
  result.rowCounts = {
    events: rowsOf("events"),
    audit_log: rowsOf("audit_log"),
    rate_limits: rowsOf("rate_limits"),
  };
  db.close();
} finally {
  result.done = true;
  child.kill();
  await sleep(500);
  rmSync(tmp, { recursive: true, force: true });
}
result.done = true;
delete result.done;
const text = JSON.stringify(result, null, 2);
console.log(text);
if (jsonOut) writeFileSync(jsonOut, text);
process.exit(0);
