"use server";

import { savePresenceSettings, type PresenceSettings } from "@loker/core";
import { revalidatePath } from "next/cache";
import { errorState, okState, type ActionState } from "@/lib/action-state";
import { getDb } from "@/lib/server/db";
import { formText } from "@/lib/server/form-data";
import { MUST_CHANGE_MESSAGE, getReadyUser } from "@/lib/server/session";

function number(raw: string): number | null {
  const trimmed = raw.trim().replace(",", ".");
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/** Admin only: which presence checks guard the Buka button. */
export async function savePresenceSettingsAction(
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
  if (ready.user.role !== "admin") {
    return errorState("Hanya admin yang boleh melakukan ini");
  }
  const checked = (name: string) => formData.get(name) === "on";
  const input: PresenceSettings = {
    qr: checked("qr"),
    network: {
      enabled: checked("networkEnabled"),
      cidrs: formText(formData, "cidrs")
        .split(/[\s,;]+/)
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0),
    },
    gps: {
      enabled: checked("gpsEnabled"),
      lat: number(formText(formData, "lat")),
      lon: number(formText(formData, "lon")),
      radiusM: number(formText(formData, "radiusM")) ?? Number.NaN,
    },
  };
  const result = savePresenceSettings(
    getDb(),
    input,
    ready.user.id,
    new Date(),
  );
  if (!result.ok) return errorState(result.message);
  revalidatePath("/app/system");
  revalidatePath("/app/dashboard");
  return okState("Pengaturan bukti kehadiran disimpan");
}
