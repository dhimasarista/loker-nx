"use server";

import { PLC_SETTING_KEYS, type PlcSettings } from "@loker/core";
import { revalidatePath } from "next/cache";
import { errorState, okState, type ActionState } from "@/lib/action-state";
import { getDb } from "@/lib/server/db";
import { formText } from "@/lib/server/form-data";
import { restartPlcRuntime } from "@/lib/server/plc-runtime";
import { adminSavePlcSettings } from "@/lib/server/plc-settings-service";
import { MUST_CHANGE_MESSAGE, getReadyUser } from "@/lib/server/session";

export async function savePlcSettingsAction(
  _prev: ActionState,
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
  const values: Partial<Record<(typeof PLC_SETTING_KEYS)[number], string>> = {};
  for (const key of PLC_SETTING_KEYS) {
    if (formData.has(key)) values[key] = formText(formData, key);
  }
  const state = adminSavePlcSettings(
    getDb(),
    ready.user,
    values as PlcSettings,
    new Date(),
  );
  if (state.status !== "ok") return state;
  await restartPlcRuntime();
  revalidatePath("/app/system");
  return okState("Tersimpan, koneksi PLC dimulai ulang");
}
