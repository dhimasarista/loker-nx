import {
  getHelpSettings,
  helpLines,
  hitRateLimit,
  isLocalClientIp,
  listDoorWarnings,
  listHmiLockers,
  type Database,
  type HmiLockerCell,
  type RateLimitResult,
  type RateLimitRule,
} from "@loker/core";

/**
 * Public read data of the HMI: the locker cells (no names) for
 * GET /api/hmi/lockers and the Bantuan texts for GET /api/hmi/help. Nothing
 * in here identifies a user.
 */

export type HmiHelpLine = {
  readonly label: string;
  readonly value: string;
  /** Phone numbers, shown large. */
  readonly large: boolean;
};

export type HmiHelp = {
  readonly title: string;
  readonly lines: readonly HmiHelpLine[];
};

export type HmiLockers = {
  readonly lockers: readonly HmiLockerCell[];
  /** Labels of lockers whose door stays open; empty = no warning. */
  readonly doorWarning: readonly string[];
};

/**
 * One budget per IP for both read routes. A screen polls the lockers 20
 * times a minute and the help twice; this leaves room for a few tabs.
 */
export const HMI_READ_RATE: RateLimitRule = { limit: 120, windowMs: 60_000 };

export function loadHmiLockers(
  db: Database,
  now: Date = new Date(),
): HmiLockers {
  return {
    lockers: listHmiLockers(db),
    doorWarning: listDoorWarnings(db, now),
  };
}

export function loadHmiHelp(db: Database): HmiHelp {
  const help = getHelpSettings(db);
  return {
    title: help.title,
    lines: helpLines(help).map(({ label, value, large }) => ({
      label,
      value,
      large,
    })),
  };
}

export function hitHmiReadLimit(
  db: Database,
  ip: string,
  now: Date,
): RateLimitResult {
  if (isLocalClientIp(ip)) return { allowed: true };
  return hitRateLimit(db, `hmi-read:${ip}`, HMI_READ_RATE, now);
}
