import type { LockerDriver, MappedLocker } from "@loker/drivers";

/**
 * Slot-level access to the PLC for the admin Sistem page's I/O tools:
 * request an open of a register slot, read DOOR_OPEN of a range of slots,
 * whether or not the slot's locker is busy.
 */
export interface RawIo {
  /** Raises OPEN_REQ of a slot (s7) or opens the slot's locker (simulator). */
  requestOpen(slot: number): Promise<void>;
  /** DOOR_OPEN of slots `slot`..`slot + count - 1`. */
  readDoorBits(slot: number, count: number): Promise<boolean[]>;
}

/**
 * Raw view over the simulator so commissioning can be rehearsed in the demo:
 * a mapped slot (the coil column) unlocks its locker and shows its door,
 * every other slot opens nothing and reads false.
 */
export class SimulatedRawIo implements RawIo {
  constructor(
    private readonly driver: LockerDriver | null,
    private readonly lockers: readonly MappedLocker[],
  ) {}

  async requestOpen(slot: number): Promise<void> {
    if (!this.driver) return;
    const locker = this.lockers.find((l) => l.address.coil === slot);
    if (!locker) return;
    const result = await this.driver.unlock(locker.id, undefined, "open");
    if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  }

  async readDoorBits(slot: number, count: number): Promise<boolean[]> {
    const open = new Set<number>();
    if (this.driver) {
      const state = await this.driver.readState();
      if (!state.ok) throw new Error(`${state.code}: ${state.message}`);
      const slotOf = new Map(this.lockers.map((l) => [l.id, l.address.coil]));
      for (const s of state.states) {
        const at = slotOf.get(s.lockerId);
        if (s.door === "open" && at !== undefined) open.add(at);
      }
    }
    return Array.from({ length: count }, (_, i) => open.has(slot + i));
  }
}
