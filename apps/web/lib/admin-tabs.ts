export const ADMIN_TABS = ["lockers", "users", "audit"] as const;
export type AdminTab = (typeof ADMIN_TABS)[number];

/** Unknown or missing values open the lockers tab. */
export function parseAdminTab(value: string | string[] | undefined): AdminTab {
  const first = Array.isArray(value) ? value[0] : value;
  return ADMIN_TABS.find((tab) => tab === first) ?? "lockers";
}
