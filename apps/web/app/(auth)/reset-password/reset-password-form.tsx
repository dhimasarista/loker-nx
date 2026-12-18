"use client";

import { MIN_PASSWORD_LENGTH } from "@loker/contracts";
import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  resetPasswordAction,
  type ResetFormState,
} from "@/lib/actions/auth-actions";
import { ResetMessage } from "./reset-message";

const IDLE: ResetFormState = { ok: null, message: null };

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState(
    resetPasswordAction,
    IDLE,
  );

  if (state.ok) {
    return (
      <div className="grid gap-4">
        <ResetMessage state={state} />
        <Button asChild className="h-11 w-full">
          <Link href="/login">Masuk</Link>
        </Button>
      </div>
    );
  }

  return (
    <form action={formAction} className="grid gap-4">
      <input type="hidden" name="token" value={token} />
      <div className="grid gap-2">
        <Label htmlFor="reset-password">Password baru</Label>
        <Input
          id="reset-password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          required
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="reset-confirm">Ulangi password</Label>
        <Input
          id="reset-confirm"
          name="confirm"
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          required
        />
      </div>
      <ResetMessage state={state} />
      <Button type="submit" className="h-11 w-full" disabled={pending}>
        {pending ? "Menyimpan..." : "Simpan password"}
      </Button>
    </form>
  );
}
