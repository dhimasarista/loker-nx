"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  forgotPasswordAction,
  type ResetFormState,
} from "@/lib/actions/auth-actions";
import { ResetMessage } from "../reset-password/reset-message";

const IDLE: ResetFormState = { ok: null, message: null };

export function ForgotPasswordForm() {
  const [state, formAction, pending] = useActionState(
    forgotPasswordAction,
    IDLE,
  );

  return (
    <form action={formAction} className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="forgot-email">Email</Label>
        <Input
          id="forgot-email"
          name="email"
          type="email"
          placeholder="nama@contoh.com"
          autoComplete="email"
          required
        />
      </div>
      <ResetMessage state={state} />
      <Button type="submit" className="h-11 w-full" disabled={pending}>
        {pending ? "Mengirim..." : "Kirim tautan"}
      </Button>
    </form>
  );
}
