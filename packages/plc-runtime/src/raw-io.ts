import type { LockerDriver, ModbusClient, ModbusLocker } from "@loker/drivers";

/**
 * Address-level access to the PLC for the admin Sistem page: pulse any coil,
 * read any input range, whether or not a locker is mapped there.
 */
export type RawIo = ModbusClient;

/**
 * Raw view over the simulator so commissioning can be rehearsed in the demo:
 * a mapped coil unlocks its locker, a mapped input shows its door, every
 * other address writes nowhere and reads false.
 */
export class SimulatedRawIo implements RawIo {
  constructor(
    private readonly driver: LockerDriver | null,
    private readonly lockers: readonly ModbusLocker[],
  ) {}

  async writeCoil(address: number, value: boolean): Promise<void> {
    if (!value || !this.driver) return;
    const locker = this.lockers.find((l) => l.address.coil === address);
    if (!locker) return;
    const result = await this.driver.unlock(locker.id);
    if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  }

  async readDiscreteInputs(
    address: number,
    length: number,
  ): Promise<boolean[]> {
    const open = new Set<number>();
    if (this.driver) {
      const state = await this.driver.readState();
      if (!state.ok) throw new Error(`${state.code}: ${state.message}`);
      const inputOf = new Map(
        this.lockers.map((l) => [l.id, l.address.doorInput]),
      );
      for (const s of state.states) {
        const input = inputOf.get(s.lockerId);
        if (s.door === "open" && input !== undefined) open.add(input);
      }
    }
    return Array.from({ length }, (_, i) => open.has(address + i));
  }
}
