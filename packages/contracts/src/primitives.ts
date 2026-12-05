import { z } from "zod";

/**
 * Wire timestamp: UTC with exactly 3 fractional digits, e.g.
 * 2026-12-05T10:00:00.000Z (what Date.prototype.toISOString emits). One fixed
 * shape keeps SQL string comparisons on these columns in time order.
 */
export const timestampSchema = z.iso.datetime({ precision: 3 });

/** Used in URLs (/l/{lockerId}) and logs, so only a safe charset. */
export const lockerIdSchema = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9_-]+$/);
export const userIdSchema = z.string().trim().min(1).max(64);

export type LockerId = z.infer<typeof lockerIdSchema>;
export type UserId = z.infer<typeof userIdSchema>;

export function isAfter(later: string, earlier: string): boolean {
  return Date.parse(later) > Date.parse(earlier);
}
