import {
  applyDoorStates,
  failInterruptedCommands,
  finishCommand,
  finishIoRequest,
  markCommandSent,
  markPlcOffline,
  pruneIoRequests,
  recordHeartbeat,
  recordPlcLinkInfo,
  releasePlcRuntime,
  takePendingCommands,
  takePendingIoRequests,
  type CommandOutcome,
  type Database,
  type PlcLinkInfo,
  type IoOutcome,
  type IoRequest,
  type StoredCommand,
} from "@loker/core";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import type { LockerDriver } from "@loker/drivers";
import { describeError, type Logger } from "./logger.js";
import type { PlcConfig, ModbusServerConfig } from "./config.js";
import type { RawIo } from "./raw-io.js";
import { realScheduler, type Scheduler } from "./scheduler.js";

/** What the loop reports about itself; the rest of PlcLinkInfo it tracks. */
export type PlcIdentity = Pick<PlcLinkInfo, "driver" | "endpoint" | "unitId">;

/** Human-readable connection summary from the loop config. */
export function describeIdentity(
  config: Pick<PlcConfig, "driver" | "modbus"> & {
    readonly modbusServer?: Pick<ModbusServerConfig, "host" | "port">;
  },
): PlcIdentity {
  if (config.driver === "simulated") {
    return { driver: "simulated", endpoint: "simulator", unitId: null };
  }
  const m = config.modbus;
  if (config.driver === "modbus-server") {
    const s = config.modbusServer;
    const endpoint = `listen ${s?.host ?? "?"}:${s?.port ?? "?"}`;
    return { driver: "modbus-server", endpoint, unitId: m.unitId };
  }
  const endpoint =
    m.transport === "tcp"
      ? `tcp ${m.host ?? "?"}:${m.port}`
      : `rtu ${m.serialPath ?? "?"} ${m.baud}`;
  return { driver: "modbus", endpoint, unitId: m.unitId };
}

/** Finished diagnostic requests are kept this long for the page to read. */
export const IO_REQUEST_KEEP_MS = 10 * 60 * 1000;
const PRUNE_EVERY_MS = 60_000;

export type PlcLoopOptions = {
  readonly db: Database;
  readonly getDriver: () => Promise<LockerDriver | null>;
  readonly now: () => Date;
  readonly log: Logger;
  readonly pollMs?: number;
  readonly schedule?: Scheduler;
  /** Serves the admin Sistem page's raw coil and input requests. */
  readonly getRawIo?: () => Promise<RawIo>;
  readonly identity?: PlcIdentity;
  readonly lockersLoaded?: () => number;
  /**
   * Run at the start of every tick, e.g. to publish which lockers are in
   * use (IN_USE bits for the PLC's LEDs). A throw is logged, the tick goes on.
   */
  readonly refreshIndicators?: () => void;
  /** Modbus server mode: the PLC client's address, stored with the info. */
  readonly lastClient?: () => string | null;
  /**
   * Who holds the one-loop-per-database slot. Default: host, pid and a
   * random suffix, unique per loop.
   */
  readonly owner?: string;
  /** Told the PLC link state after every read, e.g. to send alert emails. */
  readonly onPlcState?: (
    online: boolean,
    reason: string | null,
  ) => Promise<void>;
};

export type PlcLoop = {
  /** One poll. A call while a tick runs joins that tick instead of overlapping. */
  tick(): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  /**
   * Waits for unlocks still waiting on a PLC ack (waitsForAck drivers). Call
   * after stop() and after the driver was closed, before closing the db.
   */
  drain(): Promise<void>;
};

