"use client";

import { MIN_PASSWORD_LENGTH } from "@loker/contracts";
import { IdCard, Lock, Mail, User } from "lucide-react";
import { useActionState, useState } from "react";
import { AuthButton, AuthField } from "@/components/auth/auth-field";
import { AuthSegmented } from "@/components/auth/auth-segmented";
import {
  registerAction,
  type AuthFormState,
  type RegisterMethod,
} from "@/lib/actions/auth-actions";
import { EMPTY_AUTH_STATE, FieldError, FormMessage } from "./field-error";

const METHODS = [
  { value: "email", label: "Email" },
  { value: "nim", label: "NIM" },
] as const;

export function RegisterForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState<AuthFormState, FormData>(
    registerAction,
    EMPTY_AUTH_STATE,
  );
  const errors = state.fieldErrors;
  const [method, setMethod] = useState<RegisterMethod>(state.method);

  return (
    <form action={formAction} className="grid gap-3" noValidate>
      <input type="hidden" name="next" value={next} />
      <AuthSegmented
        name="method"
        legend="Daftar dengan"
        value={method}
        options={METHODS}
        onChange={setMethod}
      />
      <div className="grid gap-1.5">
        <AuthField
          id="register-name"
          name="name"
          type="text"
          label="Nama"
          icon={User}
          autoComplete="name"
          defaultValue={state.name}
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? "register-name-error" : undefined}
          required
        />
        <FieldError id="register-name-error" message={errors.name} />
      </div>
      {method === "email" ? (
        <div className="grid gap-1.5">
          <AuthField
            key="email"
            id="register-email"
            name="email"
            type="email"
            label="Email"
            icon={Mail}
            autoComplete="email"
            defaultValue={state.email}
            aria-invalid={errors.email ? true : undefined}
            aria-describedby={errors.email ? "register-email-error" : undefined}
            required
          />
          <FieldError id="register-email-error" message={errors.email} />
        </div>
      ) : (
        <div className="grid gap-1.5">
          <AuthField
            key="nim"
            id="register-nim"
            name="nim"
            type="text"
            inputMode="numeric"
            label="NIM"
            icon={IdCard}
            autoComplete="off"
            defaultValue={state.nim}
            aria-invalid={errors.nim ? true : undefined}
            aria-describedby={errors.nim ? "register-nim-error" : undefined}
            required
          />
          <FieldError id="register-nim-error" message={errors.nim} />
        </div>
      )}
      <div className="grid gap-1.5">
        <AuthField
          id="register-password"
          name="password"
          type="password"
          label="Password"
          icon={Lock}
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
      <AuthButton type="submit" disabled={pending} className="mt-1">
        {pending ? "Memproses..." : "Daftar"}
      </AuthButton>
    </form>
  );
}
