export const SYSTEM_TABS = ["connection", "lockers", "test", "help"] as const;
export type SystemTab = (typeof SYSTEM_TABS)[number];

/** Unknown or missing values open the connection tab. */
export function parseSystemTab(
  value: string | string[] | undefined,
): SystemTab {
  const first = Array.isArray(value) ? value[0] : value;
  return SYSTEM_TABS.find((tab) => tab === first) ?? "connection";
}
