// Bench Modbus server for PLC programmers: behaves like loker-nx on the v2
// register map (docs/spesifikasi-register-plc.md) so the PLC program can be
// tried before the real system speaks v2. It is a test tool, not part of the
// product.
//
//   node scripts/plc-bench-server.mjs [--port 502] [--host 0.0.0.0] [--unit 1]
//
// Registers (protocol addresses): HR0 = CMD (this server writes),
// HR1 = FB (the PLC writes). Console commands: open <1-6|all>, use <1-6> on|off,
// status, help, quit.
import { createRequire } from "node:module";
import readline from "node:readline";

// Inside the repo modbus-serial comes from packages/plc-runtime; as a loose copy
// (docs/plc bundle) it comes from `npm install modbus-serial` next to this file.
function loadModbus() {
  try {
    return createRequire(
      new URL("../packages/plc-runtime/package.json", import.meta.url),
    )("modbus-serial");
  } catch {
    return createRequire(import.meta.url)("modbus-serial");
  }
}
const { ServerTCP } = loadModbus();

const LOCKERS = 6;
const SYS_HB_BIT = 15;
const REQ_TIMEOUT_MS = 15_000;
const LINK_TIMEOUT_MS = 10_000;

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const port = Number(arg("port", "502"));
const host = arg("host", "0.0.0.0");
const unit = Number(arg("unit", "1"));

const bit = (word, n) => (word >> n) & 1;
const setBit = (word, n, on) => (on ? word | (1 << n) : word & ~(1 << n));
const reqBit = (n) => 2 * (n - 1);
const useBit = (n) => 2 * (n - 1) + 1;
const ackBit = (n) => 2 * (n - 1);
const doorBit = (n) => 2 * (n - 1) + 1;
const hex = (w) => "0x" + w.toString(16).toUpperCase().padStart(4, "0");
const label = (n) => `A0${n}`;
const stamp = () => new Date().toTimeString().slice(0, 8);
const log = (text) => console.log(`${stamp()}  ${text}`);

let cmd = 0; // holding register 0, owned by this server
let fb = 0; // holding register 1, owned by the PLC
let sysHb = false;
const reqSince = new Array(LOCKERS + 1).fill(0);
let lastRead = 0;
let lastWrite = 0;
let lastPlcHbChange = 0;
let lastPlcHb = 0;
let plcLinkWarned = false;
let plcHbWarned = false;
let seenWrongUnit = new Set();

function checkUnit(unitId) {
  if (unitId === unit || unitId === 255) return;
  if (!seenWrongUnit.has(unitId)) {
    seenWrongUnit.add(unitId);
    log(
      `WARNING  request with unit id ${unitId}; loker-nx answers ${unit} and 255 only`,
    );
  }
}

const vector = {
  getHoldingRegister: (address, unitId) => {
    checkUnit(unitId);
    if (address === 0 || address === 1) lastRead = Date.now();
    if (address === 0) return cmd;
    if (address === 1) return fb;
    return 0;
  },
  getInputRegister: () => 0,
  getCoil: () => false,
  setRegister: (address, value, unitId) => {
    checkUnit(unitId);
    if (address !== 1) {
      log(
        `WARNING  PLC wrote register ${address}; only register 1 (FB) is writable, ignored`,
      );
      return;
    }
    lastWrite = Date.now();
    onFb(value & 0xffff);
  },
  setCoil: () => {},
};

function onFb(next) {
  const prev = fb;
  fb = next;
  if (bit(next, 15) !== bit(prev, 15)) {
    lastPlcHbChange = Date.now();
    plcHbWarned = false;
  }
  for (let n = 1; n <= LOCKERS; n++) {
    if (bit(next, doorBit(n)) !== bit(prev, doorBit(n))) {
      log(`door ${label(n)} ${bit(next, doorBit(n)) ? "OPEN" : "closed"}`);
    }
    if (bit(next, ackBit(n)) !== bit(prev, ackBit(n))) {
      log(`ack  ${label(n)} ${bit(next, ackBit(n)) ? "ACK=1" : "ACK=0"}`);
    }
    // loker-nx rule: REQ goes back to 0 as soon as ACK = 1 is seen.
    if (bit(next, ackBit(n)) && bit(cmd, reqBit(n))) {
      cmd = setBit(cmd, reqBit(n), false);
      log(`open ${label(n)} done: OPEN_REQ cleared after ACK`);
    }
  }
}

