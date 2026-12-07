import { transaction, type Database } from "./database.js";
import { iso } from "./result.js";

export type RateLimitRule = {
  readonly limit: number;
  readonly windowMs: number;
};

export const RATE_LIMITS = {
  login: { limit: 10, windowMs: 15 * 60 * 1000 },
  register: { limit: 5, windowMs: 60 * 60 * 1000 },
  unlock: { limit: 6, windowMs: 60 * 1000 },
  scan: { limit: 30, windowMs: 60 * 1000 },
  passwordReset: { limit: 5, windowMs: 60 * 60 * 1000 },
} as const satisfies Record<string, RateLimitRule>;

export type RateLimitResult =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly retryAfterMs: number };

/** Fixed window kept in SQLite, so it holds across Next workers and restarts. */
export function hitRateLimit(
  db: Database,
  key: string,
  rule: RateLimitRule,
  now: Date,
): RateLimitResult {
  return transaction(db, (): RateLimitResult => {
    const row = db
      .prepare("SELECT window_start, count FROM rate_limits WHERE key = ?")
      .get(key) as { window_start: string; count: number } | undefined;
    const windowStart = row ? Date.parse(row.window_start) : NaN;
    if (!row || now.getTime() - windowStart >= rule.windowMs) {
      db.prepare(
        `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
         ON CONFLICT (key) DO UPDATE
         SET window_start = excluded.window_start, count = 1`,
      ).run(key, iso(now));
      return { allowed: true };
    }
    if (row.count >= rule.limit) {
      return {
        allowed: false,
        retryAfterMs: windowStart + rule.windowMs - now.getTime(),
      };
    }
    db.prepare("UPDATE rate_limits SET count = count + 1 WHERE key = ?").run(
      key,
    );
    return { allowed: true };
  });
}
