import { NodeS7Link, wordAddress, type S7Endpoint } from "./s7-client.js";

/** Read-only view of the PLC the probe needs; never writes. */
export interface ProbeLink {
  connect(): Promise<void>;
  readWords(db: number, offsets: readonly number[]): Promise<number[]>;
  close(): Promise<void>;
}

export type ProbeOptions = {
  readonly endpoint: S7Endpoint;
  readonly db: number;
  readonly cmd: number;
  readonly fb: number;
};

const DEFAULTS = { port: 102, rack: 0, slot: 1, db: 10, cmd: 0, fb: 2 };
const DEFAULT_TIMEOUT_MS = 3000;
const HELP =
  "usage: pnpm s7:probe -- --host IP [--db 10] [--rack 0] [--slot 1] [--cmd 0] [--fb 2] [--port 102] [--timeout 3000]";

function toInt(name: string, raw: string | undefined, min: number): number {
  const value = Number(raw);
  if (raw === undefined || !Number.isInteger(value) || value < min) {
    throw new Error(`--${name} needs an integer >= ${min}`);
  }
  return value;
}

/** Parses argv (after the script name). Throws an Error with the usage text. */
export function parseProbeArgs(argv: readonly string[]): ProbeOptions {
  const flags = new Map<string, string>();
  const args = argv.filter((a) => a !== "--");
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    if (!key?.startsWith("--")) throw new Error(`unexpected "${key}"\n${HELP}`);
    flags.set(key.slice(2), args[i + 1] ?? "");
  }
  const host = flags.get("host");
  if (!host) throw new Error(`--host is required\n${HELP}`);
  const num = (name: keyof typeof DEFAULTS, min: number) =>
    flags.has(name) ? toInt(name, flags.get(name), min) : DEFAULTS[name];
  return {
    endpoint: {
      host,
      port: num("port", 1),
      rack: num("rack", 0),
      slot: num("slot", 0),
      timeoutMs: flags.has("timeout")
        ? toInt("timeout", flags.get("timeout"), 1)
        : DEFAULT_TIMEOUT_MS,
    },
    db: num("db", 1),
    cmd: num("cmd", 0),
    fb: num("fb", 0),
  };
}

function hex16(value: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(4, "0")}`;
}

/**
 * Connects and reads Cmd and Fb once (each item on its own connection, so
 * one bad item cannot hide the other) and prints the result. Returns the
 * exit code: 0 when every item read, 1 otherwise.
 */
export async function runProbe(
  options: ProbeOptions,
  makeLink: (endpoint: S7Endpoint) => ProbeLink,
  print: (line: string) => void,
): Promise<number> {
  const { endpoint, db } = options;
  print(
    `S7 probe ${endpoint.host}:${endpoint.port} rack ${endpoint.rack} slot ${endpoint.slot} (read only)`,
  );
  const items = [
    { name: "Cmd", offset: options.cmd },
    { name: "Fb", offset: options.fb },
  ];
  print(`items: ${items.map((i) => wordAddress(db, i.offset)).join(", ")}`);
  let failed = false;
  for (const { name, offset } of items) {
    const item = wordAddress(db, offset);
    const link = makeLink(endpoint);
    try {
      await link.connect();
      const [value = 0] = await link.readWords(db, [offset]);
      print(`OK   ${name} ${item} = ${value} (${hex16(value)})`);
    } catch (error) {
      failed = true;
      const text = error instanceof Error ? error.message : String(error);
      print(`FAIL ${name} ${item}: ${text}`);
    } finally {
      await link.close();
    }
  }
  print(failed ? "result: FAILED" : "result: OK");
  return failed ? 1 : 0;
}

export function makeNodeS7Link(endpoint: S7Endpoint): ProbeLink {
  return new NodeS7Link(endpoint);
}
