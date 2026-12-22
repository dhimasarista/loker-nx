import { MAX_LOCKERS } from "@loker/contracts";
import {
  getPlcLinkInfo,
  getPlcStatus,
  listLockers,
  type Database,
  type LockerView,
  type PlcLinkInfo,
  type PlcStatus,
} from "@loker/core";
import { lockerCapReached } from "./admin-service";
import {
  connectionFormValues,
  effectivePlcConfig,
} from "./plc-settings-service";

export type SystemData = {
  readonly plc: PlcStatus;
  readonly info: PlcLinkInfo | null;
  readonly lockers: readonly LockerView[];
  /** MAX_LOCKERS reached: the add-locker form is replaced by a note. */
  readonly lockerCapReached: boolean;
  readonly warnings: readonly string[];
  /** What the connection form starts with: saved settings over .env over defaults. */
  readonly connection: Readonly<Record<string, string>>;
};

/** Checks the map for problems the database constraints cannot catch. */
export function mappingWarnings(
  lockers: readonly LockerView[],
  info: PlcLinkInfo | null,
): string[] {
  const warnings: string[] = [];
  if (lockers.length === 0) {
    warnings.push("Belum ada loker. Tambah di bawah.");
    return warnings;
  }
  if (info?.driver === "s7") {
    for (const l of lockers) {
      if (l.plcAddress.coil >= MAX_LOCKERS) {
        warnings.push(
          `${l.id} memakai slot ${l.plcAddress.coil}, padahal slot hanya 0 sampai ${MAX_LOCKERS - 1}. Pindahkan ke slot yang valid.`,
        );
      }
    }
  }
  if (info && info.lockersLoaded !== lockers.length) {
    warnings.push(
      `PLC baru membaca ${info.lockersLoaded} loker, padahal ada ${lockers.length}. Tunggu 5 detik; bila tetap beda, cek log layanan.`,
    );
  }
  return warnings;
}

function loadConnectionValues(db: Database): Record<string, string> {
  try {
    return connectionFormValues(effectivePlcConfig(db));
  } catch {
    // A broken .env: show an empty form so the admin can overwrite it.
    return {};
  }
}

export function loadSystem(db: Database, now: Date): SystemData {
  const lockers = listLockers(db);
  const info = getPlcLinkInfo(db);
  return {
    plc: getPlcStatus(db, now),
    info,
    lockers,
    lockerCapReached: lockerCapReached(db),
    warnings: mappingWarnings(lockers, info),
    connection: loadConnectionValues(db),
  };
}
