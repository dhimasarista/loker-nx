import net from "node:net";
import type { ModbusServerDriver } from "@loker/drivers";
import { ServerTCP, type IServiceVector } from "modbus-serial";
import type { ModbusServerConfig } from "./config.js";
import { describeError, type Logger } from "./logger.js";
import type { PlcAccess } from "./plc-access.js";
import { realScheduler, type Scheduler } from "./scheduler.js";

/** Wait between attempts to listen after the port was busy or forbidden. */
export const LISTEN_RETRY_MS = 10_000;

export type StartModbusServerOptions = {
  readonly config: ModbusServerConfig;
  /** The unit id we answer to; the server ignores other ids. 0 = any. */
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
 * not, so a bind error is already in the driver (and in the gateway's last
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
  private readonly schedule: Scheduler;
  private server: ServerTCP | null = null;
  private up = false;
  private stopped = false;
  private cancelRetry: (() => void) | null = null;
  private lastFailure: string | null = null;

  constructor(options: StartModbusServerOptions) {
    this.options = options;
    this.allow = new Set(options.config.allow.map(normalizeAddress));
    this.schedule = options.schedule ?? realScheduler;
  }

  listening(): boolean {
    return this.up;
  }

  listen(): Promise<void> {
    const { config, unitId, driver } = this.options;
    return new Promise((resolve) => {
      const server = new ServerTCP(driver.vector as IServiceVector, {
        host: config.host,
        port: config.port,
        unitID: unitId,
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
  }

  private onListening(): void {
    const { config, unitId, driver, log } = this.options;
    this.up = true;
    this.lastFailure = null;
    driver.setListenError(null);
    log.info("modbus server listening", {
      address: `${config.host}:${config.port}`,
      unitId,
      allow: config.allow.length > 0 ? config.allow : "all",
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
      if (this.allow.size === 0 && this.options.access) {
        this.gateData(sock, client, this.options.access);
      }
      sock.on("data", () => driver.noteClient(client));
      sock.once("close", () =>
        log.info("modbus client disconnected", { client }),
      );
    });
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
