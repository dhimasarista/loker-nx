import {
  getActiveAssignment,
  getPresenceSettings,
  type ActiveAssignment,
  type Database,
  type User,
} from "@loker/core";
import { evaluatePresence, type PresenceStatus } from "./presence-policy";
import { buildSnapshot, type Snapshot } from "./snapshot";

export type DashboardData = {
  /** What the admin requires before a locker opens, and what is still missing. */
  readonly access: PresenceStatus;
  readonly assignment: ActiveAssignment | null;
  readonly snapshot: Snapshot;
};

/** The phone view's data. Admin tables load separately, one page at a time. */
export function loadDashboard(
  db: Database,
  user: Pick<User, "id">,
  now: Date,
  extra: { geoToken?: string; ip?: string } = {},
): DashboardData {
  return {
    access: evaluatePresence(getPresenceSettings(db), {
      geoToken: extra.geoToken,
      ip: extra.ip ?? "local",
      now,
    }),
    assignment: getActiveAssignment(db, user.id, now),
    snapshot: buildSnapshot(db, now),
  };
}
