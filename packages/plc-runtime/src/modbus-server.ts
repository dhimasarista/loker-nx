import net from "node:net";
import type { ModbusServerDriver } from "@loker/drivers";
import { ServerTCP, type IServiceVector } from "modbus-serial";
import type { ModbusServerConfig } from "./config.js";
import { describeError, type Logger } from "./logger.js";
import type { PlcAccess } from "./plc-access.js";
import { realScheduler, type Scheduler } from "./scheduler.js";

/** Wait between attempts to listen after the port was busy or forbidden. */
export const LISTEN_RETRY_MS = 10_000;
/** Modbus TCP "no unit addressing" id, sent by clients that do not route. */
export const UNIT_ID_ANY = 255;
/** MBAP length field: unit id + PDU, at most 253 PDU bytes. */
const MAX_MBAP_LENGTH = 254;
const MIN_MBAP_LENGTH = 2;
const MBAP_HEADER = 6;

export type StartModbusServerOptions = {
  readonly config: ModbusServerConfig;
  /**
   * The unit id we answer to, and 255 as well. Requests for other ids get
   * no reply. 0 or 255 here, or config.unitAny, answers every id.
   */
  readonly unitId: number;
  readonly driver: ModbusServerDriver;
  readonly log: Logger;
  readonly retryMs?: number;
  readonly schedule?: Scheduler;
  /**
   * Admin approval per client IP. Ignored when config.allow is set: the
   * static list is an override and decides alone. Without both, every
   * client is served.
   */
  readonly access?: PlcAccess;
};

export type ModbusServerHost = {
  listening(): boolean;
  close(): Promise<void>;
};

/**
 * Listens as a Modbus TCP server for the PLC client and answers from the
 * driver's register view. Resolves after the first attempt, listening or
 * not, so a bind error is already in the driver (and in the runtime's last
 * error) when the loop starts. A failed bind is logged and retried; it never
 * throws or exits.
 */
export async function startModbusServer(
  options: StartModbusServerOptions,
): Promise<ModbusServerHost> {
  const host = new Host(options);
  await host.listen();
  return host;
}

class Host implements ModbusServerHost {
  private readonly options: StartModbusServerOptions;
  private readonly allow: ReadonlySet<string>;
  /** null = every unit id is answered. */
  private readonly units: ReadonlySet<number> | null;
  private readonly schedule: Scheduler;
  private server: ServerTCP | null = null;
  private up = false;
  private stopped = false;
  private cancelRetry: (() => void) | null = null;
  private lastFailure: string | null = null;
  /** Settles when an accepted client's socket has closed and been logged. */
  private readonly openClients = new Set<Promise<void>>();

  constructor(options: StartModbusServerOptions) {
    this.options = options;
    this.allow = new Set(options.config.allow.map(normalizeAddress));
    this.units = acceptedUnits(options.unitId, options.config.unitAny);
    this.schedule = options.schedule ?? realScheduler;
  }

  listening(): boolean {
    return this.up;
  }

  listen(): Promise<void> {
    const { config, driver } = this.options;
    return new Promise((resolve) => {
      // The server answers every id; filterUnits() drops the others first.
      const server = new ServerTCP(driver.vector as IServiceVector, {
        host: config.host,
        port: config.port,
        unitID: UNIT_ID_ANY,
      });
      this.server = server;
      this.guard(server);
      server.on("initialized", () => {
        this.onListening();
        resolve();
      });
      server.on("serverError", (error) => {
        this.onServerError(server, error);
        resolve();
      });
      server.on("socketError", (error) => {
        this.options.log.warn("modbus client socket error", {
          error: describeError(error),
        });
      });
    });
  }

  async close(): Promise<void> {
    this.stopped = true;
    this.cancelRetry?.();
    this.cancelRetry = null;
    const server = this.server;
    this.server = null;
    this.up = false;
    if (server) await closeServer(server);
    // The server's close callback runs before its destroyed sockets emit
    // "close", so wait for them: nothing is logged after the host is closed.
    await Promise.all([...this.openClients]);
  }

  private onListening(): void {
    const { config, unitId, driver, log } = this.options;
    this.up = true;
    this.lastFailure = null;
    driver.setListenError(null);
    log.info("modbus server listening", {
      address: `${config.host}:${config.port}`,
      unitId,
      units: this.units ? [...this.units] : "any",
      allow:
        config.allow.length > 0
          ? config.allow
          : this.options.access
            ? "approved clients"
            : "all",
    });
  }

  private onServerError(server: ServerTCP, error: unknown): void {
    const { config, driver, log } = this.options;
    const retryMs = this.options.retryMs ?? LISTEN_RETRY_MS;
    const message = `modbus server cannot listen on ${config.host}:${config.port}: ${describeError(error)}`;
    this.up = false;
    driver.setListenError(message);
    const context = { error: describeError(error), retryInMs: retryMs };
    if (message === this.lastFailure)
      log.warn("modbus server listen retry failed", context);
    else log.error(message, context);
    this.lastFailure = message;
    if (this.server === server) this.server = null;
    void closeServer(server);
    if (this.stopped) return;
    this.cancelRetry = this.schedule(() => {
      this.cancelRetry = null;
      if (!this.stopped) void this.listen();
    }, retryMs);
  }

