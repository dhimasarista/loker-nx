import {
  listUserOptions,
  queryAudit,
  queryLockers,
  queryUsers,
  type AuditEntry,
  type Database,
  type LockerView,
  type Page,
  type User,
  type UserOption,
} from "@loker/core";
import type { AdminTab } from "@/lib/admin-tabs";
import type { TableRequest } from "@/lib/table-params";

export type AdminTabData =
  | {
      readonly tab: "lockers";
      readonly page: Page<LockerView>;
      readonly users: readonly UserOption[];
    }
  | { readonly tab: "users"; readonly page: Page<User> }
  | { readonly tab: "audit"; readonly page: Page<AuditEntry> };

/**
 * Reads one page of the active tab only. The other tabs are not queried, and
 * the core clamps the page size, so no tab can load an unbounded list.
 */
export function loadAdminTab(
  db: Database,
  tab: AdminTab,
  request: TableRequest,
  now: Date,
): AdminTabData {
  switch (tab) {
    case "users":
      return { tab, page: queryUsers(db, request) };
    case "audit":
      return { tab, page: queryAudit(db, request) };
    case "lockers":
      return {
        tab,
        page: queryLockers(db, request, now),
        users: listUserOptions(db),
      };
  }
}
