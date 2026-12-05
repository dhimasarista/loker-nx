"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { bookLockerAction } from "@/lib/actions/locker-actions";
import { IDLE_STATE } from "@/lib/action-state";
import { ActionMessage } from "./action-message";
import { DaysSelect } from "./days-select";

type AvailableLocker = { readonly id: string; readonly label: string };

export function AvailableLockers({
  lockers,
}: {
  lockers: readonly AvailableLocker[];
}) {
  const [days, setDays] = useState(1);
  const [state, formAction, pending] = useActionState(
    bookLockerAction,
    IDLE_STATE,
  );

  if (lockers.length === 0) {
    return (
      <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        Semua loker sedang dipakai. Coba lagi nanti.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Label htmlFor="booking-days">Lama pakai</Label>
        <DaysSelect id="booking-days" value={days} onChange={setDays} />
        <ActionMessage state={state} />
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {lockers.map((locker) => (
          <li
            key={locker.id}
            className="flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-xs"
          >
            <div>
              <p className="font-semibold">{locker.label}</p>
              <p className="text-xs text-muted-foreground">{locker.id}</p>
            </div>
            <form action={formAction}>
              <input type="hidden" name="lockerId" value={locker.id} />
              <input type="hidden" name="days" value={days} />
              <Button
                type="submit"
                size="sm"
                className="w-full"
                disabled={pending}
              >
                Pakai
              </Button>
            </form>
          </li>
        ))}
      </ul>
    </div>
  );
}
