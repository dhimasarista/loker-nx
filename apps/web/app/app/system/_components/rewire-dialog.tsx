"use client";

import { MAX_LOCKERS } from "@loker/contracts";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { rewireLockerAction } from "@/lib/actions/admin-actions";
import { IDLE_STATE, type ActionState } from "@/lib/action-state";
import { ActionMessage } from "../../dashboard/_components/action-message";

const MAX_SLOT = MAX_LOCKERS - 1;

type RewireDialogProps = {
  lockerId: string;
  lockerLabel: string;
  coil: number;
  doorInput: number;
};

export function RewireDialog({
  lockerId,
  lockerLabel,
  coil,
  doorInput,
}: RewireDialogProps) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(
    async (prev: ActionState, formData: FormData) => {
      const next = await rewireLockerAction(prev, formData);
      if (next.status === "ok") setOpen(false);
      return next;
    },
    IDLE_STATE,
  );

  return (
    <div className="flex flex-col items-end gap-1">
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button type="button" variant="outline" size="sm">
            Change slot
          </Button>
        </DialogTrigger>
        <DialogContent>
          <form action={formAction} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Register slot of {lockerLabel}</DialogTitle>
              <DialogDescription>
                Slot 0 to {MAX_SLOT} picks the locker&apos;s bits in CMD (HR0)
                and FB (HR1). To swap two lockers, move one of them to a free
                slot first.
              </DialogDescription>
            </DialogHeader>
            <input type="hidden" name="lockerId" value={lockerId} />
            {/* Kept as it is: stored with the locker, no PLC link reads it. */}
            <input type="hidden" name="doorInput" value={doorInput} />
            <div className="grid gap-2 sm:max-w-40">
              <Label htmlFor={`rewire-coil-${lockerId}`}>Slot</Label>
              <Input
                id={`rewire-coil-${lockerId}`}
                name="coil"
                type="number"
                min={0}
                max={MAX_SLOT}
                defaultValue={coil}
                required
              />
            </div>
            <ActionMessage state={state} />
            <DialogFooter>
              <Button type="submit" disabled={pending}>
                {pending ? "Saving..." : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {state.status === "ok" ? <ActionMessage state={state} /> : null}
    </div>
  );
}
