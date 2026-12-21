import {
  DEFAULT_DOOR_BYTE,
  DEFAULT_OCCUPIED_BYTE,
  DEFAULT_STORE_BYTE,
  DEFAULT_TAKE_BYTE,
} from "@loker/drivers";
import { NodeS7Link, merkerByteAddress, type S7Endpoint } from "./s7-client.js";

/** Read-only view of the PLC the probe needs; never writes. */
export interface ProbeLink {
  connect(): Promise<void>;
  readMerkerBytes(bytes: readonly number[]): Promise<number[]>;
  close(): Promise<void>;
}

export type ProbeOptions = {
  readonly endpoint: S7Endpoint;
  readonly store: number;
  readonly take: number;
  readonly door: number;
  readonly occupied: number;
  /** Extra feedback bytes (read only), from repeated --extra-byte. */
  readonly extraBytes?: readonly number[];
};

const DEFAULTS = {
  port: 102,
  rack: 0,
  slot: 1,
  store: DEFAULT_STORE_BYTE,
  take: DEFAULT_TAKE_BYTE,
  door: DEFAULT_DOOR_BYTE,
  occupied: DEFAULT_OCCUPIED_BYTE,
};
const DEFAULT_TIMEOUT_MS = 3000;
const HELP =
  "usage: pnpm s7:probe -- --host IP [--rack 0] [--slot 1] [--port 102] [--store 10] [--take 11] [--door 20] [--occupied 21] [--extra-byte N]... [--timeout 3000]";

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
  const extra: string[] = [];
  const args = argv.filter((a) => a !== "--");
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    if (!key?.startsWith("--")) throw new Error(`unexpected "${key}"\n${HELP}`);
    if (key === "--extra-byte") extra.push(args[i + 1] ?? "");
    else flags.set(key.slice(2), args[i + 1] ?? "");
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
    store: num("store", 0),
    take: num("take", 0),
    door: num("door", 0),
    occupied: num("occupied", 0),
    extraBytes: [...new Set(extra.map((raw) => toInt("extra-byte", raw, 0)))],
  };
}

function describeByte(value: number): string {
  const hex = value.toString(16).toUpperCase().padStart(2, "0");
  return `${value} (0x${hex}, ${value.toString(2).padStart(8, "0")})`;
}

/**
 * Connects and reads the four Merker bytes once (each item on its own
 * connection, so one bad item cannot hide the others) and prints one OK or
 * FAIL line per item. It never writes. Returns the exit code: 0 when every
 * item read, 1 otherwise.
 */
export async function runProbe(
  options: ProbeOptions,
  makeLink: (endpoint: S7Endpoint) => ProbeLink,
  print: (line: string) => void,
): Promise<number> {
  const { endpoint } = options;
  print(
    `S7 probe ${endpoint.host}:${endpoint.port} rack ${endpoint.rack} slot ${endpoint.slot} (read only)`,
  );
  const items = [
    { name: "Store cmd", byte: options.store },
    { name: "Take cmd ", byte: options.take },
    { name: "Door     ", byte: options.door },
    { name: "Occupied ", byte: options.occupied },
    ...(options.extraBytes ?? []).map((byte) => ({ name: "Extra    ", byte })),
  ];
  print(`items: ${items.map((i) => merkerByteAddress(i.byte)).join(", ")}`);
  let failed = false;
  for (const { name, byte } of items) {
    const item = merkerByteAddress(byte);
    const link = makeLink(endpoint);
    try {
      await link.connect();
      const [value = 0] = await link.readMerkerBytes([byte]);
      print(`OK   ${name} ${item} = ${describeByte(value)}`);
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
