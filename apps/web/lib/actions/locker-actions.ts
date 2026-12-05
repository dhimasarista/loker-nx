"use server";

import { revalidatePath } from "next/cache";
import { errorState, type ActionState } from "@/lib/action-state";
import { getDb } from "@/lib/server/db";
import { formInt, formText } from "@/lib/server/form-data";
import { bookLocker, releaseOwn } from "@/lib/server/locker-service";
import { getCurrentUser } from "@/lib/server/session";

const DASHBOARD = "/app/dashboard";
const SIGNED_OUT = errorState("Sesi berakhir, silakan masuk lagi");

export async function bookLockerAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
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
  const user = await getCurrentUser();
  if (!user) return SIGNED_OUT;
  const state = releaseOwn(getDb(), user, new Date());
  revalidatePath(DASHBOARD);
  return state;
}
