import {
  RATE_LIMITS,
  SCAN_INTENTS,
  SCAN_MESSAGES,
  hitRateLimit,
  scanBarcode,
  type Database,
  type ScanAction,
  type ScanIntent,
} from "@loker/core";

/**
 * The public HMI scan: no login, the barcode itself is the gate. This layer
 * adds the per-IP limit, checks the input shape, and turns the core result
 * into what the screen shows: the first name only, and for a failure the
 * message plus what to do next. Never the email, barcode or full name.
 */

export type HmiScanOutcome = {
  readonly action: ScanAction;
  readonly firstName: string;
  readonly lockerLabel: string;
};

export type HmiScanReply =
  | { readonly ok: true; readonly outcome: HmiScanOutcome }
  | {
      readonly ok: false;
      /** taken: the chosen locker went to someone else, choose again. */
      readonly kind: "taken" | "error";
      readonly message: string;
      readonly hint: string | null;
    };

export type HmiScanInput = {
  readonly code: unknown;
  readonly intent: unknown;
  readonly lockerId: unknown;
};

/** Longer than any code we issue, short enough to bound junk input. */
export const MAX_SCAN_LENGTH = 64;
const MAX_LOCKER_ID_LENGTH = 32;

const HELP_HINT = "Kalau masih gagal, tekan Bantuan.";
const BAD_INPUT = "Barcode tidak terbaca";

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? "";
}

function failure(message: string, hint: string | null): HmiScanReply {
  return { ok: false, kind: "error", message, hint };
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

type ParsedInput = {
  readonly code: string;
  readonly intent: ScanIntent;
  readonly lockerId: string | null;
};

export function parseScanInput(input: HmiScanInput): ParsedInput | null {
  const { code, intent, lockerId } = input;
  if (typeof code !== "string") return null;
  const trimmed = code.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_SCAN_LENGTH) return null;
  if (!SCAN_INTENTS.includes(intent as ScanIntent)) return null;
  if (lockerId !== null && lockerId !== undefined) {
    if (typeof lockerId !== "string") return null;
    if (lockerId.length === 0 || lockerId.length > MAX_LOCKER_ID_LENGTH) {
      return null;
    }
  }
  return {
    code: trimmed,
    intent: intent as ScanIntent,
    lockerId: intent === "store" ? ((lockerId as string | null) ?? null) : null,
  };
}

export function hmiScan(
  db: Database,
  ip: string,
  input: HmiScanInput,
  now: Date,
): HmiScanReply {
  const limit = hitRateLimit(db, `scan:${ip}`, RATE_LIMITS.scan, now);
  if (!limit.allowed) {
    return failure(
      SCAN_MESSAGES.tooMany,
      hintFor("rate_limited", SCAN_MESSAGES.tooMany),
    );
  }
  const parsed = parseScanInput(input);
  if (!parsed) return failure(BAD_INPUT, hintFor("validation_failed", ""));
  const result = scanBarcode(
    db,
    parsed.code,
    parsed.intent,
    parsed.lockerId,
    now,
    { stationActor: `hmi:${ip}`.slice(0, 64) },
  );
  if (!result.ok) {
    if (result.message === SCAN_MESSAGES.taken) {
      return { ok: false, kind: "taken", message: result.message, hint: null };
    }
    return failure(result.message, hintFor(result.code, result.message));
  }
  return {
    ok: true,
    outcome: {
      action: result.value.action,
      firstName: firstName(result.value.userName),
      lockerLabel: result.value.lockerLabel,
    },
  };
}
