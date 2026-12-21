import { S7Error, type MerkerBitWrite, type S7Link } from "@loker/drivers";
import NodeS7 from "nodes7";
import {
  describeBadItem,
  responseCodes,
  type S7RequestItem,
} from "./s7-quality.js";

/** Where the PLC answers S7comm (ISO-on-TCP, PUT/GET). */
export type S7Endpoint = {
  readonly host: string;
  readonly port: number;
  readonly rack: number;
  readonly slot: number;
  /** Bound for connect, read and write, each. */
  readonly timeoutMs: number;
};

/** The nodes7 instance surface the link drives (a fake in unit tests). */
export interface NodeS7Connection {
  initiateConnection(
    params: {
      host: string;
      port: number;
      rack: number;
      slot: number;
      timeout: number;
    },
    callback: (error?: unknown) => void,
  ): void;
  addItems(items: string | string[]): void;
  removeItems(items?: string | string[]): void;
  readAllItems(
    callback: (anythingBad: boolean, values: Record<string, unknown>) => void,
  ): void;
  /** 0 = queued; anything else = dropped because a write is running. */
  writeItems(
    items: string | string[],
    values: unknown,
    callback: (anythingBad: boolean) => void,
  ): number;
  connectionCleanup(): void;
  /** nodes7's request packets of the last read; their items keep errCode. */
  readPacketArray?: { itemList?: readonly S7RequestItem[] }[];
  /** nodes7's link state; 4 = connected and the PDU size negotiated. */
  isoConnectionState: number;
}

const BYTE_MASK = 0xff;
const CONNECTED = 4;
/**
 * nodes7 gets a longer timeout than ours, so our own (clearer) timeout
 * error wins and nodes7 never reports a timeout as "bad quality".
 */
const NODES7_GRACE_MS = 500;
/** How often a running request checks that nodes7 still holds the link. */
const CLOSE_CHECK_MS = 25;
/** nodes7 keeps these per connection; all are cleared on dispose. */
const TIMERS = [
  "reconnectTimer",
  "rereadTimer",
  "connectTimeout",
  "PDUTimeout",
  "resetTimeout",
  "dropConnectionTimer",
] as const;
const CALLBACKS = [
  "connectCallback",
  "readDoneCallback",
  "writeDoneCallback",
] as const;

/** nodes7 address of a whole Merker byte: `MB20`. */
export function merkerByteAddress(byte: number): string {
  return `MB${byte}`;
}

/** nodes7 address of one Merker bit: `M10.3`. */
export function merkerBitAddress(byte: number, bit: number): string {
  return `M${byte}.${bit}`;
}

/**
 * S7Link over nodes7. One nodes7 instance per connection: any failure
 * disposes it (socket destroyed, its timers and callbacks cleared) so
 * nodes7's own reconnect logic never runs; the S7 driver decides when to
 * connect again. Every call has its own timeout on top of nodes7's.
 */
export class NodeS7Link implements S7Link {
  private conn: NodeS7Connection | null = null;
  private items: string | null = null;

  constructor(
    private readonly endpoint: S7Endpoint,
    private readonly create: () => NodeS7Connection = () =>
      new NodeS7({ silent: true }),
  ) {}

  async connect(): Promise<void> {
    this.dispose();
    const conn = this.create();
    this.conn = conn;
    const { host, port, rack, slot, timeoutMs } = this.endpoint;
    const where = `${host}:${port} rack ${rack} slot ${slot}`;
    await this.guard(
      conn,
      new Promise<void>((resolve, reject) => {
        conn.initiateConnection(
          { host, port, rack, slot, timeout: timeoutMs + NODES7_GRACE_MS },
          (error) => {
            if (error === undefined || error === null) resolve();
            else
              reject(
                new S7Error(
                  "connect_failed",
                  `S7 connect to ${where} failed: ${errorText(error)}`,
                ),
              );
          },
        );
      }),
      `S7 connect to ${where} timed out after ${timeoutMs} ms`,
      false,
    );
  }

