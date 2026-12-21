import {
  appendEvent,
  listLockers,
  type Database,
  type ExtraFeedbackInfo,
} from "@loker/core";
import { describeError, type Logger } from "./logger.js";

export type FaultRecorderOptions = {
  readonly db: Database;
  readonly now: () => Date;
  readonly log: Logger;
};

export type FaultRecorder = {
  /** Called every tick with the current bits; logs each fault change once. */
  observe(entries: readonly ExtraFeedbackInfo[]): void;
};

const idOf = (e: ExtraFeedbackInfo): string => e.address;

/**
 * Writes a `fault` event on every change of a `fault` signal, rising and
 * falling, once per change. An unknown value (PLC offline) changes nothing:
 * the last known state is kept, so a fault that stays active across a
 * reconnect is not logged again, and one that cleared meanwhile is.
 */
export function createFaultRecorder(
  options: FaultRecorderOptions,
): FaultRecorder {
  const { db, now, log } = options;
  const known = new Map<string, boolean>();

  const lockerIdOf = (locker: number | null): string | null => {
    if (locker === null) return null;
    const found = listLockers(db).find((l) => l.plcAddress.coil === locker - 1);
    return found?.id ?? null;
  };

  return {
    observe(entries) {
      for (const entry of entries) {
        if (entry.kind !== "fault" || entry.active === null) continue;
        const id = idOf(entry);
        const before = known.get(id);
        known.set(id, entry.active);
        // The first reading of an inactive fault is not news.
        if (before === undefined ? !entry.active : before === entry.active) {
          continue;
        }
        try {
          appendEvent(
            db,
            {
              lockerId: lockerIdOf(entry.locker),
              kind: "fault",
              payload: {
                signal: entry.key,
                label: entry.label,
                address: entry.address,
                active: entry.active,
                ...(entry.locker !== null ? { locker: entry.locker } : {}),
              },
            },
            now(),
          );
          log.warn(entry.active ? "PLC fault raised" : "PLC fault cleared", {
            signal: entry.key,
            address: entry.address,
          });
        } catch (error) {
          log.error("cannot record a PLC fault event", {
            signal: entry.key,
            error: describeError(error),
          });
        }
      }
    },
  };
}
