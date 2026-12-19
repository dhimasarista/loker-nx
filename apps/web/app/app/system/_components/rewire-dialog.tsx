"use client";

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

const MAX_REGISTER = 65535;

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
            Change address
          </Button>
        </DialogTrigger>
        <DialogContent>
          <form action={formAction} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>PLC address of {lockerLabel}</DialogTitle>
              <DialogDescription>
                To swap the addresses of two lockers, move one of them to a free
                address first.
              </DialogDescription>
            </DialogHeader>
            <input type="hidden" name="lockerId" value={lockerId} />
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor={`rewire-coil-${lockerId}`}>Coil</Label>
                <Input
                  id={`rewire-coil-${lockerId}`}
                  name="coil"
                  type="number"
                  min={0}
                  max={MAX_REGISTER}
                  defaultValue={coil}
                  required
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`rewire-input-${lockerId}`}>Door input</Label>
                <Input
                  id={`rewire-input-${lockerId}`}
                  name="doorInput"
                  type="number"
                  min={0}
                  max={MAX_REGISTER}
                  defaultValue={doorInput}
                  required
                />
              </div>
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
