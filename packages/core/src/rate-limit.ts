import { transaction, type Database } from "./database.js";
import { iso } from "./result.js";

export type RateLimitRule = {
  readonly limit: number;
  readonly windowMs: number;
};

export const RATE_LIMITS = {
  /**
   * Keyed by email + client IP: a stranger cannot lock someone else out by
   * failing their email on purpose. loginIp caps one source across emails,
   * which also bounds the scrypt work a single device can trigger.
   */
  login: { limit: 10, windowMs: 15 * 60 * 1000 },
  loginIp: { limit: 30, windowMs: 15 * 60 * 1000 },
  changePassword: { limit: 5, windowMs: 15 * 60 * 1000 },
  register: { limit: 5, windowMs: 60 * 60 * 1000 },
  /**
   * Locker operations (admin Buka/Lepas, I/O tests) have no limit at all.
   * Scans and HMI reads are limited only for public client addresses, see
   * isLocalClientIp; the kiosk and the local network are exempt.
   * HMI scans per public client IP; the web checks it before scanBarcode.
   */
  scan: { limit: 30, windowMs: 60 * 1000 },
  /** Attempts per barcode, checked inside scanBarcode. */
  scanCode: { limit: 10, windowMs: 60 * 1000 },
  passwordReset: { limit: 5, windowMs: 60 * 60 * 1000 },
} as const satisfies Record<string, RateLimitRule>;

const LONGEST_WINDOW_MS = Math.max(
  ...Object.values(RATE_LIMITS).map((rule) => rule.windowMs),
);

function ipv4Octets(text: string): number[] | null {
  const parts = text.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map((part) =>
    /^\d{1,3}$/.test(part) ? Number(part) : Number.NaN,
  );
  return octets.every((n) => n >= 0 && n <= 255) ? octets : null;
}

function isPrivateIpv4(octets: readonly number[]): boolean {
  const [a = 0, b = 0] = octets;
  return (
    a === 127 ||
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

/**
 * True for the kiosk and the local network: loopback, private LAN and
 * link-local addresses, plus "local" (no address known, a direct call without
 * the proxy header). Anything that is not a clean single address is public.
 * The caller must pass the real client IP that server.mjs derived, never a
 * raw header: a tunnel request arrives from 127.0.0.1 but carries the
 * visitor's address.
 */
export function isLocalClientIp(ip: string): boolean {
  if (ip === "local") return true;
  const text = ip.toLowerCase();
  const v4 = ipv4Octets(text);
  if (v4) return isPrivateIpv4(v4);
  if (!/^[0-9a-f:.]+$/.test(text) || !text.includes(":")) return false;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (mapped) {
    const octets = ipv4Octets(mapped[1] ?? "");
    return octets !== null && isPrivateIpv4(octets);
  }
  if (text === "::1") return true;
  const first = Number.parseInt(text.split(":")[0] ?? "", 16);
  if (Number.isNaN(first)) return false;
  return (
    (first >= 0xfc00 && first <= 0xfdff) || (first >= 0xfe80 && first <= 0xfebf)
  );
}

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
    // Every key is per IP or per email, so the table would grow forever.
    db.prepare("DELETE FROM rate_limits WHERE window_start < ?").run(
      iso(new Date(now.getTime() - LONGEST_WINDOW_MS)),
    );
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
