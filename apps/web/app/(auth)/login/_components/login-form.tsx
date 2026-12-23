"use client";

import { IdCard, Lock } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { AuthButton, AuthField } from "@/components/auth/auth-field";
import { loginAction, type AuthFormState } from "@/lib/actions/auth-actions";
import { EMPTY_AUTH_STATE, FieldError, FormMessage } from "./field-error";

export function LoginForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState<AuthFormState, FormData>(
    loginAction,
    EMPTY_AUTH_STATE,
  );
  const errors = state.fieldErrors;

  return (
    <form action={formAction} className="grid gap-3" noValidate>
      <input type="hidden" name="next" value={next} />
      <div className="grid gap-1.5">
        <AuthField
          id="login-identifier"
          name="identifier"
          type="text"
          label="NIM atau email"
          icon={IdCard}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          defaultValue={state.identifier}
          aria-invalid={errors.identifier ? true : undefined}
          aria-describedby={
            errors.identifier ? "login-identifier-error" : undefined
          }
          required
        />
        <FieldError id="login-identifier-error" message={errors.identifier} />
      </div>
      <div className="grid gap-1.5">
        <AuthField
          id="login-password"
          name="password"
          type="password"
          label="Password"
          icon={Lock}
          autoComplete="current-password"
          aria-invalid={errors.password ? true : undefined}
          aria-describedby={
            errors.password ? "login-password-error" : undefined
          }
          required
        />
        <FieldError id="login-password-error" message={errors.password} />
      </div>
      <div className="flex justify-end">
        <Link
          href="/forgot-password"
          className="inline-flex min-h-11 items-center rounded-md px-1 text-sm text-hero-muted underline-offset-4 outline-none hover:text-hero-foreground hover:underline focus-visible:ring-2 focus-visible:ring-hero-foreground"
        >
          Lupa password?
        </Link>
      </div>
      <FormMessage message={state.message} />
      <AuthButton type="submit" disabled={pending}>
        {pending ? "Memproses..." : "Masuk"}
      </AuthButton>
    </form>
  );
}
