import { appendAudit } from "./audit.js";
import type { Database } from "./database.js";
import { isValidCidr } from "./presence-rules.js";
import { fail, iso, ok, type Result } from "./result.js";

/**
 * How the site proves a user is on location before a locker opens. Each
 * check is switched on or off by an admin; every enabled check must pass.
 * A failed check never blocks the web, only the unlock.
 */
export type PresenceSettings = {
  /** Scan the QR on the kiosk screen (a 10 minute cookie). */
  readonly qr: boolean;
  /** The request must come straight from the site's own network. */
  readonly network: { readonly enabled: boolean; readonly cidrs: string[] };
  /** The phone's reported position must be near the site. */
  readonly gps: {
    readonly enabled: boolean;
    readonly lat: number | null;
    readonly lon: number | null;
    readonly radiusM: number;
  };
};

export const MIN_RADIUS_M = 10;
export const MAX_RADIUS_M = 5000;
export const DEFAULT_RADIUS_M = 100;
const MAX_CIDRS = 20;
const KEY = "presence";

export const DEFAULT_PRESENCE: PresenceSettings = {
  qr: true,
  network: { enabled: false, cidrs: [] },
  gps: { enabled: false, lat: null, lon: null, radiusM: DEFAULT_RADIUS_M },
};

export function getPresenceSettings(db: Database): PresenceSettings {
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = ?")
    .get(KEY) as { value: string } | undefined;
  if (!row) return DEFAULT_PRESENCE;
  try {
    const parsed = JSON.parse(row.value) as Partial<PresenceSettings>;
    return {
      qr: parsed.qr ?? DEFAULT_PRESENCE.qr,
      network: { ...DEFAULT_PRESENCE.network, ...parsed.network },
      gps: { ...DEFAULT_PRESENCE.gps, ...parsed.gps },
    };
  } catch {
    // A damaged row must not open everything: fall back to the strict default.
    return DEFAULT_PRESENCE;
  }
}

function validate(input: PresenceSettings): string | null {
  const { network, gps } = input;
  if (network.cidrs.length > MAX_CIDRS) {
    return `At most ${MAX_CIDRS} networks`;
  }
  const badCidr = network.cidrs.find((c) => !isValidCidr(c));
  if (badCidr) {
    return `"${badCidr}" is not a valid network. Example: 192.168.1.0/24`;
  }
  if (network.enabled && network.cidrs.length === 0) {
    return "Enter at least one site network";
  }
  if (
    gps.enabled &&
    (gps.lat === null ||
      gps.lon === null ||
      !(gps.lat >= -90 && gps.lat <= 90) ||
      !(gps.lon >= -180 && gps.lon <= 180))
  ) {
    return "Enter the site point (latitude -90 to 90, longitude -180 to 180)";
  }
  if (
    !Number.isFinite(gps.radiusM) ||
    gps.radiusM < MIN_RADIUS_M ||
    gps.radiusM > MAX_RADIUS_M
  ) {
    return `Radius ${MIN_RADIUS_M} to ${MAX_RADIUS_M} meters`;
  }
  return null;
}

export function savePresenceSettings(
  db: Database,
  input: PresenceSettings,
  actor: string,
  now: Date,
): Result<PresenceSettings> {
  const problem = validate(input);
  if (problem) return fail("validation_failed", problem);
  db.prepare(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(KEY, JSON.stringify(input), iso(now));
  const on = [
    input.qr ? "qr" : null,
    input.network.enabled ? "network" : null,
    input.gps.enabled ? "gps" : null,
  ].filter(Boolean);
  appendAudit(
    db,
    {
      actor,
      action: "presence_settings_save",
      result: "ok",
      detail: on.length > 0 ? `on: ${on.join(", ")}` : "all off",
    },
    now,
  );
  return ok(input);
}
