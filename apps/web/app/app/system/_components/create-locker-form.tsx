"use client";

import { MAX_LOCKERS } from "@loker/contracts";
import { useActionState } from "react";
import { PanelHeader } from "@/components/app/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createLockerAction } from "@/lib/actions/admin-actions";
import { IDLE_STATE } from "@/lib/action-state";
import { ActionMessage } from "@/app/app/dashboard/_components/action-message";

/** Register slots 0..MAX_SLOT: slot s owns bits 2s and 2s+1 of CMD and FB. */
const MAX_SLOT = MAX_LOCKERS - 1;

/** The cabinet is full: no form, only the cap and what to do instead. */
function LockerCapNote() {
  return (
    <section className="overflow-hidden rounded-xl border bg-card">
      <PanelHeader
        level={3}
        title="Add locker"
        description={`Maksimal ${MAX_LOCKERS} loker`}
      />
      <p className="px-4 py-3 text-sm text-muted-foreground sm:px-5">
        All {MAX_LOCKERS} lockers exist. To move a locker to another register
        slot, use Change slot in the register map.
      </p>
    </section>
  );
}

export function CreateLockerForm({ full }: { full: boolean }) {
  const [state, formAction, pending] = useActionState(
    createLockerAction,
    IDLE_STATE,
  );
  if (full) return <LockerCapNote />;

  return (
    <form
      action={formAction}
      className="overflow-hidden rounded-xl border bg-card"
    >
      <PanelHeader
        level={3}
        title="Add locker"
        description={`The slot (0 to ${MAX_SLOT}) picks the locker's bits in CMD (HR0) and FB (HR1): slot 0 is LOKER-01, slot 5 is LOKER-06. Each slot holds one locker.`}
      />
      <div className="grid gap-4 px-4 py-4 sm:grid-cols-3 sm:px-5">
        <div className="grid gap-2">
          <Label htmlFor="new-locker-id">ID</Label>
          <Input
            id="new-locker-id"
            name="id"
            placeholder="A06"
            maxLength={32}
            pattern="[A-Za-z0-9_\-]+"
            required
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="new-locker-label">Label</Label>
          <Input
            id="new-locker-label"
            name="label"
            placeholder="LOKER-06"
            maxLength={64}
            required
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="new-locker-coil">Slot</Label>
          <Input
            id="new-locker-coil"
            name="coil"
            type="number"
            min={0}
            max={MAX_SLOT}
            required
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t bg-inset px-4 py-3 sm:px-5">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : "Add"}
        </Button>
        <ActionMessage state={state} />
      </div>
    </form>
  );
}
