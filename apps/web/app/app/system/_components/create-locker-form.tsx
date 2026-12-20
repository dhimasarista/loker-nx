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

const MAX_REGISTER = 65535;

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
        All {MAX_LOCKERS} lockers exist. To move a locker to other PLC
        addresses, use Change address in the register map.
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
        description="The coil and door input must not be used by another locker. Check the register map for addresses already taken."
      />
      <div className="grid gap-4 px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4">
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
            placeholder="Loker A06"
            maxLength={64}
            required
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="new-locker-coil">Coil</Label>
          <Input
            id="new-locker-coil"
            name="coil"
            type="number"
            min={0}
            max={MAX_REGISTER}
            required
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="new-locker-input">Door input</Label>
          <Input
            id="new-locker-input"
            name="doorInput"
            type="number"
            min={0}
            max={MAX_REGISTER}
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
