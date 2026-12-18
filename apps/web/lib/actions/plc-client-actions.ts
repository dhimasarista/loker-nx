"use server";

import { revalidatePath } from "next/cache";
import { errorState, type ActionState } from "@/lib/action-state";
import { getDb } from "@/lib/server/db";
import { formText } from "@/lib/server/form-data";
import {
  adminDecidePlcClient,
  type PlcClientDecision,
} from "@/lib/server/plc-client-service";
import { MUST_CHANGE_MESSAGE, getReadyUser } from "@/lib/server/session";

async function decide(
  decision: PlcClientDecision,
  formData: FormData,
): Promise<ActionState> {
  const ready = await getReadyUser();
  if ("error" in ready) {
    return errorState(
      ready.error === "signed_out"
        ? "Sesi berakhir, silakan masuk lagi"
        : MUST_CHANGE_MESSAGE,
    );
  }
  const state = adminDecidePlcClient(
    getDb(),
    ready.user,
    decision,
    formText(formData, "ip"),
    new Date(),
  );
  revalidatePath("/app/system");
  return state;
}

export async function approvePlcClientAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return decide("approve", formData);
}

export async function rejectPlcClientAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return decide("reject", formData);
}

export async function revokePlcClientAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  return decide("revoke", formData);
}
