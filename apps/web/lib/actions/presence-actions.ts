"use server";

import { getPresenceSettings } from "@loker/core";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { errorState, okState, type ActionState } from "@/lib/action-state";
import { getDb } from "@/lib/server/db";
import {
  GEO_COOKIE,
  createGeoToken,
  geoCookieOptions,
} from "@/lib/server/presence";
import { judgePosition } from "@/lib/server/presence-policy";
import { MUST_CHANGE_MESSAGE, getReadyUser } from "@/lib/server/session";

/**
 * The phone reports where it is; the server compares it with the site point.
 * The position comes from the client, so this is a convenience check, not
 * proof: a phone that fakes its GPS passes it.
 */
export async function reportLocationAction(
  lat: number,
  lon: number,
  accuracyM: number,
): Promise<ActionState> {
  const ready = await getReadyUser();
  if ("error" in ready) {
    return errorState(
      ready.error === "signed_out"
        ? "Session expired, please sign in again"
        : MUST_CHANGE_MESSAGE,
    );
  }
  const verdict = judgePosition(getPresenceSettings(getDb()), {
    lat: Number(lat),
    lon: Number(lon),
    accuracyM: Number(accuracyM),
  });
  if (!verdict.ok) return errorState(verdict.message);
  (await cookies()).set(
    GEO_COOKIE,
    createGeoToken(new Date()),
    geoCookieOptions(),
  );
  revalidatePath("/app/dashboard");
  return okState("Lokasi sesuai");
}
