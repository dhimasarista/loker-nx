import {
  getActiveAssignment,
  getPresenceSettings,
  type ActiveAssignment,
  type Database,
  type User,
} from "@loker/core";
import { verifyPresence, type Presence } from "./presence";
import { evaluatePresence, type PresenceStatus } from "./presence-policy";
import { buildSnapshot, type Snapshot } from "./snapshot";

export type DashboardData = {
  readonly presence: Presence | null;
  /** What the admin requires before a locker opens, and what is still missing. */
  readonly access: PresenceStatus;
  readonly assignment: ActiveAssignment | null;
  readonly snapshot: Snapshot;
};

/** The phone view's data. Admin tables load separately, one page at a time. */
export function loadDashboard(
  db: Database,
  user: Pick<User, "id">,
  presenceToken: string | undefined,
  wifiName: string,
  now: Date,
  extra: { geoToken?: string; ip?: string } = {},
): DashboardData {
  return {
    presence: verifyPresence(presenceToken, now),
    access: evaluatePresence(getPresenceSettings(db), {
      qrToken: presenceToken,
      geoToken: extra.geoToken,
      ip: extra.ip ?? "local",
      now,
    }),
    assignment: getActiveAssignment(db, user.id, now),
    snapshot: buildSnapshot(db, now, wifiName),
  };
}
