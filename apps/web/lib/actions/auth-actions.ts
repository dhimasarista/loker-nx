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
