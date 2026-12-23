"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  performLogin,
  performRegister,
  type AuthOutcome,
  type FieldErrors,
} from "@/lib/server/auth-service";
import { dbReady } from "@/lib/server/db";
import { formText } from "@/lib/server/form-data";
import { clientIp } from "@/lib/server/http";
import { safeNextPath } from "@/lib/server/safe-next";
import { getEnv } from "@/lib/server/env";
import { getMailer } from "@/lib/server/mail";
import {
  performForgotPassword,
  performResetPassword,
  type ResetOutcome,
} from "@/lib/server/password-reset-service";
import { endSession, startSession } from "@/lib/server/session";

export type AuthFormState = {
  readonly message: string | null;
  readonly fieldErrors: FieldErrors;
  /** Echoed back so a failed submit keeps what was typed. */
  readonly identifier: string;
  readonly email: string;
  readonly nim: string;
  readonly name: string;
  readonly method: RegisterMethod;
};

export type RegisterMethod = "email" | "nim";

const BLANK_VALUES = {
  identifier: "",
  email: "",
  nim: "",
  name: "",
  method: "email",
} as const;

function methodOf(formData: FormData): RegisterMethod {
  return formText(formData, "method") === "nim" ? "nim" : "email";
}

export async function loginAction(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const identifier = formText(formData, "identifier");
  const outcome = await performLogin(
    await dbReady(),
    { identifier, password: formText(formData, "password") },
    clientIp(await headers()),
    new Date(),
  );
  return finish(outcome, formData, { identifier });
}

export async function registerAction(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const method = methodOf(formData);
  const name = formText(formData, "name");
  const email = formText(formData, "email");
  const nim = formText(formData, "nim");
  // Only the chosen way is sent, so a hidden leftover cannot sign someone up twice.
  const outcome = await performRegister(
    await dbReady(),
    {
      name,
      password: formText(formData, "password"),
      ...(method === "nim" ? { nim } : { email }),
    },
    clientIp(await headers()),
    new Date(),
  );
  return finish(outcome, formData, { email, nim, name, method });
}

async function finish(
  outcome: AuthOutcome,
  formData: FormData,
  values: Partial<Omit<AuthFormState, "message" | "fieldErrors">>,
): Promise<AuthFormState> {
  if (!outcome.ok) {
    return {
      ...BLANK_VALUES,
      ...values,
      message: outcome.message,
      fieldErrors: outcome.fieldErrors,
    };
  }
  await startSession(outcome.session);
  redirect(safeNextPath(formText(formData, "next")));
}

export async function logoutAction(): Promise<void> {
  await endSession();
  redirect("/login");
}

export type ResetFormState =
  ResetOutcome | { readonly ok: null; readonly message: null };

/** PUBLIC_BASE_URL, or in development the address the browser used. */
function resetLinkBase(requestHeaders: Headers): string | null {
  const configured = getEnv().PUBLIC_BASE_URL;
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") return null;
  const host = requestHeaders.get("host");
  return host ? `http://${host}` : null;
}

export async function forgotPasswordAction(
  _prev: ResetFormState,
  formData: FormData,
): Promise<ResetFormState> {
  const requestHeaders = await headers();
  return performForgotPassword(
    await dbReady(),
    getMailer(),
    {
      email: formText(formData, "email"),
      ip: clientIp(requestHeaders),
      baseUrl: resetLinkBase(requestHeaders),
    },
    new Date(),
  );
}

export async function resetPasswordAction(
  _prev: ResetFormState,
  formData: FormData,
): Promise<ResetFormState> {
  return performResetPassword(
    await dbReady(),
    {
      token: formText(formData, "token"),
      password: formText(formData, "password"),
      confirm: formText(formData, "confirm"),
    },
    new Date(),
  );
}
