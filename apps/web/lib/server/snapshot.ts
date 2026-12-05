import {
  getGatewayStatus,
  listPublicLockers,
  type Database,
  type PublicLockerView,
} from "@loker/core";

export type Snapshot = {
  readonly lockers: readonly PublicLockerView[];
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
  const gateway = getGatewayStatus(db, now);
  return {
    lockers: listPublicLockers(db, now).map(({ id, label, status, door }) => ({
      id,
      label,
      status,
      door,
    })),
    gateway: { online: gateway.online, plcOnline: gateway.plcOnline },
    wifiName,
    generatedAt: now.toISOString(),
  };
}

/** Change-detection key: everything except generatedAt. */
export function snapshotKey(snapshot: Snapshot): string {
  return JSON.stringify({
    lockers: snapshot.lockers,
    gateway: snapshot.gateway,
    wifiName: snapshot.wifiName,
  });
}
