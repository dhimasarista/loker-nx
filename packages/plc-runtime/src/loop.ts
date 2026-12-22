import {
  applyDoorStates,
  failInterruptedCommands,
  finishCommand,
  finishIoRequest,
  markCommandSent,
  markPlcOffline,
  notifyChange,
  pruneIoRequests,
  recordHeartbeat,
  recordPlcLinkInfo,
  releasePlcRuntime,
  COMMAND_TTL_MS,
  takePendingCommands,
  takePendingIoRequests,
  type CommandOutcome,
  type Database,
  type ExtraFeedbackInfo,
  type PlcLinkInfo,
  type IoOutcome,
  type IoRequest,
  type StoredCommand,
} from "@loker/core";
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import type { LockerDriver, LockerState } from "@loker/drivers";
import { describeError, type Logger } from "./logger.js";
import type { PlcConfig } from "./config.js";
import { createFaultRecorder } from "./fault-events.js";
import { createLatchRelease } from "./latch-release.js";
import type { RawIo } from "./raw-io.js";
import { realScheduler, type Scheduler } from "./scheduler.js";

/** What the loop reports about itself; the rest of PlcLinkInfo it tracks. */
export type PlcIdentity = Pick<PlcLinkInfo, "driver" | "endpoint" | "s7">;

/** Human-readable connection summary from the loop config. */
export function describeIdentity(
  config: Pick<PlcConfig, "driver" | "s7">,
): PlcIdentity {
  if (config.driver === "simulated") {
    return { driver: "simulated", endpoint: "simulator", s7: null };
  }
  const { host, port, rack, slot, ...merker } = config.s7;
  return {
    driver: "s7",
    endpoint: `s7 ${host ?? "?"}:${port} rack ${rack} slot ${slot}`,
    s7: {
      storeByte: merker.storeByte,
      takeByte: merker.takeByte,
      doorByte: merker.doorByte,
      occupiedByte: merker.occupiedByte,
      pulseMs: merker.pulseMs,
      doorDebounceMs: merker.doorDebounceMs,
      doorOpenLevel: merker.doorOpenLevel,
    },
  };
}

/** Finished diagnostic requests are kept this long for the page to read. */
export const IO_REQUEST_KEEP_MS = 10 * 60 * 1000;
const PRUNE_EVERY_MS = 60_000;
/** The stored link info (last exchange time) is refreshed this often. */
export const INFO_REFRESH_MS = 5000;
/**
 * The heartbeat row is rewritten at most this often while nothing changed.
 * Readers call the loop dead after HEARTBEAT_STALE_MS (5 s), so one beat per
 * second keeps a wide margin and writes 5x less than one per 200 ms poll.
 */
export const HEARTBEAT_EVERY_MS = 1000;

