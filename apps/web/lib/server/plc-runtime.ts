import type { PlcRuntime } from "@loker/plc-runtime";
import { dbReady } from "./db";
import { getMailer } from "./mail";
import { effectivePlcConfig } from "./plc-settings-service";

type Holder = {
  /** The one runtime of this process; null when it could not start. */
  __lokerPlcRuntime?: Promise<PlcRuntime | null>;
  __lokerPlcSignals?: boolean;
};

const holder = globalThis as typeof globalThis & Holder;

/** How long a stop on shutdown may take before the process exits anyway. */
export const STOP_TIMEOUT_MS = 5000;

async function start(): Promise<PlcRuntime | null> {
  try {
    const db = await dbReady();
    const config = effectivePlcConfig(db);
    // Loaded here, not at the top: the PLC runtime stays out of every route.
    const { startPlcRuntime } = await import("@loker/plc-runtime");
    return await startPlcRuntime({ db, config, mailer: getMailer() });
  } catch (error) {
    console.error("[loker] PLC runtime not started:", error);
    return null;
  }
}

/**
 * Starts the PLC runtime once per server process. A second call, also from
 * a module re-evaluated by dev HMR, gets the same instance: the globalThis
 * slot survives re-evaluation, so the PLC never gets two S7 connections
 * from one process.
 */
export function startPlcRuntimeOnce(): Promise<PlcRuntime | null> {
  holder.__lokerPlcRuntime ??= start();
  return holder.__lokerPlcRuntime;
}

/** Applies saved connection settings: stop, drop the S7 link, start again. */
export async function restartPlcRuntime(): Promise<PlcRuntime | null> {
  await stopPlcRuntime();
  return startPlcRuntimeOnce();
}

/** Stops the runtime (closing the S7 connection) and clears the slot. */
export async function stopPlcRuntime(): Promise<void> {
  const current = holder.__lokerPlcRuntime;
  delete holder.__lokerPlcRuntime;
  const runtime = await current;
  await runtime?.stop();
}

/**
 * On SIGINT or SIGTERM (Ctrl+C, WinSW stop, `next dev` exit) stop the
 * runtime, then exit. Installed once per process.
 */
export function stopPlcRuntimeOnSignal(): void {
  if (holder.__lokerPlcSignals) return;
  holder.__lokerPlcSignals = true;
  const onSignal = (signal: NodeJS.Signals) => {
    const timeout = new Promise<void>((resolve) =>
      setTimeout(resolve, STOP_TIMEOUT_MS).unref(),
    );
    void Promise.race([stopPlcRuntime(), timeout])
      .catch((error: unknown) =>
        console.error("[loker] PLC runtime stop failed:", error),
      )
      .finally(() => process.exit(signal === "SIGINT" ? 130 : 143));
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
}
