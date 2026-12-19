"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { errorState, okState, type ActionState } from "@/lib/action-state";
import { getEnv } from "@/lib/server/env";
import {
  KIOSK_ID,
  PRESENCE_COOKIE,
  createPresenceToken,
  presenceCookieOptions,
} from "@/lib/server/presence";
import { MUST_CHANGE_MESSAGE, getReadyUser } from "@/lib/server/session";

/**
 * Stands in for scanning the kiosk QR when there is no kiosk (a preview).
 * Refuses unless DEMO_KIOSK=true, so a real site never lets anyone skip the
 * scan.
 */
export async function simulateKioskScanAction(): Promise<ActionState> {
  if (!getEnv().DEMO_KIOSK) return errorState("Tidak tersedia");
  const ready = await getReadyUser();
  if ("error" in ready) {
    return errorState(
      ready.error === "signed_out"
        ? "Sesi berakhir, silakan masuk lagi"
        : MUST_CHANGE_MESSAGE,
    );
  }
  (await cookies()).set(
    PRESENCE_COOKIE,
    createPresenceToken(KIOSK_ID, new Date()),
    presenceCookieOptions(),
  );
  revalidatePath("/app/dashboard");
  return okState("Kehadiran tercatat");
}
