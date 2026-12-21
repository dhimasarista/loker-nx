import { HELP_MAX_LENGTH, getHelpSettings } from "@loker/core";
import { PageHeader } from "@/components/app/page-header";
import { getDb } from "@/lib/server/db";
import { requireAdmin } from "@/lib/server/session";
import { loadSystem } from "@/lib/server/system-data";
import { LiveUpdates } from "../dashboard/_components/live-updates";
import { HelpCard } from "./_components/help-card";
import { ConnectionCard } from "./_components/connection-card";
import { CreateLockerForm } from "./_components/create-locker-form";
import { IoTools } from "./_components/io-tools";
import { FeedbackTable } from "./_components/feedback-table";
import { MappingTable } from "./_components/mapping-table";
import { MappingWarnings } from "./_components/mapping-warnings";

export const dynamic = "force-dynamic";

export default async function SystemPage() {
  await requireAdmin();
  const data = loadSystem(getDb(), new Date());
  const simulated = data.info?.driver !== "s7";
  const mapped = data.lockers.map((l) => ({
    id: l.id,
    coil: l.plcAddress.coil,
    doorInput: l.plcAddress.doorInput,
  }));

  return (
    <div className="space-y-8">
      <LiveUpdates />
      <PageHeader
        title="Sistem"
        description="PLC connection, lockers with their register slots, and commissioning tools."
      />
      <ConnectionCard
        plc={data.plc}
        info={data.info}
        values={data.connection}
      />
      <HelpCard
        settings={getHelpSettings(getDb())}
        maxLength={HELP_MAX_LENGTH}
      />
      {data.info?.extraFeedback?.length ? (
        <section aria-labelledby="system-feedback" className="space-y-3">
          <div>
            <h2
              id="system-feedback"
              className="font-display text-xl font-semibold"
            >
              Extra feedback signals
            </h2>
            <p className="text-sm text-muted-foreground">
              Live, read-only values the PLC reports in addition to the doors.
              Faults are also logged as events.
            </p>
          </div>
          <div className="overflow-hidden rounded-xl border bg-card">
            <FeedbackTable
              initial={{
                online: data.plc.online,
                entries: data.info.extraFeedback,
              }}
            />
          </div>
        </section>
      ) : null}
      <div className="grid items-start gap-6 2xl:grid-cols-2">
        <section aria-labelledby="system-map" className="min-w-0 space-y-3">
          <div>
            <h2 id="system-map" className="font-display text-xl font-semibold">
              Register map
            </h2>
            <p className="text-sm text-muted-foreground">
              Register slot of each locker: slot s is bit s of the store, take,
              door and occupied Merker bytes in the PLC. Add a locker, or move
              it to another slot after rewiring.
            </p>
          </div>
          <MappingWarnings warnings={data.warnings} />
          <div className="overflow-hidden rounded-xl border bg-card">
            <MappingTable lockers={data.lockers} />
          </div>
          <CreateLockerForm full={data.lockerCapReached} />
        </section>
        <section aria-labelledby="system-io" className="min-w-0 space-y-3">
          <div>
            <h2 id="system-io" className="font-display text-xl font-semibold">
              I/O test tools
            </h2>
            <p className="text-sm text-muted-foreground">
              {simulated
                ? "For rehearsing commissioning on the simulator: read the door bits and request a door to open."
                : "For commissioning: read the door bits the PLC writes and request a door to open."}
            </p>
          </div>
          <IoTools
            mapped={mapped}
            loopRunning={data.plc.loopRunning}
            simulated={simulated}
          />
        </section>
      </div>
    </div>
  );
}
