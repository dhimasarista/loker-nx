"use server";

import { revalidatePath } from "next/cache";
import { errorState, type ActionState } from "@/lib/action-state";
import { getDb } from "@/lib/server/db";
import { formText } from "@/lib/server/form-data";
import { adminSaveHelp, helpFromForm } from "@/lib/server/hmi-help";
import { MUST_CHANGE_MESSAGE, getReadyUser } from "@/lib/server/session";

/** Admin only: the contact texts on the HMI's Bantuan overlay. */
export async function saveHelpSettingsAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const ready = await getReadyUser();
  if ("error" in ready) {
    return errorState(
      ready.error === "signed_out"
        ? "Session expired, please sign in again"
        : MUST_CHANGE_MESSAGE,
    );
  }
  const values = helpFromForm((key) => formText(formData, key));
  const state = adminSaveHelp(getDb(), ready.user, values, new Date());
  if (state.status === "ok") revalidatePath("/app/system");
  return state;
}
