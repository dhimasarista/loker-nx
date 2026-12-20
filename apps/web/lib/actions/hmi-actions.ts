"use server";

import { headers } from "next/headers";
import { getDb } from "@/lib/server/db";
import { hmiScan, type HmiScanReply } from "@/lib/server/hmi-scan";
import { clientIp } from "@/lib/server/http";

/**
 * The /hmi scan. Public on purpose: no session, the barcode is the gate.
 * Same function as POST /api/hmi/scan, so both share the limits.
 */
export async function hmiScanAction(
  code: string,
  intent: "store" | "retrieve",
  lockerId: string | null,
): Promise<HmiScanReply> {
  const ip = clientIp(await headers());
  return hmiScan(getDb(), { body: { code, intent, lockerId }, ip }, new Date());
}
