"use server";

import { revalidatePath } from "next/cache";
import { errorState, type ActionState } from "@/lib/action-state";
import { getDb } from "@/lib/server/db";
import { formInt, formText } from "@/lib/server/form-data";
import { bookLocker, extendOwn, releaseOwn } from "@/lib/server/locker-service";
import { MUST_CHANGE_MESSAGE, getReadyUser } from "@/lib/server/session";

const DASHBOARD = "/app/dashboard";
const SIGNED_OUT = errorState("Sesi berakhir, silakan masuk lagi");
const MUST_CHANGE = errorState(MUST_CHANGE_MESSAGE);

export async function bookLockerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const ready = await getReadyUser();
  if ("error" in ready) {
    return ready.error === "signed_out" ? SIGNED_OUT : MUST_CHANGE;
  }
  const { user } = ready;
  const state = bookLocker(
    getDb(),
    user,
    {
      lockerId: formText(formData, "lockerId"),
      days: formInt(formData, "days"),
    },
    new Date(),
  );
  revalidatePath(DASHBOARD);
  return state;
}

export async function releaseLockerAction(): Promise<ActionState> {
  const ready = await getReadyUser();
  if ("error" in ready) {
    return ready.error === "signed_out" ? SIGNED_OUT : MUST_CHANGE;
  }
  const { user } = ready;
  const state = releaseOwn(getDb(), user, new Date());
  revalidatePath(DASHBOARD);
  return state;
}

export async function extendLockerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const ready = await getReadyUser();
  if ("error" in ready) {
    return ready.error === "signed_out" ? SIGNED_OUT : MUST_CHANGE;
  }
  const { user } = ready;
  const state = extendOwn(getDb(), user, formInt(formData, "days"), new Date());
  revalidatePath(DASHBOARD);
  return state;
}
