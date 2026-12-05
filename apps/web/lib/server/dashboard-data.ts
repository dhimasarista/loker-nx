import {
  getActiveAssignment,
  listAudit,
  listLockers,
  listUsers,
  type ActiveAssignment,
  type AuditEntry,
  type Database,
  type LockerView,
  type User,
} from "@loker/core";
import { verifyPresence, type Presence } from "./presence";
import { buildSnapshot, type Snapshot } from "./snapshot";

export const AUDIT_LIMIT = 100;

export type AdminData = {
  readonly lockers: readonly LockerView[];
  readonly users: readonly User[];
  readonly audit: readonly AuditEntry[];
};

export type DashboardData = {
  readonly presence: Presence | null;
  readonly assignment: ActiveAssignment | null;
  readonly snapshot: Snapshot;
  readonly admin: AdminData | null;
};

export function loadDashboard(
  db: Database,
  user: Pick<User, "id" | "role">,
  presenceToken: string | undefined,
  wifiName: string,
  now: Date,
): DashboardData {
  const admin =
    user.role === "admin"
      ? {
          lockers: listLockers(db, now),
          users: listUsers(db),
          audit: listAudit(db, AUDIT_LIMIT),
        }
      : null;
  return {
    presence: verifyPresence(presenceToken, now),
    assignment: getActiveAssignment(db, user.id, now),
    snapshot: buildSnapshot(db, now, wifiName),
    admin,
  };
}
