// Which address the app should treat as the client, kept out of server.mjs so
// it can be tested without starting Next.js.

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

/**
 * The value server.mjs puts in X-Forwarded-For, the one header the app reads
 * (lib/server/http.ts clientIp).
 *
 * - Default: the TCP peer. Whatever the client sent is ignored.
 * - TRUST_PROXY=true and the peer is loopback (nginx or cloudflared on this
 *   machine): believe CF-Connecting-IP first. Cloudflare overwrites that
 *   header at its edge, so a visitor cannot choose it. Without it, believe
 *   the first X-Forwarded-For the local proxy set (nginx sets it from
 *   CF-Connecting-IP). With neither, fall back to the peer, except for a Cloudflare request
 *   (CF-Ray) without a client address, which is "unknown", never local.
 */
export function forwardedFor({ peer, headers, trustProxy }) {
  if (!trustProxy || !LOOPBACK.has(peer)) return peer;
  const cf = single(headers["cf-connecting-ip"]);
  if (cf) return cf;
  // A request that went through Cloudflare but lost its client address must
  // not look like loopback (and so local): that would lift the scan limits.
  if (single(headers["cf-ray"])) return "unknown";
  const forwarded = single(headers["x-forwarded-for"]);
  return forwarded ? forwarded.split(",")[0].trim() || peer : peer;
}

function single(value) {
  const text = Array.isArray(value) ? value[0] : value;
  return typeof text === "string" ? text.trim() : "";
}
