import {
  getPlcLinkInfo,
  getPlcStatus,
  listLockers,
  listPlcClients,
  type Database,
  type LockerView,
  type PlcClient,
  type PlcLinkInfo,
  type PlcStatus,
} from "@loker/core";

/** FC02 reads at most 2000 inputs; the PLC loop reads all doors in one request. */
export const MAX_DOOR_INPUT_SPAN = 2000;

export type SystemData = {
  readonly plc: PlcStatus;
  readonly info: PlcLinkInfo | null;
  readonly lockers: readonly LockerView[];
  readonly warnings: readonly string[];
  readonly plcClients: readonly PlcClient[];
};

/** Checks the map for problems the database constraints cannot catch. */
export function mappingWarnings(
  lockers: readonly LockerView[],
  info: PlcLinkInfo | null,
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
      `Rentang input pintu ${span} alamat, lebih dari ${MAX_DOOR_INPUT_SPAN}. PLC tidak bisa dibaca dalam satu permintaan.`,
    );
  }
  if (info && info.lockersLoaded !== lockers.length) {
    warnings.push(
      `Koneksi PLC memuat ${info.lockersLoaded} loker, database berisi ${lockers.length}. Tunggu 5 detik; kalau tetap beda, cek log service web.`,
    );
  }
  return warnings;
}

export function loadSystem(db: Database, now: Date): SystemData {
  const lockers = listLockers(db, now);
  const info = getPlcLinkInfo(db);
  return {
    plc: getPlcStatus(db, now),
    info,
    lockers,
    warnings: mappingWarnings(lockers, info),
    plcClients: listPlcClients(db),
  };
}
