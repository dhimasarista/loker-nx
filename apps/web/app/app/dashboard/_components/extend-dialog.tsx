"use client";

import { startTransition, useActionState, useState } from "react";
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
import { Label } from "@/components/ui/label";
import { IDLE_STATE, type ActionState } from "@/lib/action-state";
import { extendLockerAction } from "@/lib/actions/locker-actions";
import { ActionMessage } from "./action-message";
import { DaysSelect } from "./days-select";

export function ExtendDialog({ lockerLabel }: { lockerLabel: string }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(1);
  const [state, dispatch, pending] = useActionState(
    async (prev: ActionState, formData: FormData) => {
      const next = await extendLockerAction(prev, formData);
      if (next.status === "ok") setOpen(false);
      return next;
    },
    IDLE_STATE,
  );

  const submit = () => {
    const formData = new FormData();
    formData.set("days", String(days));
    startTransition(() => dispatch(formData));
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button type="button" variant="outline">
            Perpanjang
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Perpanjang {lockerLabel}</DialogTitle>
            <DialogDescription>
              Tambahan hari dihitung dari waktu berakhir sekarang.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="extend-days">Tambah</Label>
            <DaysSelect id="extend-days" value={days} onChange={setDays} />
            <ActionMessage state={state} />
          </div>
          <DialogFooter>
            <Button type="button" onClick={submit} disabled={pending}>
              {pending ? "Memproses..." : "Perpanjang"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {state.status === "ok" ? <ActionMessage state={state} /> : null}
    </div>
  );
}
