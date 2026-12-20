import { listLockers, type Database } from "@loker/core";
import {
  ModbusDriver,
  type LockerDriver,
  type ModbusServerDriver,
  type ModbusClient,
  type ModbusLocker,
} from "@loker/drivers";
import type { PlcConfig } from "./config.js";
import { describeError, type Logger } from "./logger.js";
import { SimulatedRawIo, type RawIo } from "./raw-io.js";
import type { Scheduler } from "./scheduler.js";
import { AutoCloseSimulator } from "./sim-driver.js";

/** How often the locker map (id, coil or register slot, door input) is re-read from the db. */
export const LOCKER_MAP_RELOAD_MS = 5000;

export type ClosableModbusClient = ModbusClient & { close(): void };

export type DriverManagerOptions = {
  readonly db: Database;
  readonly config: Pick<PlcConfig, "driver" | "simAutoCloseMs">;
  readonly now: () => Date;
  readonly log: Logger;
  /** Required for DRIVER=modbus; created once and shared across rebuilds. */
  readonly modbusClient?: ClosableModbusClient;
  /** Required for DRIVER=modbus-server; one instance fed every new map. */
  readonly modbusServer?: ModbusServerDriver;
  readonly schedule?: Scheduler;
};

export type DriverManager = {
  /** Current driver, rebuilt when the locker map changed; null if no lockers. */
  getDriver(): Promise<LockerDriver | null>;
  /** Address-level access for the Sistem page; works with no lockers mapped. */
  getRawIo(): Promise<RawIo>;
  /** Lockers in the map the current driver was built from. */
  lockersLoaded(): number;
  /**
   * Modbus server mode: re-reads which lockers have an active assignment
   * and feeds their IN_USE bits in CMD (HR0). A no-op for the other
   * drivers. Cheap enough for every tick.
   */
  refreshIndicators(): void;
  close(): void;
};

export function readLockerMap(db: Database): ModbusLocker[] {
  return listLockers(db).map((l) => ({ id: l.id, address: l.plcAddress }));
}

function mapKey(lockers: readonly ModbusLocker[]): string {
  return lockers
    .map((l) => `${l.id}:${l.address.coil}:${l.address.doorInput}`)
    .sort()
    .join(",");
}

export function createDriverManager(
  options: DriverManagerOptions,
): DriverManager {
  const { db, config, now, log } = options;
  if (config.driver === "modbus" && !options.modbusClient) {
    throw new Error("DRIVER=modbus needs a Modbus client");
  }
  if (config.driver === "modbus-server" && !options.modbusServer) {
    throw new Error("DRIVER=modbus-server needs a Modbus server driver");
  }
  let driver: LockerDriver | null = null;
  let lockersInMap: readonly ModbusLocker[] = [];
  let key: string | null = null;
  let loadedAt = Number.NEGATIVE_INFINITY;

  const build = async (
    lockers: readonly ModbusLocker[],
  ): Promise<LockerDriver | null> => {
    if (config.driver === "modbus-server") {
      // Same instance: waiting unlocks and reported doors survive a reload.
      options.modbusServer!.setLockers(lockers);
      return lockers.length === 0 ? null : options.modbusServer!;
    }
    if (lockers.length === 0) return null;
    if (config.driver === "modbus") {
      return new ModbusDriver({ client: options.modbusClient!, lockers });
    }
    const previous = driver;
    const lockerIds = lockers.map((l) => l.id);
    const next = new AutoCloseSimulator({
      lockerIds,
      autoCloseMs: config.simAutoCloseMs,
      ...(options.schedule ? { schedule: options.schedule } : {}),
    });
    if (previous instanceof AutoCloseSimulator) {
      await carryOpenDoors(previous, next, new Set(lockerIds));
      previous.dispose();
    }
    return next;
  };

  const refresh = async (): Promise<void> => {
    loadedAt = now().getTime();
    const lockers = readLockerMap(db);
    const nextKey = mapKey(lockers);
    if (nextKey === key) return;
    try {
      driver = await build(lockers);
      lockersInMap = lockers;
      key = nextKey;
      log.info("locker map loaded", {
        driver: config.driver,
        lockers: lockers.length,
      });
    } catch (error) {
      log.error("driver rebuild failed, keeping the previous one", {
        error: describeError(error),
      });
    }
  };

  const current = async (): Promise<LockerDriver | null> => {
    if (now().getTime() - loadedAt >= LOCKER_MAP_RELOAD_MS) await refresh();
    return driver;
  };

  return {
    getDriver: current,
    async getRawIo() {
      if (options.modbusClient) return options.modbusClient;
      if (options.modbusServer) return options.modbusServer;
      return new SimulatedRawIo(await current(), lockersInMap);
    },
    lockersLoaded: () => lockersInMap.length,
    refreshIndicators() {
      const server = options.modbusServer;
      if (!server) return;
      server.setInUse(
        listLockers(db)
          .filter((l) => l.status === "assigned")
          .map((l) => l.id),
      );
    },
    close() {
      if (driver instanceof AutoCloseSimulator) driver.dispose();
      options.modbusClient?.close();
      options.modbusServer?.close();
    },
  };
}

/** Lockers present in both maps keep an open door open in the simulator. */
async function carryOpenDoors(
  from: AutoCloseSimulator,
  to: AutoCloseSimulator,
  keep: ReadonlySet<string>,
): Promise<void> {
  const state = await from.readState();
  if (!state.ok) return;
  for (const s of state.states) {
    if (s.door === "open" && keep.has(s.lockerId)) await to.unlock(s.lockerId);
  }
}
