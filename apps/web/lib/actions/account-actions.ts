"use server";

import { revalidatePath } from "next/cache";
import { errorState, type ActionState } from "@/lib/action-state";
import { performChangePassword } from "@/lib/server/account-service";
import { getDb } from "@/lib/server/db";
import { formText } from "@/lib/server/form-data";
import { currentSessionToken, getCurrentUser } from "@/lib/server/session";

export async function changePasswordAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const [user, token] = await Promise.all([
    getCurrentUser(),
    currentSessionToken(),
  ]);
  if (!user || !token) return errorState("Sesi berakhir, silakan masuk lagi");
  const state = await performChangePassword(
    getDb(),
    user,
    token,
    {
      currentPassword: formText(formData, "currentPassword"),
      newPassword: formText(formData, "newPassword"),
      confirm: formText(formData, "confirm"),
    },
    new Date(),
  );
  revalidatePath("/app", "layout");
  return state;
}
