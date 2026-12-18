import { listApprovedIps, recordAttempt, type Database } from "@loker/core";
import { describeError, type Logger } from "./logger.js";

/** Approved list is re-read from the database at most this often. */
export const ACCESS_REFRESH_MS = 3000;
/** One database write per client IP per this long, however hard it knocks. */
export const ATTEMPT_NOTE_MS = 10_000;
/** The throttle map is swept when it grows past this many IPs. */
const THROTTLE_SWEEP_AT = 1000;

/** What the Modbus server asks about a client IP. */
export type PlcAccess = {
  isAllowed(ip: string): boolean;
  /**
   * An IP that is not approved sent a request. Returns true when it was
   * written to the database, false when throttled.
   */
  attempt(ip: string, unitId: number | null): boolean;
};

export type PlcAccessOptions = {
  readonly db: Database;
  readonly now: () => Date;
  readonly log: Logger;
  readonly refreshMs?: number;
  readonly noteMs?: number;
};

/**
 * Approval list backed by the plc_clients table. Reads are cached for a few
 * seconds so an approve or revoke from the web takes effect without a
 * restart, and a busy client does not cost a query per frame.
 */
export function createPlcAccess(options: PlcAccessOptions): PlcAccess {
  const { db, now, log } = options;
  const refreshMs = options.refreshMs ?? ACCESS_REFRESH_MS;
  const noteMs = options.noteMs ?? ATTEMPT_NOTE_MS;
  let approved: ReadonlySet<string> = new Set();
  let loadedAt = Number.NEGATIVE_INFINITY;
  let lastNote = new Map<string, number>();

  const refresh = (at: number): void => {
    loadedAt = at;
    try {
      approved = new Set(listApprovedIps(db));
    } catch (error) {
      // Keep the last list: a busy database must not drop a working PLC.
      log.warn("cannot read approved plc clients", {
        error: describeError(error),
      });
    }
  };

  return {
    isAllowed(ip) {
      const at = now().getTime();
      if (at - loadedAt >= refreshMs) refresh(at);
      return approved.has(ip);
    },
    attempt(ip, unitId) {
      const at = now().getTime();
      const last = lastNote.get(ip);
      if (last !== undefined && at - last < noteMs) return false;
      if (lastNote.size >= THROTTLE_SWEEP_AT) {
        lastNote = new Map(
          [...lastNote].filter(([, noted]) => at - noted < noteMs),
        );
      }
      lastNote.set(ip, at);
      try {
        recordAttempt(db, ip, unitId, now());
      } catch (error) {
        log.warn("cannot record plc client attempt", {
          error: describeError(error),
        });
        return false;
      }
      return true;
    },
  };
}
