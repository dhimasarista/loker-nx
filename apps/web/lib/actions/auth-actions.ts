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
  readonly email: string;
  readonly name: string;
};

export async function loginAction(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = formText(formData, "email");
  const outcome = await performLogin(
    await dbReady(),
    { email, password: formText(formData, "password") },
    clientIp(await headers()),
    new Date(),
  );
  return finish(outcome, formData, { email, name: "" });
}

export async function registerAction(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = formText(formData, "email");
  const name = formText(formData, "name");
  const outcome = await performRegister(
    await dbReady(),
    { email, name, password: formText(formData, "password") },
    clientIp(await headers()),
    new Date(),
  );
  return finish(outcome, formData, { email, name });
}

async function finish(
  outcome: AuthOutcome,
  formData: FormData,
  values: { email: string; name: string },
): Promise<AuthFormState> {
  if (!outcome.ok) {
    return {
      message: outcome.message,
      fieldErrors: outcome.fieldErrors,
      ...values,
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
