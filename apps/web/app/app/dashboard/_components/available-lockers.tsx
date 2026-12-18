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
      <div className="rounded-xl border border-dashed border-border-strong bg-card hatch p-6 text-muted-foreground">
        <p className="font-display text-xl font-semibold text-foreground">
          Semua loker sedang dipakai
        </p>
        <p className="mt-1">
          Halaman ini diperbarui sendiri begitu ada loker yang kosong. Kamu
          tidak perlu memuat ulang.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card px-4 py-3">
        <Label htmlFor="booking-days">Lama pakai</Label>
        <DaysSelect id="booking-days" value={days} onChange={setDays} />
        <p className="w-full text-sm text-muted-foreground">
          Pilih lama pakai, lalu ketuk Pakai pada loker yang kamu mau.
        </p>
        <ActionMessage state={state} className="w-full text-sm" />
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {/* Locker cells in the "Tersedia" colours, like the monitor map. */}
        {lockers.map((locker) => (
          <li
            key={locker.id}
            className="flex flex-col gap-3 rounded-xl border border-ok-ink/20 bg-ok p-3 text-ok-ink"
          >
            <div>
              <p className="font-display text-xl leading-tight font-semibold">
                {locker.label}
              </p>
              <p className="text-sm">
                Tersedia
                {locker.label.includes(locker.id) ? null : `, ${locker.id}`}
              </p>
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