setInterval(() => {
  sysHb = !sysHb;
  cmd = setBit(cmd, SYS_HB_BIT, sysHb);
  const now = Date.now();
  for (let n = 1; n <= LOCKERS; n++) {
    if (bit(cmd, reqBit(n)) && now - reqSince[n] > REQ_TIMEOUT_MS) {
      cmd = setBit(cmd, reqBit(n), false);
      log(
        `open ${label(n)} FAILED: no ACK within ${REQ_TIMEOUT_MS / 1000} s, OPEN_REQ cleared`,
      );
    }
  }
  const idle = lastRead && now - lastRead > LINK_TIMEOUT_MS;
  if (idle && !plcLinkWarned) {
    plcLinkWarned = true;
    log("PLC LINK LOST: no read of CMD for 10 s");
  } else if (!idle && plcLinkWarned) {
    plcLinkWarned = false;
    log("PLC link back");
  }
  if (
    lastPlcHbChange &&
    now - lastPlcHbChange > LINK_TIMEOUT_MS &&
    !plcHbWarned
  ) {
    plcHbWarned = true;
    log("PLC NOT RESPONDING: PLC_HB (FB bit 15) has not changed for 10 s");
  }
}, 1000);

function status() {
  console.log(`\n  CMD (HR0) = ${hex(cmd)}   FB (HR1) = ${hex(fb)}`);
  console.log("  locker  OPEN_REQ  IN_USE  OPEN_ACK  DOOR_OPEN");
  for (let n = 1; n <= LOCKERS; n++) {
    console.log(
      `  ${label(n)}     ${bit(cmd, reqBit(n))}         ${bit(cmd, useBit(n))}       ${bit(fb, ackBit(n))}         ${bit(fb, doorBit(n))}`,
    );
  }
  console.log(
    `  SYS_HB=${bit(cmd, 15)}  PLC_HB=${bit(fb, 15)}  last read ${lastRead ? Math.round((Date.now() - lastRead) / 1000) + " s ago" : "never"}  last write ${lastWrite ? Math.round((Date.now() - lastWrite) / 1000) + " s ago" : "never"}\n`,
  );
}

function help() {
  console.log(
    "\n  open <1-6|all>      request that locker(s) be opened (sets OPEN_REQ)\n  use <1-6> on|off    set IN_USE (the LED of that locker)\n  status              show CMD, FB and every bit\n  quit\n",
  );
}

function handle(line) {
  const [command, a, b] = line.trim().toLowerCase().split(/\s+/);
  if (!command) return;
  if (command === "status") return status();
  if (command === "help" || command === "?") return help();
  if (command === "quit" || command === "exit") process.exit(0);
  if (command === "open") {
    const targets =
      a === "all"
        ? [1, 2, 3, 4, 5, 6]
        : [Number(a)].filter((n) => n >= 1 && n <= LOCKERS);
    if (targets.length === 0) return console.log("  usage: open <1-6|all>");
    for (const n of targets) {
      cmd = setBit(cmd, reqBit(n), true);
      reqSince[n] = Date.now();
      log(`open ${label(n)} requested: OPEN_REQ = 1`);
    }
    return;
  }
  if (command === "use") {
    const n = Number(a);
    if (!(n >= 1 && n <= LOCKERS) || !["on", "off"].includes(b))
      return console.log("  usage: use <1-6> on|off");
    cmd = setBit(cmd, useBit(n), b === "on");
    return log(`${label(n)} IN_USE = ${b === "on" ? 1 : 0}`);
  }
  console.log("  unknown command, type help");
}

const server = new ServerTCP(vector, { host, port, unitID: 255 });
server.on("socketError", (error) => log(`socket error: ${error.message}`));
server.on("serverError", (error) => {
  log(`SERVER ERROR: ${error.message}`);
  if (error.code === "EADDRINUSE" || error.code === "EACCES") {
    log(
      "Port busy or not allowed. Stop loker-nx in modbus-server mode or use --port 1502.",
    );
    process.exit(1);
  }
});
server.on("initialized", () => {
  log(`bench server listening on ${host}:${port}, unit id ${unit} (and 255)`);
  log("registers: HR0 = CMD (server), HR1 = FB (PLC). Type help.");
});

readline.createInterface({ input: process.stdin }).on("line", handle);
