import type { ModbusClient } from "@loker/drivers";
import ModbusSerial from "modbus-serial";
import type { ModbusConfig } from "./config.js";
import { describeError, type Logger } from "./logger.js";

/** The part of `modbus-serial`'s ModbusRTU the adapter uses. */
export interface ModbusMaster {
  readonly isOpen: boolean;
  connectTCP(host: string, options: { port: number }): Promise<void>;
  connectRTUBuffered(
    path: string,
    options: { baudRate: number },
  ): Promise<void>;
  setID(id: number): void;
  setTimeout(ms: number): void;
  writeCoil(address: number, value: boolean): Promise<unknown>;
  readDiscreteInputs(
    address: number,
    length: number,
  ): Promise<{ data: boolean[] }>;
  close(callback?: () => void): void;
  on(event: "error", listener: (error: unknown) => unknown): unknown;
}

export type Backoff = { readonly initialMs: number; readonly maxMs: number };

export const DEFAULT_BACKOFF: Backoff = { initialMs: 1000, maxMs: 10_000 };

/** Extra time on top of the library timeout before our own guard fires. */
const GUARD_MARGIN_MS = 250;

export type ModbusSerialClientOptions = {
  readonly config: ModbusConfig;
  readonly log: Logger;
  readonly createMaster?: () => ModbusMaster;
  readonly clock?: () => number;
  readonly backoff?: Backoff;
};

/**
 * Adapter from `modbus-serial` to the driver's ModbusClient. Connects on
 * first use, and after any failed request drops the connection and
 * reconnects on a later call, waiting 1 s, 2 s, ... up to 10 s between failed
 * attempts. Unplugging and replugging the PLC therefore recovers without a
 * gateway restart. Every call settles within the configured timeout.
 */
export class ModbusSerialClient implements ModbusClient {
  private readonly config: ModbusConfig;
  private readonly log: Logger;
  private readonly createMaster: () => ModbusMaster;
  private readonly clock: () => number;
  private readonly backoff: Backoff;
  private master: ModbusMaster | null = null;
  private connecting: Promise<ModbusMaster> | null = null;
  private retryAt = 0;
  private delayMs: number;

  constructor(options: ModbusSerialClientOptions) {
    this.config = options.config;
    this.log = options.log;
    this.createMaster = options.createMaster ?? createRealMaster;
    this.clock = options.clock ?? Date.now;
    this.backoff = options.backoff ?? DEFAULT_BACKOFF;
    this.delayMs = this.backoff.initialMs;
  }

  async writeCoil(address: number, value: boolean): Promise<void> {
    const master = await this.connection();
    await this.guard(master, master.writeCoil(address, value), "writeCoil");
  }

  async readDiscreteInputs(
    address: number,
    length: number,
  ): Promise<boolean[]> {
    const master = await this.connection();
    const result = await this.guard(
      master,
      master.readDiscreteInputs(address, length),
      "readDiscreteInputs",
    );
    return result.data.slice(0, length);
  }

  close(): void {
    if (this.master) closeQuietly(this.master);
    this.master = null;
  }

  private connection(): Promise<ModbusMaster> {
    if (this.master?.isOpen) return Promise.resolve(this.master);
    this.connecting ??= this.connect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async connect(): Promise<ModbusMaster> {
    const wait = this.retryAt - this.clock();
    if (wait > 0) {
      throw new Error(`modbus reconnect in ${wait} ms`);
    }
    if (this.master) closeQuietly(this.master);
    this.master = null;
    const master = this.createMaster();
    master.on("error", (error) =>
      this.log.warn("modbus port error", { error: describeError(error) }),
    );
    try {
      await withTimeout(this.open(master), this.timeoutMs(), "connect");
      master.setID(this.config.unitId);
      master.setTimeout(this.config.timeoutMs);
    } catch (error) {
      closeQuietly(master);
      this.retryAt = this.clock() + this.delayMs;
      this.log.warn("modbus connect failed", {
        error: describeError(error),
        retryInMs: this.delayMs,
      });
      this.delayMs = Math.min(this.delayMs * 2, this.backoff.maxMs);
      throw error;
    }
    this.master = master;
    this.delayMs = this.backoff.initialMs;
    this.retryAt = 0;
    this.log.info("modbus connected", { transport: this.config.transport });
    return master;
  }

  private open(master: ModbusMaster): Promise<void> {
    const { transport, host, port, serialPath, baud } = this.config;
    if (transport === "tcp") {
      return master.connectTCP(host ?? "", { port });
    }
    return master.connectRTUBuffered(serialPath ?? "", { baudRate: baud });
  }

  private async guard<T>(
    master: ModbusMaster,
    request: Promise<T>,
    label: string,
  ): Promise<T> {
    try {
      return await withTimeout(request, this.timeoutMs(), label);
    } catch (error) {
      // A late reply would confuse the next request; start over.
      if (this.master === master) {
        closeQuietly(master);
        this.master = null;
      }
      throw error;
    }
  }

  private timeoutMs(): number {
    return this.config.timeoutMs + GUARD_MARGIN_MS;
  }
}

export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`modbus ${label} timed out after ${ms} ms`)),
      ms,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function closeQuietly(master: ModbusMaster): void {
  try {
    master.close(() => undefined);
  } catch {
    // Closing a port that never opened throws; there is nothing to release.
  }
}

function createRealMaster(): ModbusMaster {
  return new ModbusSerial.default();
}
