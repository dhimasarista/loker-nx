import { hasActiveAssignment, type Database } from "@loker/core";
import type { LockerState } from "@loker/drivers";
import type { Logger } from "./logger.js";

/** Door never seen open (opened and shut between two polls): release after this. */
export const LATCH_NEVER_OPENED_MS = 10_000;
/** Safety timeout: a door left open this long is given up on, with a warning. */
export const LATCH_GIVE_UP_MS = 10 * 60 * 1000;

type Watch = { readonly since: number; sawOpen: boolean };

/**
 * The real PLC latches "occupied" (M21.x, LED) on any door opening and only the
 * take bit (M11.x) clears it. An admin Buka on a locker nobody holds therefore
 * leaves the lamp lit for nobody. This remembers such opens and says when the
 * door is shut again, so the loop can pulse take once. State is in memory:
 * after a restart a pending release is lost (the admin uses Lepas then).
 */
export function createLatchRelease(options: {
  readonly db: Database;
  readonly now: () => Date;
  readonly log: Logger;
}) {
  const { db, now, log } = options;
  const watching = new Map<string, Watch>();
  return {
    /** An admin open succeeded: watch the locker unless a user holds it. */
    watch(lockerId: string): void {
      if (hasActiveAssignment(db, lockerId) || watching.has(lockerId)) return;
      watching.set(lockerId, { since: now().getTime(), sawOpen: false });
    },
    /** Locker ids whose door is closed again and need the take pulse now. */
    ready(states: readonly LockerState[]): string[] {
      const at = now().getTime();
      const out: string[] = [];
      for (const [lockerId, w] of [...watching]) {
        if (hasActiveAssignment(db, lockerId)) {
          watching.delete(lockerId);
          continue;
        }
        if (at - w.since > LATCH_GIVE_UP_MS) {
          watching.delete(lockerId);
          log.warn("latch release given up, door did not close", { lockerId });
          continue;
        }
        const door = states.find((s) => s.lockerId === lockerId)?.door;
        if (door === "open") w.sawOpen = true;
        const settled =
          door === "closed" &&
          (w.sawOpen || at - w.since >= LATCH_NEVER_OPENED_MS);
        if (!settled) continue;
        watching.delete(lockerId);
        out.push(lockerId);
      }
      return out;
    },
  };
}
