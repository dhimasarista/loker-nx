/**
 * A door switch bounces: the real PLC showed a 0.3 s open glitch and a 0.6 s
 * closed glitch on a door nobody touched. A change is accepted only when the
 * new value was read identically for this long (0 = off).
 */
export const DEFAULT_DOOR_DEBOUNCE_MS = 500;
export const MIN_DOOR_DEBOUNCE_MS = 0;
export const MAX_DOOR_DEBOUNCE_MS = 5000;

/** One debounced door bit: the accepted value and the one being timed. */
type Slot = {
  /** Accepted value, null until the first reading. */
  readonly stable: boolean | null;
  /** Differing value being timed, null when the raw reading equals `stable`. */
  readonly candidate: boolean | null;
  /** Poll time the candidate was first read. */
  readonly since: number;
};

const UNKNOWN: Slot = { stable: null, candidate: null, since: 0 };

/**
 * Per-slot, time-based debounce on the poll timestamps. Immutable: update()
 * returns the next state. The first reading of a slot is accepted at once so
 * the state is known without delay; reset() (link lost) forgets everything.
 */
export class DoorDebounce {
  private slots: readonly Slot[];

  constructor(
    private readonly debounceMs: number,
    private readonly slotCount: number,
  ) {
    this.slots = Array.from({ length: slotCount }, () => UNKNOWN);
  }

  /** Accepted state per slot (null = not read yet). */
  stable(): readonly (boolean | null)[] {
    return this.slots.map((s) => s.stable);
  }

  reset(): void {
    this.slots = Array.from({ length: this.slotCount }, () => UNKNOWN);
  }

  /** Feeds one door byte read at `now`; true when an accepted value changed. */
  update(door: number, now: number): boolean {
    let changed = false;
    this.slots = this.slots.map((slot, bit) => {
      const raw = ((door >> bit) & 1) === 1;
      const next = step(slot, raw, now, this.debounceMs);
      if (next.stable !== slot.stable && slot.stable !== null) changed = true;
      return next;
    });
    return changed;
  }
}

function step(slot: Slot, raw: boolean, now: number, debounceMs: number): Slot {
  if (slot.stable === null) return { stable: raw, candidate: null, since: now };
  if (raw === slot.stable) return { ...slot, candidate: null };
  const since = slot.candidate === raw ? slot.since : now;
  if (now - since >= debounceMs) {
    return { stable: raw, candidate: null, since: now };
  }
  return { stable: slot.stable, candidate: raw, since };
}
