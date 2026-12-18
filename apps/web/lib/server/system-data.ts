import {
  getGatewayInfo,
  getGatewayStatus,
  listLockers,
  listPlcClients,
  type Database,
  type GatewayInfo,
  type GatewayStatus,
  type LockerView,
  type PlcClient,
} from "@loker/core";

/** FC02 reads at most 2000 inputs; the gateway reads all doors in one request. */
export const MAX_DOOR_INPUT_SPAN = 2000;

export type SystemData = {
  readonly gateway: GatewayStatus;
  readonly info: GatewayInfo | null;
  readonly lockers: readonly LockerView[];
  readonly warnings: readonly string[];
  readonly plcClients: readonly PlcClient[];
};

/** Checks the map for problems the database constraints cannot catch. */
export function mappingWarnings(
  lockers: readonly LockerView[],
  info: GatewayInfo | null,
): string[] {
  const warnings: string[] = [];
  if (lockers.length === 0) {
    warnings.push("Belum ada loker. Tambahkan dari Dashboard, tab Loker.");
    return warnings;
  }
  const inputs = lockers.map((l) => l.plcAddress.doorInput);
  const span = Math.max(...inputs) - Math.min(...inputs) + 1;
  if (span > MAX_DOOR_INPUT_SPAN) {
    warnings.push(
      `Rentang input pintu ${span} alamat, lebih dari ${MAX_DOOR_INPUT_SPAN}. Gateway tidak bisa membacanya dalam satu permintaan.`,
    );
  }
  if (info && info.lockersLoaded !== lockers.length) {
    warnings.push(
      `Gateway memuat ${info.lockersLoaded} loker, database berisi ${lockers.length}. Tunggu 5 detik; kalau tetap beda, cek log gateway.`,
    );
  }
  return warnings;
}

export function loadSystem(db: Database, now: Date): SystemData {
  const lockers = listLockers(db, now);
  const info = getGatewayInfo(db);
  return {
    gateway: getGatewayStatus(db, now),
    info,
    lockers,
    warnings: mappingWarnings(lockers, info),
    plcClients: listPlcClients(db),
  };
}
