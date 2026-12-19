import {
  getPlcStatus,
  listPublicLockers,
  type Database,
  type PublicLockerView,
} from "@loker/core";

export type Snapshot = {
  readonly lockers: readonly PublicLockerView[];
  readonly plc: { readonly online: boolean };
  readonly generatedAt: string;
};

/** Dashboard view: no PLC wiring, no holder email. */
export function buildSnapshot(db: Database, now: Date): Snapshot {
  const plc = getPlcStatus(db, now);
  return {
    lockers: listPublicLockers(db, now).map(({ id, label, status, door }) => ({
      id,
      label,
      status,
      door,
    })),
    plc: { online: plc.online },
    generatedAt: now.toISOString(),
  };
}

/** Change-detection key: everything except generatedAt. */
export function snapshotKey(snapshot: Snapshot): string {
  return JSON.stringify({ lockers: snapshot.lockers, plc: snapshot.plc });
}
