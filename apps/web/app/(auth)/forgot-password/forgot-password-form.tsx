"use client";

import { Mail } from "lucide-react";
import { useActionState } from "react";
import { AuthButton, AuthField } from "@/components/auth/auth-field";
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
    <form action={formAction} className="grid gap-3" noValidate>
      <AuthField
        id="forgot-email"
        name="email"
        type="email"
        label="Email"
        icon={Mail}
        autoComplete="email"
        required
      />
      <ResetMessage state={state} />
      <AuthButton type="submit" disabled={pending}>
        {pending ? "Mengirim..." : "Kirim tautan"}
      </AuthButton>
    </form>
  );
}
