import { distanceMeters, ipInCidrs, type PresenceSettings } from "@loker/core";
import { verifyGeoToken, verifyPresence } from "./presence";

export type Check = "qr" | "network" | "gps";

export type PresenceInput = {
  readonly qrToken: string | undefined;
  readonly geoToken: string | undefined;
  /** The client address the server saw (the TCP peer, or the proxy's header). */
  readonly ip: string;
  readonly now: Date;
};

export type PresenceStatus = {
  /** The checks an admin switched on. Empty = nothing is required. */
  readonly required: readonly Check[];
  /** Required checks that have not passed. */
  readonly missing: readonly Check[];
  readonly ok: boolean;
  readonly qrExpiresAt: string | null;
  readonly geoExpiresAt: string | null;
};

/** Every enabled check must pass; a disabled one is not looked at. */
export function evaluatePresence(
  settings: PresenceSettings,
  input: PresenceInput,
): PresenceStatus {
  const qr = verifyPresence(input.qrToken, input.now);
  const geoExpiresAt = verifyGeoToken(input.geoToken, input.now);
  const passed: Record<Check, boolean> = {
    qr: qr !== null,
    network: ipInCidrs(input.ip, settings.network.cidrs),
    gps: geoExpiresAt !== null,
  };
  const required: Check[] = [];
  if (settings.qr) required.push("qr");
  if (settings.network.enabled) required.push("network");
  if (settings.gps.enabled) required.push("gps");
  const missing = required.filter((check) => !passed[check]);
  return {
    required,
    missing,
    ok: missing.length === 0,
    qrExpiresAt: qr?.expiresAt ?? null,
    geoExpiresAt,
  };
}

export const PRESENCE_MESSAGE: Readonly<Record<Check, string>> = {
  qr: "Pindai QR di kiosk dulu",
  network: "Sambungkan HP ke Wi-Fi lokasi dulu",
  gps: "Izinkan lokasi dan dekati loker dulu",
};

export type GeoVerdict =
  { readonly ok: true } | { readonly ok: false; readonly message: string };

/** Judges one position report against the site point and radius. */
export function judgePosition(
  settings: PresenceSettings,
  report: { lat: number; lon: number; accuracyM: number },
): GeoVerdict {
  const { gps } = settings;
  if (!gps.enabled || gps.lat === null || gps.lon === null) {
    return { ok: false, message: "Pemeriksaan lokasi tidak aktif" };
  }
  const { lat, lon, accuracyM } = report;
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    !Number.isFinite(accuracyM) ||
    Math.abs(lat) > 90 ||
    Math.abs(lon) > 180 ||
    accuracyM < 0
  ) {
    return { ok: false, message: "Data lokasi tidak valid" };
  }
  // A reading less precise than the radius proves nothing either way.
  if (accuracyM > gps.radiusM) {
    return {
      ok: false,
      message: `Sinyal GPS kurang tepat (±${Math.round(accuracyM)} m). Coba lagi di dekat jendela atau di luar ruangan.`,
    };
  }
  const away = distanceMeters({ lat, lon }, { lat: gps.lat, lon: gps.lon });
  if (away > gps.radiusM) {
    return {
      ok: false,
      message: `Kamu sekitar ${Math.round(away)} m dari lokasi, batasnya ${gps.radiusM} m`,
    };
  }
  return { ok: true };
}