  async readMerkerBytes(bytes: readonly number[]): Promise<number[]> {
    const conn = this.live();
    const addresses = bytes.map(merkerByteAddress);
    const key = addresses.join("|");
    if (key !== this.items) {
      conn.removeItems();
      conn.addItems(addresses);
      this.items = key;
    }
    const values = await this.guard(
      conn,
      new Promise<Record<string, unknown>>((resolve, reject) => {
        conn.readAllItems((bad, read) => {
          if (bad) {
            reject(
              new S7Error(
                "read_failed",
                `S7 read of ${addresses.join(", ")} failed: ${describeQuality(addresses, read, conn)}`,
              ),
            );
          } else resolve(read);
        });
      }),
      `S7 read of ${addresses.join(", ")} timed out after ${this.endpoint.timeoutMs} ms`,
    );
    return addresses.map((address) => {
      const value = values[address];
      if (typeof value !== "number") {
        this.dispose();
        throw new S7Error("read_failed", `S7 read of ${address} gave no byte`);
      }
      return value & BYTE_MASK;
    });
  }

  async writeMerkerBits(writes: readonly MerkerBitWrite[]): Promise<void> {
    const conn = this.live();
    const addresses = writes.map((w) => merkerBitAddress(w.byte, w.bit));
    const label = addresses.join(", ");
    await this.guard(
      conn,
      new Promise<void>((resolve, reject) => {
        // nodes7 writes a bit only for the boolean true; a number 1 writes 0.
        const queued = conn.writeItems(
          addresses,
          writes.map((w) => w.value === true),
          (bad) => {
            if (bad) {
              reject(
                new S7Error(
                  "write_failed",
                  `S7 write of ${label} was refused by the PLC`,
                ),
              );
            } else resolve();
          },
        );
        if (queued !== 0) {
          reject(new S7Error("busy", "an S7 write is still running"));
        }
      }),
      `S7 write of ${label} timed out after ${this.endpoint.timeoutMs} ms`,
    );
  }

  async close(): Promise<void> {
    this.dispose();
  }

  /**
   * The connection, if nodes7 still holds it open. A connection the PLC
   * closed is disposed here: asking nodes7 to read on it would make
   * nodes7 reconnect on its own.
   */
  private live(): NodeS7Connection {
    const conn = this.conn;
    if (conn && conn.isoConnectionState === CONNECTED) return conn;
    this.dispose();
    throw new S7Error("not_connected", "S7 not connected");
  }

  /**
   * Settles within the timeout; any failure disposes the connection. With
   * `watch`, a connection nodes7 sees closing mid-request fails at once
   * instead of waiting out the timeout.
   */
  private async guard<T>(
    conn: NodeS7Connection,
    work: Promise<T>,
    timeoutMessage: string,
    watch = true,
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let watcher: ReturnType<typeof setInterval> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new S7Error("timeout", timeoutMessage)),
        this.endpoint.timeoutMs,
      );
      if (!watch) return;
      watcher = setInterval(() => {
        if (conn.isoConnectionState !== CONNECTED) {
          reject(
            new S7Error("not_connected", "the PLC closed the S7 connection"),
          );
        }
      }, CLOSE_CHECK_MS);
    });
    try {
      return await Promise.race([work, timeout]);
    } catch (error) {
      if (this.conn === conn) this.dispose();
      throw error;
    } finally {
      clearTimeout(timer);
      clearInterval(watcher);
    }
  }

  private dispose(): void {
    const conn = this.conn;
    this.conn = null;
    this.items = null;
    if (!conn) return;
    const fields = conn as unknown as Record<string, unknown>;
    for (const name of TIMERS) {
      clearTimeout(fields[name] as ReturnType<typeof setTimeout> | undefined);
      fields[name] = undefined;
    }
    for (const name of CALLBACKS) fields[name] = undefined;
    try {
      conn.connectionCleanup();
    } catch {
      // A connection that never opened a socket has nothing to clean.
    }
  }
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === "object" && error !== null && "code" in error) {
    return String((error as { code: unknown }).code);
  }
  return String(error);
}

/** nodes7 puts a quality string where a value would be. */
function describeQuality(
  addresses: readonly string[],
  values: Record<string, unknown> | undefined,
  conn: NodeS7Connection,
): string {
  const codes = responseCodes(addresses, conn.readPacketArray);
  const bad = addresses
    .filter((a) => typeof values?.[a] !== "number")
    .map((a) => describeBadItem(a, values?.[a] ?? "no value", codes.get(a)));
  return bad.length > 0 ? `bad quality (${bad.join("; ")})` : "bad quality";
}
