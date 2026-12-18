import {
  getActiveAssignment,
  type ActiveAssignment,
  type Database,
  type User,
} from "@loker/core";
import { verifyPresence, type Presence } from "./presence";
import { buildSnapshot, type Snapshot } from "./snapshot";

export type DashboardData = {
  readonly presence: Presence | null;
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
): DashboardData {
  return {
    presence: verifyPresence(presenceToken, now),
    assignment: getActiveAssignment(db, user.id, now),
    snapshot: buildSnapshot(db, now, wifiName),
  };
}
