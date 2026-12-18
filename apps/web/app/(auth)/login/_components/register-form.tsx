"use client";

import { MIN_PASSWORD_LENGTH } from "@loker/contracts";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { registerAction, type AuthFormState } from "@/lib/actions/auth-actions";
import { EMPTY_AUTH_STATE, FieldError, FormMessage } from "./field-error";

export function RegisterForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState<AuthFormState, FormData>(
    registerAction,
    EMPTY_AUTH_STATE,
  );
  const errors = state.fieldErrors;

  return (
    <form action={formAction} className="grid gap-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <div className="grid gap-2">
        <Label htmlFor="register-name">Nama</Label>
        <Input
          id="register-name"
          name="name"
          type="text"
          autoComplete="name"
          defaultValue={state.name}
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? "register-name-error" : undefined}
          required
        />
        <FieldError id="register-name-error" message={errors.name} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="register-email">Email</Label>
        <Input
          id="register-email"
          name="email"
          type="email"
          placeholder="nama@contoh.com"
          autoComplete="email"
          defaultValue={state.email}
          aria-invalid={errors.email ? true : undefined}
          aria-describedby={errors.email ? "register-email-error" : undefined}
          required
        />
        <FieldError id="register-email-error" message={errors.email} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="register-password">Password</Label>
        <Input
          id="register-password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={MIN_PASSWORD_LENGTH}
          aria-invalid={errors.password ? true : undefined}
          aria-describedby={
            errors.password ? "register-password-error" : undefined
          }
          required
        />
        <FieldError id="register-password-error" message={errors.password} />
      </div>
      <FormMessage message={state.message} />
      <Button type="submit" className="mt-2 h-11 w-full" disabled={pending}>
        {pending ? "Memproses..." : "Daftar"}
      </Button>
    </form>
  );
}
