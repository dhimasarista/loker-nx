import {
  applyDoorStates,
  failInterruptedCommands,
  finishCommand,
  markCommandSent,
  markPlcOffline,
  recordHeartbeat,
  takePendingCommands,
  type CommandOutcome,
  type Database,
  type StoredCommand,
} from "@loker/core";
import type { LockerDriver } from "@loker/drivers";
import { describeError, type Logger } from "./logger.js";
import { realScheduler, type Scheduler } from "./scheduler.js";

export type GatewayOptions = {
  readonly db: Database;
  readonly getDriver: () => Promise<LockerDriver | null>;
  readonly now: () => Date;
  readonly log: Logger;
  readonly pollMs?: number;
  readonly schedule?: Scheduler;
};

export type Gateway = {
  /** One poll. A call while a tick runs joins that tick instead of overlapping. */
  tick(): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
};

/** Implements the loop in the runtime contract (2026-12-05), section Gateway. */
export function createGateway(options: GatewayOptions): Gateway {
  const { db, getDriver, now, log } = options;
  const pollMs = options.pollMs ?? 200;
  const schedule = options.schedule ?? realScheduler;
  /** null until the first read: the first failure also marks the PLC offline. */
  let plcOnline: boolean | null = null;
  let inFlight: Promise<void> | null = null;
  let running = false;
  let cancelTimer: (() => void) | null = null;

  const syncDoors = async (driver: LockerDriver): Promise<void> => {
    const result = await driver.readState();
    if (result.ok) {
      if (plcOnline !== true) log.info("PLC online");
      plcOnline = true;
      applyDoorStates(db, result.states, now());
      return;
    }
    if (plcOnline !== false) {
      markPlcOffline(db, `${result.code}: ${result.message}`, now());
      log.warn("PLC offline", { code: result.code, reason: result.message });
    }
    plcOnline = false;
  };

  const outcomeOf = async (
    driver: LockerDriver,
    command: StoredCommand,
  ): Promise<CommandOutcome> => {
    const result = await driver.unlock(command.lockerId);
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
      outcome = { ok: false, error: "gateway_error" };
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

  const runCommands = async (driver: LockerDriver): Promise<void> => {
    for (const command of takePendingCommands(db, now())) {
      try {
        await runCommand(driver, command);
      } catch (error) {
        log.error("command failed", {
          command: command.id,
          error: describeError(error),
        });
      }
    }
  };

  const runTick = async (): Promise<void> => {
    try {
      const driver = await getDriver();
      recordHeartbeat(db, plcOnline === true, now());
      if (!driver) return;
      await syncDoors(driver);
      await runCommands(driver);
    } catch (error) {
      log.error("tick failed", { error: describeError(error) });
    }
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
      await reconcile();
      log.info("gateway loop started", { pollMs });
      await loop();
    },
    async stop() {
      running = false;
      cancelTimer?.();
      cancelTimer = null;
      await inFlight;
      log.info("gateway loop stopped");
    },
  };
}
