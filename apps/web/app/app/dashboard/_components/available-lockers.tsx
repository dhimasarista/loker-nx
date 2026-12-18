"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { bookLockerAction } from "@/lib/actions/locker-actions";
import { IDLE_STATE } from "@/lib/action-state";
import { STRONG_FOCUS } from "@/lib/focus-ring";
import { cn } from "@/lib/utils";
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
      <div className="rounded-xl border border-dashed p-8 text-center text-muted-foreground">
        Semua loker sedang dipakai. Halaman ini diperbarui sendiri begitu ada
        loker yang kosong.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card p-4">
        <Label htmlFor="booking-days">Lama pakai</Label>
        <DaysSelect id="booking-days" value={days} onChange={setDays} />
        <p className="w-full text-sm text-muted-foreground">
          Pilih lama pakai, lalu ketuk Pakai pada loker yang kamu mau.
        </p>
        <ActionMessage state={state} className="w-full text-sm" />
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {lockers.map((locker) => (
          <li
            key={locker.id}
            className="flex flex-col gap-3 rounded-xl border-2 border-foreground/25 bg-card p-4"
          >
            <div>
              <p className="font-display text-xl leading-tight font-semibold">
                {locker.label}
              </p>
              {locker.label.includes(locker.id) ? null : (
                <p className="text-sm text-muted-foreground">{locker.id}</p>
              )}
            </div>
            <form action={formAction}>
              <input type="hidden" name="lockerId" value={locker.id} />
              <input type="hidden" name="days" value={days} />
              <Button
                type="submit"
                className={cn("h-11 w-full", STRONG_FOCUS)}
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
