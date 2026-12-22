"use client";

import { MIN_PASSWORD_LENGTH } from "@loker/contracts";
import { useActionState, useEffect, useRef } from "react";
import { PanelHeader } from "@/components/app/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changePasswordAction } from "@/lib/actions/account-actions";
import { IDLE_STATE } from "@/lib/action-state";
import { ActionMessage } from "../dashboard/_components/action-message";

export function ChangePasswordForm() {
  const [state, formAction, pending] = useActionState(
    changePasswordAction,
    IDLE_STATE,
  );
  const form = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.status === "ok") form.current?.reset();
  }, [state]);

  return (
    <form
      ref={form}
      action={formAction}
      noValidate
      aria-labelledby="password-title"
      className="overflow-hidden rounded-xl border bg-card"
    >
      <PanelHeader
        titleId="password-title"
        title="Ganti password"
        description={`Minimal ${MIN_PASSWORD_LENGTH} karakter. Setelah disimpan, perangkat lain yang masuk dengan akun ini dikeluarkan.`}
      />
      <div className="grid gap-4 px-4 py-4 sm:px-5 xl:grid-cols-3">
        <div className="grid gap-2">
          <Label htmlFor="current-password">Password saat ini</Label>
          <Input
            id="current-password"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            required
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="new-password">Password baru</Label>
          <Input
            id="new-password"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            required
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="confirm-password">Ulangi password baru</Label>
          <Input
            id="confirm-password"
            name="confirm"
            type="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            required
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t bg-inset px-4 py-3 sm:px-5">
        <Button type="submit" disabled={pending}>
          {pending ? "Menyimpan..." : "Simpan password"}
        </Button>
        <ActionMessage state={state} />
      </div>
    </form>
  );
}
