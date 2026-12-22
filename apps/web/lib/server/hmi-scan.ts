import type { ApiErrorCode } from "@loker/contracts";
import {
  DOOR_OPEN_MESSAGE,
  RATE_LIMITS,
  SCAN_MESSAGES,
  hitRateLimit,
  isLocalClientIp,
  listDoorWarnings,
  scanBarcode,
  type Database,
  type ScanAction,
} from "@loker/core";
import { z } from "zod";

/**
 * The one public HMI scan, shared by the /hmi server action and the
 * POST /api/hmi/scan route for custom clients. No login: the barcode itself
 * is the gate. This layer adds the per-IP limit, validates the input, and
 * turns the core result into what a screen shows: the first name only, the
 * instruction, and for a failure the message plus what to do next. Never
 * the email, barcode or full name.
 */

export type HmiScanOutcome = {
  readonly action: ScanAction;
  readonly firstName: string;
  readonly lockerId: string;
  readonly lockerLabel: string;
  /** One plain Indonesian line: what to do now. */
  readonly instruction: string;
};

export type HmiScanFailure = {
  readonly ok: false;
  readonly code: ApiErrorCode;
  readonly message: string;
  /** Next step when the message does not already say it. */
  readonly hint: string | null;
  /** The chosen locker went to someone else: show the choice again. */
  readonly chooseAgain: boolean;
  /** Set when the per-IP limit refused the scan. */
  readonly retryAfterMs?: number;
};

export type HmiScanReply =
  { readonly ok: true; readonly outcome: HmiScanOutcome } | HmiScanFailure;

/** Longer than any code we issue, short enough to bound junk input. */
export const MAX_SCAN_LENGTH = 64;
const MAX_LOCKER_ID_LENGTH = 32;

/** Strict: unknown keys are refused, so a typo in a client fails loudly. */
export const hmiScanBodySchema = z.strictObject({
  code: z.string().trim().min(1).max(MAX_SCAN_LENGTH),
  intent: z.enum(["store", "retrieve"]),
  lockerId: z.string().min(1).max(MAX_LOCKER_ID_LENGTH).nullish(),
});

export type HmiScanBody = z.infer<typeof hmiScanBodySchema>;

export type HmiScanInput = {
  readonly body: unknown;
  readonly ip: string;
};

const HELP_HINT = "Kalau masih gagal, tekan Bantuan.";
export const BAD_INPUT_MESSAGE = "Barcode tidak terbaca";

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? "";
}

export function instructionFor(action: ScanAction): string {
  return action === "retrieve"
    ? "Ambil barangmu, lalu tutup pintu."
    : "Taruh barangmu, lalu tutup pintu.";
}

/**
 * Next step for messages that do not already say it. The "already stored"
 * and "nothing stored" messages end with the step themselves.
 */
export function hintFor(code: string, message: string): string | null {
  if (message === SCAN_MESSAGES.unknown) {
    return "Pakai barcode dari akun kamu. Kalau tetap gagal, tekan Bantuan.";
  }
  if (message === SCAN_MESSAGES.full) return "Coba lagi nanti.";
  if (code === "rate_limited") return "Tunggu sebentar, lalu scan lagi.";
  if (code === "device_offline") return HELP_HINT;
  if (code === "internal" || code === "validation_failed") {
    return "Scan sekali lagi. " + HELP_HINT;
  }
  return null;
}

function failure(
  code: ApiErrorCode,
  message: string,
  extra: Partial<HmiScanFailure> = {},
): HmiScanFailure {
  return {
    ok: false,
    code,
    message,
    hint: hintFor(code, message),
    chooseAgain: false,
    ...extra,
  };
}

export function hmiScan(
  db: Database,
  input: HmiScanInput,
  now: Date,
): HmiScanReply {
  // First, before the rate limit: a refused scan here costs no attempt.
  if (listDoorWarnings(db, now).length > 0) {
    return failure("door_open", DOOR_OPEN_MESSAGE);
  }
  const exempt = isLocalClientIp(input.ip);
  if (!exempt) {
    const limit = hitRateLimit(db, `scan:${input.ip}`, RATE_LIMITS.scan, now);
    if (!limit.allowed) {
      return failure("rate_limited", SCAN_MESSAGES.tooMany, {
        retryAfterMs: limit.retryAfterMs,
      });
    }
  }
  const parsed = hmiScanBodySchema.safeParse(input.body);
  if (!parsed.success) return failure("validation_failed", BAD_INPUT_MESSAGE);
  const { code, intent, lockerId } = parsed.data;
  const result = scanBarcode(
    db,
    code,
    intent,
    intent === "store" ? (lockerId ?? null) : null,
    now,
    { stationActor: `hmi:${input.ip}`.slice(0, 64), skipRateLimit: exempt },
  );
  if (!result.ok) {
    return failure(result.code, result.message, {
      chooseAgain: result.message === SCAN_MESSAGES.taken,
    });
  }
  const { action, userName, lockerLabel } = result.value;
  return {
    ok: true,
    outcome: {
      action,
      firstName: firstName(userName),
      lockerId: result.value.lockerId,
      lockerLabel,
      instruction: instructionFor(action),
    },
  };
}