  /**
   * Static MODBUS_SERVER_ALLOW drops other clients at connect. Otherwise the
   * approval list gates every chunk of data before the Modbus parser sees it.
   */
  private guard(server: ServerTCP): void {
    const { driver, log } = this.options;
    netServerOf(server).prependListener("connection", (sock: net.Socket) => {
      const client = normalizeAddress(sock.remoteAddress ?? "");
      if (this.allow.size > 0 && !this.allow.has(client)) {
        log.warn("modbus client refused, not in MODBUS_SERVER_ALLOW", {
          client,
        });
        sock.destroy();
        return;
      }
      log.info("modbus client connected", { client });
      // Installed first so it runs after the approval gate below.
      if (this.units) this.filterUnits(sock, client, this.units);
      if (this.allow.size === 0 && this.options.access) {
        this.gateData(sock, client, this.options.access);
      }
      sock.on("data", () => driver.noteClient(client));
      const closed = new Promise<void>((resolve) => {
        sock.once("close", () => {
          log.info("modbus client disconnected", { client });
          resolve();
        });
      });
      this.openClients.add(closed);
      void closed.then(() => this.openClients.delete(closed));
    });
  }

  /**
   * Drops frames for a unit id we do not answer before the Modbus parser
   * sees them, so they get no reply, as on a serial line. Logged once per
   * connection and unit id.
   */
  private filterUnits(
    sock: net.Socket,
    client: string,
    units: ReadonlySet<number>,
  ): void {
    const { log } = this.options;
    const emit = sock.emit.bind(sock) as (...args: unknown[]) => boolean;
    let buffered: Buffer = Buffer.alloc(0);
    const reported = new Set<number>();
    sock.emit = ((event: string | symbol, ...args: unknown[]) => {
      const chunk = args[0];
      if (event !== "data" || !Buffer.isBuffer(chunk)) {
        return emit(event, ...args);
      }
      const split = splitFrames(Buffer.concat([buffered, chunk]), units);
      if (split.broken) {
        log.warn("modbus client sent a malformed frame, disconnected", {
          client,
        });
        sock.destroy();
        return false;
      }
      buffered = split.rest;
      for (const unitId of split.ignored) {
        if (reported.has(unitId)) continue;
        reported.add(unitId);
        log.warn("modbus request for another unit id ignored", {
          client,
          unitId,
          accepted: [...units],
        });
      }
      return split.kept.length > 0 ? emit("data", split.kept) : false;
    }) as typeof sock.emit;
  }

  /**
   * Filters the socket's "data" events. Data from an IP that is not approved
   * is swallowed: no response, nothing reaches the register store. An
   * approved client that gets revoked is disconnected on its next request.
   */
  private gateData(sock: net.Socket, client: string, access: PlcAccess): void {
    const { log } = this.options;
    const emit = sock.emit.bind(sock) as (...args: unknown[]) => boolean;
    let admitted = false;
    sock.emit = ((event: string | symbol, ...args: unknown[]) => {
      if (event !== "data") return emit(event, ...args);
      if (access.isAllowed(client)) {
        admitted = true;
        return emit(event, ...args);
      }
      if (admitted) {
        log.warn("modbus client dropped, approval revoked", { client });
        sock.destroy();
        return false;
      }
      const unitId = unitIdOf(args[0]);
      if (access.attempt(client, unitId)) {
        log.warn("modbus client waiting for approval", { client, unitId });
      }
      return false;
    }) as typeof sock.emit;
  }
}

/**
 * Splits buffered socket data into whole Modbus TCP frames and keeps those
 * for an accepted unit id. `rest` is an incomplete frame to wait on;
 * `broken` means the length field is impossible and the stream is lost.
 */
export function splitFrames(
  data: Buffer,
  units: ReadonlySet<number>,
): {
  readonly kept: Buffer;
  readonly rest: Buffer;
  readonly ignored: readonly number[];
  readonly broken: boolean;
} {
  const kept: Buffer[] = [];
  const ignored: number[] = [];
  let at = 0;
  while (data.length - at >= MBAP_HEADER) {
    const length = data.readUInt16BE(at + 4);
    if (length < MIN_MBAP_LENGTH || length > MAX_MBAP_LENGTH) {
      return {
        kept: Buffer.alloc(0),
        rest: Buffer.alloc(0),
        ignored,
        broken: true,
      };
    }
    const end = at + MBAP_HEADER + length;
    if (end > data.length) break;
    const unitId = data[at + MBAP_HEADER]!;
    if (units.has(unitId)) kept.push(data.subarray(at, end));
    else ignored.push(unitId);
    at = end;
  }
  return {
    kept: Buffer.concat(kept),
    rest: Buffer.from(data.subarray(at)),
    ignored,
    broken: false,
  };
}

/** Unit ids answered for a configured id; null = every id. */
export function acceptedUnits(
  unitId: number,
  any: boolean,
): ReadonlySet<number> | null {
  if (any || unitId === 0 || unitId === UNIT_ID_ANY) return null;
  return new Set([unitId, UNIT_ID_ANY]);
}

/** Unit id is byte 6 of a Modbus TCP frame (after the 7-byte MBAP header start). */
function unitIdOf(chunk: unknown): number | null {
  return Buffer.isBuffer(chunk) && chunk.length > 6 ? chunk[6]! : null;
}

/** ServerTCP keeps its net.Server private; the allow list needs its sockets. */
function netServerOf(server: ServerTCP): net.Server {
  const inner = (server as unknown as { _server?: unknown })._server;
  if (!(inner instanceof net.Server)) {
    throw new Error(
      "modbus-serial ServerTCP has no _server; allow list cannot work",
    );
  }
  return inner;
}

/** "::ffff:10.0.0.5" (IPv4 on a dual-stack socket) is the same client as "10.0.0.5". */
export function normalizeAddress(address: string): string {
  return address.startsWith("::ffff:") ? address.slice(7) : address;
}

function closeServer(server: ServerTCP): Promise<void> {
  return new Promise((resolve) => {
    try {
      server.close(() => resolve());
    } catch {
      // A server that never listened throws on close; nothing to release.
      resolve();
    }
  });
}