export type PlcLoopOptions = {
  readonly db: Database;
  readonly getDriver: () => Promise<LockerDriver | null>;
  readonly now: () => Date;
  readonly log: Logger;
  readonly pollMs?: number;
  readonly schedule?: Scheduler;
  /** Serves the admin Sistem page's slot open and door-bit requests. */
  readonly getRawIo?: () => Promise<RawIo>;
  readonly identity?: PlcIdentity;
  readonly lockersLoaded?: () => number;
  /** DRIVER=s7: the last complete exchange (ISO time), stored with the info. */
  readonly lastExchange?: () => string | null;
  /**
   * DRIVER=s7 with extra feedback signals configured: their current bits.
   * Stored with the info for the Sistem page; fault changes are logged as events.
   */
  readonly extraFeedback?: () => readonly ExtraFeedbackInfo[];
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
  let infoAt = Number.NEGATIVE_INFINITY;
  let reportedExchange: string | null = null;
  let reportedExtra: string | null = null;
  /** The door readings of the last tick; a different one is a change to signal. */
  let doorKey: string | null = null;
  const faults = createFaultRecorder({ db, now, log });
  const latch = createLatchRelease({ db, now, log });
  /** Door readings of the last successful read, for the latch follow-up. */
  let lastStates: readonly LockerState[] = [];
  const extraJson = (): string | null =>
    options.extraFeedback ? JSON.stringify(options.extraFeedback()) : null;
  /** Unlocks of a waitsForAck driver, running beside the loop. */
  let waiting: ReadonlySet<Promise<void>> = new Set();
  const owner =
    options.owner ?? `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
  /** Whether this loop wrote the last heartbeat; false = standing by. */
  let owning: boolean | null = null;
  let beatAt = Number.NEGATIVE_INFINITY;
  let beatOnline: boolean | null = null;
  /** Set by start(): the first owned tick reconciles, then writes the info. */
  let needsReconcile = false;

  const writeInfo = (): void => {
    if (!options.identity) return;
    reportedLockers = options.lockersLoaded?.() ?? 0;
    infoAt = now().getTime();
    reportedExchange = options.lastExchange?.() ?? null;
    reportedExtra = extraJson();
    recordPlcLinkInfo(db, {
      ...options.identity,
      pollMs,
      startedAt,
      lockersLoaded: reportedLockers,
      lastError: lastError?.message ?? null,
      lastErrorAt: lastError?.at ?? null,
      ...(options.lastExchange ? { lastExchangeAt: reportedExchange } : {}),
      ...(options.extraFeedback
        ? { extraFeedback: options.extraFeedback() }
        : {}),
    });
  };

  /** Locker count changed, or the last exchange moved on a while ago. */
  const infoDue = (): boolean => {
    if ((options.lockersLoaded?.() ?? 0) !== reportedLockers) return true;
    if (options.extraFeedback && extraJson() !== reportedExtra) return true;
    if (!options.lastExchange) return false;
    return (
      now().getTime() - infoAt >= INFO_REFRESH_MS &&
      options.lastExchange() !== reportedExchange
    );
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
      lastStates = result.states;
      const key = result.states.map((s) => `${s.lockerId}=${s.door}`).join(",");
      if (key !== doorKey) {
        doorKey = key;
        notifyChange();
      }
      return;
    }
    const reason = `${result.code}: ${result.message}`;
    if (plcOnline !== false) {
      markPlcOffline(db, reason, now());
      doorKey = null;
      notifyChange();
      log.warn("PLC offline", { code: result.code, reason: result.message });
      plcOnline = false;
      lastError = { message: reason, at: now().toISOString() };
      writeInfo();
    } else if (reason !== lastError?.message) {
      // Still offline for a new reason (e.g. refused, then timing out).
      lastError = { message: reason, at: now().toISOString() };
      writeInfo();
    }
  };

  const outcomeOf = async (
    driver: LockerDriver,
    command: StoredCommand,
  ): Promise<CommandOutcome> => {
    const result = driver.waitsForAck
      ? await driver.unlock(
          command.lockerId,
          new Date(command.expiresAt),
          command.intent,
        )
      : await driver.unlock(command.lockerId, undefined, command.intent);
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
    if (outcome.ok && command.intent === "open" && driver.latchesOccupied) {
      latch.watch(command.lockerId);
    }
    notifyChange();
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

  /**
   * Admin Buka on an empty locker: the door is shut again, so pulse take once
   * to clear the PLC's occupied latch and LED. Failure is logged, never retried.
   */
  const releaseLatches = async (driver: LockerDriver): Promise<void> => {
    for (const lockerId of latch.ready(lastStates)) {
      const deadline = new Date(now().getTime() + COMMAND_TTL_MS);
      const job: Promise<void> = driver
        .unlock(lockerId, deadline, "take")
        .then((r) => {
          if (r.ok) log.info("latch released after admin open", { lockerId });
          else log.warn("latch release failed", { lockerId, error: r.code });
        })
        .catch((error: unknown) => {
          log.error("latch release threw", {
            lockerId,
            error: describeError(error),
          });
        })
        .finally(() => {
          const next = new Set(waiting);
          next.delete(job);
          waiting = next;
        });
      waiting = new Set(waiting).add(job);
      if (!driver.waitsForAck) await job;
    }
  };

  const ioOutcome = async (
    io: RawIo,
    request: IoRequest,
  ): Promise<IoOutcome> => {
    try {
      if (request.kind === "write_coil") {
        await io.requestOpen(request.address);
        return { ok: true };
      }
      if (request.kind === "pulse_take") {
        await io.requestTake(request.address);
        return { ok: true };
      }
      if (request.kind === "read_live") {
        const doors = await io.readDoorBits(request.address, request.count);
        const lamps = await io.readLampBits(request.address, request.count);
        return { ok: true, values: [...doors, ...lamps] };
      }
      const values = await io.readDoorBits(request.address, request.count);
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
        if (request.kind === "write_coil" || request.kind === "pulse_take") {
          log.info(
            request.kind === "write_coil"
              ? "open requested from Sistem page"
              : "take requested from Sistem page",
            {
              slot: request.address,
              ...(outcome.ok ? {} : { error: outcome.error }),
            },
          );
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
      if (infoDue()) writeInfo();
      if (driver) {
        await syncDoors(driver);
        if (options.extraFeedback) faults.observe(options.extraFeedback());
        await options.onPlcState?.(
          plcOnline === true,
          lastError?.message ?? null,
        );
        await runCommands(driver);
        await releaseLatches(driver);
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
    const online = plcOnline === true;
    const at = now().getTime();
    // Owner and PLC state unchanged and the last beat is fresh: skip the write.
    if (
      owning === true &&
      online === beatOnline &&
      at - beatAt >= 0 &&
      at - beatAt < HEARTBEAT_EVERY_MS
    ) {
      return true;
    }
    const owned = recordHeartbeat(db, online, now(), owner);
    beatAt = at;
    beatOnline = online;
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