/** Implements the loop in the runtime contract (2026-12-05), section PLC runtime. */
export function createPlcLoop(options: PlcLoopOptions): PlcLoop {
  const { db, getDriver, now, log } = options;
  const pollMs = options.pollMs ?? 200;
  const schedule = options.schedule ?? realScheduler;
  /** null until the first read: the first failure also marks the PLC offline. */
  let plcOnline: boolean | null = null;
  let inFlight: Promise<void> | null = null;
  let running = false;
  let cancelTimer: (() => void) | null = null;
  const startedAt = now().toISOString();
  let lastError: { message: string; at: string } | null = null;
  let prunedAt = Number.NEGATIVE_INFINITY;
  let reportedLockers: number | null = null;
  /** Unlocks of a waitsForAck driver, running beside the loop. */
  let waiting: ReadonlySet<Promise<void>> = new Set();
  let indicatorsFailing = false;
  const owner =
    options.owner ?? `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
  /** Whether this loop wrote the last heartbeat; false = standing by. */
  let owning: boolean | null = null;
  /** Set by start(): the first owned tick reconciles, then writes the info. */
  let needsReconcile = false;

  const writeInfo = (): void => {
    if (!options.identity) return;
    reportedLockers = options.lockersLoaded?.() ?? 0;
    recordPlcLinkInfo(db, {
      ...options.identity,
      pollMs,
      startedAt,
      lockersLoaded: reportedLockers,
      lastError: lastError?.message ?? null,
      lastErrorAt: lastError?.at ?? null,
      ...(options.lastClient ? { lastClient: options.lastClient() } : {}),
    });
  };

  const refreshIndicators = (): void => {
    if (!options.refreshIndicators) return;
    try {
      options.refreshIndicators();
      indicatorsFailing = false;
    } catch (error) {
      // Once per failure streak: the tick runs every pollMs.
      if (!indicatorsFailing) {
        log.warn("cannot refresh locker indicators", {
          error: describeError(error),
        });
      }
      indicatorsFailing = true;
    }
  };

  const syncDoors = async (driver: LockerDriver): Promise<void> => {
    const result = await driver.readState();
    if (result.ok) {
      if (plcOnline !== true) {
        log.info("PLC online");
        plcOnline = true;
        writeInfo();
      }
      applyDoorStates(db, result.states, now());
      return;
    }
    if (plcOnline !== false) {
      const reason = `${result.code}: ${result.message}`;
      markPlcOffline(db, reason, now());
      log.warn("PLC offline", { code: result.code, reason: result.message });
      plcOnline = false;
      lastError = { message: reason, at: now().toISOString() };
      writeInfo();
    }
  };

  const outcomeOf = async (
    driver: LockerDriver,
    command: StoredCommand,
  ): Promise<CommandOutcome> => {
    const result = driver.waitsForAck
      ? await driver.unlock(command.lockerId, new Date(command.expiresAt))
      : await driver.unlock(command.lockerId);
    if (result.ok) return { ok: true };
    if (result.code !== "io_error") return { ok: false, error: result.code };
    // The write may have reached the PLC; the door tells us whether it did.
    const check = await driver.readState();
    const opened =
      check.ok &&
      check.states.some(
        (s) => s.lockerId === command.lockerId && s.door === "open",
      );
    return opened ? { ok: true } : { ok: false, error: "io_error" };
  };

  const runCommand = async (
    driver: LockerDriver,
    command: StoredCommand,
  ): Promise<void> => {
    if (!markCommandSent(db, command.id, now())) return;
    let outcome: CommandOutcome;
    try {
      outcome = await outcomeOf(driver, command);
    } catch (error) {
      log.error("unlock threw", {
        command: command.id,
        error: describeError(error),
      });
      outcome = { ok: false, error: "runtime_error" };
    }
    finishCommand(db, command.id, outcome, now());
    log.info("command finished", {
      command: command.id,
      locker: command.lockerId,
      ...(outcome.ok
        ? { status: "done" }
        : { status: "failed", error: outcome.error }),
    });
  };

  const runSafely = async (
    driver: LockerDriver,
    command: StoredCommand,
  ): Promise<void> => {
    try {
      await runCommand(driver, command);
    } catch (error) {
      log.error("command failed", {
        command: command.id,
        error: describeError(error),
      });
    }
  };

  /** Sent and left running: the ack may take seconds, the loop must not. */
  const runBeside = (driver: LockerDriver, command: StoredCommand): void => {
    const job: Promise<void> = runSafely(driver, command).finally(() => {
      const next = new Set(waiting);
      next.delete(job);
      waiting = next;
    });
    waiting = new Set(waiting).add(job);
  };

  const runCommands = async (driver: LockerDriver): Promise<void> => {
    for (const command of takePendingCommands(db, now())) {
      if (driver.waitsForAck) runBeside(driver, command);
      else await runSafely(driver, command);
    }
  };

  const ioOutcome = async (
    io: RawIo,
    request: IoRequest,
  ): Promise<IoOutcome> => {
    try {
      if (request.kind === "write_coil") {
        await io.writeCoil(request.address, true);
        return { ok: true };
      }
      const values = await io.readDiscreteInputs(
        request.address,
        request.count,
      );
      return { ok: true, values };
    } catch (error) {
      return { ok: false, error: describeError(error) };
    }
  };

  /** After doors and unlocks, so commissioning never delays a real user. */
  const runIoRequests = async (): Promise<void> => {
    if (!options.getRawIo) return;
    const pending = takePendingIoRequests(db, now());
    if (pending.length > 0) {
      const io = await options.getRawIo();
      for (const request of pending) {
        const outcome = await ioOutcome(io, request);
        finishIoRequest(db, request.id, outcome, now());
        if (request.kind === "write_coil") {
          log.info("coil pulsed from Sistem page", {
            coil: request.address,
            ...(outcome.ok ? {} : { error: outcome.error }),
          });
        }
      }
    }
    if (now().getTime() - prunedAt >= PRUNE_EVERY_MS) {
      prunedAt = now().getTime();
      pruneIoRequests(db, new Date(prunedAt - IO_REQUEST_KEEP_MS));
    }
  };

  const runTick = async (): Promise<void> => {
    try {
      if (!claim()) return;
      if (needsReconcile) {
        needsReconcile = false;
        await reconcile();
        writeInfo();
      }
      const driver = await getDriver();
      refreshIndicators();
      if ((options.lockersLoaded?.() ?? 0) !== reportedLockers) writeInfo();
      if (driver) {
        await syncDoors(driver);
        await options.onPlcState?.(
          plcOnline === true,
          lastError?.message ?? null,
        );
        await runCommands(driver);
      }
      await runIoRequests();
    } catch (error) {
      log.error("tick failed", { error: describeError(error) });
    }
  };

  /**
   * Heartbeat, unless another runtime beats on this database: then this
   * one touches nothing (no doors, commands, info) until that one stops.
   */
  const claim = (): boolean => {
    const owned = recordHeartbeat(db, plcOnline === true, now(), owner);
    if (owned !== owning) {
      if (!owned) {
        log.error(
          "another PLC runtime is active on this database, standing by",
          { owner },
        );
      } else if (owning === false) {
        log.info("PLC runtime took over the database", { owner });
      }
      owning = owned;
    }
    return owned;
  };

  const tick = (): Promise<void> => {
    inFlight ??= runTick().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };

  const loop = async (): Promise<void> => {
    cancelTimer = null;
    if (!running) return;
    await tick();
    if (running) cancelTimer = schedule(() => void loop(), pollMs);
  };

  const reconcile = async (): Promise<void> => {
    try {
      const failed = failInterruptedCommands(db, now());
      if (failed > 0) log.warn("closed interrupted commands", { failed });
      const driver = await getDriver();
      if (driver) await syncDoors(driver);
    } catch (error) {
      log.error("start-up reconcile failed", { error: describeError(error) });
    }
  };

  return {
    tick,
    async start() {
      if (running) return;
      running = true;
      needsReconcile = true;
      log.info("PLC loop started", { pollMs });
      await loop();
    },
    async stop() {
      running = false;
      cancelTimer?.();
      cancelTimer = null;
      await inFlight;
      if (owning) {
        try {
          releasePlcRuntime(db, owner);
        } catch (error) {
          log.warn("cannot release the PLC loop slot", {
            error: describeError(error),
          });
        }
        owning = null;
      }
      log.info("PLC loop stopped");
    },
    async drain() {
      await Promise.all([...waiting]);
    },
  };
}
