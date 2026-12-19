"use client";

import { useActionState } from "react";
import { PanelHeader } from "@/components/app/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createLockerAction } from "@/lib/actions/admin-actions";
import { IDLE_STATE } from "@/lib/action-state";
import { ActionMessage } from "@/app/app/dashboard/_components/action-message";

const MAX_REGISTER = 65535;

export function CreateLockerForm() {
  const [state, formAction, pending] = useActionState(
    createLockerAction,
    IDLE_STATE,
  );

  return (
    <form
      action={formAction}
      className="overflow-hidden rounded-xl border bg-card"
    >
      <PanelHeader
        level={3}
        title="Tambah loker"
        description="Coil dan input pintu harus belum dipakai loker lain. Lihat alamat yang sudah terpakai di peta register."
      />
      <div className="grid gap-4 px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4">
        <div className="grid gap-2">
          <Label htmlFor="new-locker-id">ID</Label>
          <Input
            id="new-locker-id"
            name="id"
            placeholder="A13"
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
            placeholder="Loker A13"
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
          <Label htmlFor="new-locker-input">Input pintu</Label>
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
          {pending ? "Menyimpan..." : "Tambah"}
        </Button>
        <ActionMessage state={state} />
      </div>
    </form>
  );
}
