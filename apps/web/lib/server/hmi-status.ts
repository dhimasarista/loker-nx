import {
  getHelpSettings,
  helpLines,
  hitRateLimit,
  listHmiLockers,
  type Database,
  type HelpLine,
  type HmiLockerCell,
  type RateLimitRule,
} from "@loker/core";

/**
 * What the public HMI polls every few seconds: the locker cells (no names)
 * and the Bantuan texts, so an admin's edit reaches a kiosk that never
 * reloads. Nothing in here identifies a user.
 */

export type HmiHelp = {
  readonly title: string;
  readonly lines: readonly HelpLine[];
};

export type HmiStatus = {
  readonly lockers: readonly HmiLockerCell[];
  readonly help: HmiHelp;
};

/** One screen polls 20 times a minute; this leaves room for a few tabs. */
export const HMI_STATUS_RATE: RateLimitRule = { limit: 120, windowMs: 60_000 };

export function loadHmiStatus(db: Database): HmiStatus {
  const help = getHelpSettings(db);
  return {
    lockers: listHmiLockers(db),
    help: { title: help.title, lines: helpLines(help) },
  };
}

export type HmiStatusReply =
  | { readonly ok: true; readonly status: HmiStatus }
  | { readonly ok: false; readonly retryAfterMs: number };

export function hmiStatusForIp(
  db: Database,
  ip: string,
  now: Date,
): HmiStatusReply {
  const limit = hitRateLimit(db, `hmi-status:${ip}`, HMI_STATUS_RATE, now);
  if (!limit.allowed) return { ok: false, retryAfterMs: limit.retryAfterMs };
  return { ok: true, status: loadHmiStatus(db) };
}
