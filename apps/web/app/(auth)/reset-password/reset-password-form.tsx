"use client";

import { MIN_PASSWORD_LENGTH } from "@loker/contracts";
import { Lock } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { AuthButton, AuthField } from "@/components/auth/auth-field";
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
      <div className="grid gap-3">
        <ResetMessage state={state} />
        <AuthButton asChild>
          <Link href="/login">Masuk</Link>
        </AuthButton>
      </div>
    );
  }

  return (
    <form action={formAction} className="grid gap-3" noValidate>
      <input type="hidden" name="token" value={token} />
      <AuthField
        id="reset-password"
        name="password"
        type="password"
        label="Password baru"
        icon={Lock}
        autoComplete="new-password"
        minLength={MIN_PASSWORD_LENGTH}
        required
      />
      <AuthField
        id="reset-confirm"
        name="confirm"
        type="password"
        label="Ulangi password"
        icon={Lock}
        autoComplete="new-password"
        minLength={MIN_PASSWORD_LENGTH}
        required
      />
      <ResetMessage state={state} />
      <AuthButton type="submit" disabled={pending}>
        {pending ? "Menyimpan..." : "Simpan password"}
      </AuthButton>
    </form>
  );
}
