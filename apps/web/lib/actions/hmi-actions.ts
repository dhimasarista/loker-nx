"use server";

import { headers } from "next/headers";
import { getDb } from "@/lib/server/db";
import { hmiScan, type HmiScanReply } from "@/lib/server/hmi-scan";
import { clientIp } from "@/lib/server/http";

/**
 * The HMI scan. Public on purpose: no session, the barcode is the gate.
 * Abuse is bounded by the per-IP limit here and the per-code limit in core.
 */
export async function hmiScanAction(
  code: string,
  intent: "store" | "retrieve",
  lockerId: string | null,
): Promise<HmiScanReply> {
  const ip = clientIp(await headers());
  return hmiScan(getDb(), ip, { code, intent, lockerId }, new Date());
}
