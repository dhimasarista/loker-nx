import {
  getPlcStatus,
  listPublicLockers,
  type Database,
  type PublicLockerView,
} from "@loker/core";

export type Snapshot = {
  readonly lockers: readonly PublicLockerView[];
  readonly plc: { readonly online: boolean };
  /**
   * Deprecated wire shape for kiosk builds before the `plc` field: online =
   * the PLC loop runs, plcOnline = the PLC answers. Remove once every kiosk
   * reads `plc`.
   */
  readonly gateway: { readonly online: boolean; readonly plcOnline: boolean };
  readonly wifiName: string;
  readonly generatedAt: string;
};

/** Kiosk and dashboard view: no PLC wiring, no holder email. */
export function buildSnapshot(
  db: Database,
  now: Date,
  wifiName: string,
): Snapshot {
  const plc = getPlcStatus(db, now);
  return {
    lockers: listPublicLockers(db, now).map(({ id, label, status, door }) => ({
      id,
      label,
      status,
      door,
    })),
    plc: { online: plc.online },
    gateway: { online: plc.loopRunning, plcOnline: plc.online },
    wifiName,
    generatedAt: now.toISOString(),
  };
}

/** Change-detection key: everything except generatedAt. */
export function snapshotKey(snapshot: Snapshot): string {
  return JSON.stringify({
    lockers: snapshot.lockers,
    plc: snapshot.plc,
    wifiName: snapshot.wifiName,
  });
}
