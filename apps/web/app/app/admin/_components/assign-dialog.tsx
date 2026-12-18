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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { adminAssignAction } from "@/lib/actions/admin-actions";
import { IDLE_STATE, type ActionState } from "@/lib/action-state";
import { ActionMessage } from "@/app/app/dashboard/_components/action-message";
import { DaysSelect } from "@/app/app/dashboard/_components/days-select";

type UserOption = { readonly id: string; readonly label: string };

type AssignDialogProps = {
  lockerId: string;
  lockerLabel: string;
  users: readonly UserOption[];
};

export function AssignDialog({
  lockerId,
  lockerLabel,
  users,
}: AssignDialogProps) {
  const [open, setOpen] = useState(false);
  const [userId, setUserId] = useState("");
  const [days, setDays] = useState(1);
  const [state, dispatch, pending] = useActionState(
    async (prev: ActionState, formData: FormData) => {
      const next = await adminAssignAction(prev, formData);
      if (next.status === "ok") setOpen(false);
      return next;
    },
    IDLE_STATE,
  );

  const submit = () => {
    const formData = new FormData();
    formData.set("lockerId", lockerId);
    formData.set("userId", userId);
    formData.set("days", String(days));
    startTransition(() => dispatch(formData));
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button type="button" variant="outline" size="sm">
            Tetapkan
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tetapkan {lockerLabel}</DialogTitle>
            <DialogDescription>
              Pilih pengguna dan lama pakai.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor={`assign-user-${lockerId}`}>Pengguna</Label>
              <Select value={userId} onValueChange={setUserId}>
                <SelectTrigger
                  id={`assign-user-${lockerId}`}
                  className="w-full"
                >
                  <SelectValue placeholder="Pilih pengguna" />
                </SelectTrigger>
                <SelectContent>
                  {users.map((user) => (
                    <SelectItem key={user.id} value={user.id}>
                      {user.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`assign-days-${lockerId}`}>Lama pakai</Label>
              <DaysSelect
                id={`assign-days-${lockerId}`}
                value={days}
                onChange={setDays}
              />
            </div>
            <ActionMessage state={state} />
          </div>
          <DialogFooter>
            <Button
              type="button"
              onClick={submit}
              disabled={pending || userId === ""}
            >
              {pending ? "Memproses..." : "Tetapkan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {state.status === "ok" ? <ActionMessage state={state} /> : null}
    </div>
  );
}
