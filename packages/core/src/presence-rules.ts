import { isIP } from "node:net";

const EARTH_RADIUS_M = 6_371_000;

export type GeoPoint = { readonly lat: number; readonly lon: number };

/** Great-circle (haversine) distance in metres. */
export function distanceMeters(a: GeoPoint, b: GeoPoint): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function ipv4ToInt(ip: string): number | null {
  if (isIP(ip) !== 4) return null;
  return ip.split(".").reduce((acc, part) => acc * 256 + Number(part), 0);
}

/** "::ffff:192.168.1.5" is the same host as "192.168.1.5". */
export function normalizeIp(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip.trim());
  return mapped?.[1] ?? ip.trim();
}

/** A valid IPv4 CIDR ("192.168.1.0/24") or a single IPv4 address. */
export function isValidCidr(entry: string): boolean {
  const [base, bits, extra] = entry.trim().split("/");
  if (extra !== undefined || ipv4ToInt(base ?? "") === null) return false;
  if (bits === undefined) return true;
  return /^\d{1,2}$/.test(bits) && Number(bits) <= 32;
}

/** True when the IPv4 address falls in any of the CIDR entries. */
export function ipInCidrs(ip: string, cidrs: readonly string[]): boolean {
  const addr = ipv4ToInt(normalizeIp(ip));
  if (addr === null) return false;
  return cidrs.some((entry) => {
    if (!isValidCidr(entry)) return false;
    const [base, bits] = entry.trim().split("/");
    const length = bits === undefined ? 32 : Number(bits);
    const network = ipv4ToInt(base ?? "");
    if (network === null) return false;
    if (length === 0) return true;
    const block = 2 ** (32 - length);
    return Math.floor(addr / block) === Math.floor(network / block);
  });
}
