import { getDb } from "@/lib/server/db";
import { loadHmiHelp, loadHmiLockers } from "@/lib/server/hmi-status";
import { HmiApp } from "./_components/hmi-app";

export const dynamic = "force-dynamic";

/** Public: anyone at the site screen may use it; the scan is the gate. */
export default function HmiPage() {
  const db = getDb();
  return (
    <HmiApp
      initialLockers={loadHmiLockers(db).lockers}
      initialHelp={loadHmiHelp(db)}
    />
  );
}
