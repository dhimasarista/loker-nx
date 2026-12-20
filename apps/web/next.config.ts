import type { NextConfig } from "next";

/**
 * No full CSP: Next.js injects inline scripts, and a nonce setup is not worth
 * it for a LAN app. These cover framing, MIME sniffing, and the reset token
 * in /reset-password?t=... leaking through Referer.
 */
const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  // @loker/core opens SQLite through node:sqlite, @loker/mailer brings
  // nodemailer and @loker/plc-runtime brings modbus-serial (native serial
  // bindings); load them from node_modules at runtime instead of bundling.
  serverExternalPackages: [
    "@loker/core",
    "@loker/mailer",
    "@loker/plc-runtime",
    "modbus-serial",
  ],
  // `next dev` only: let another PC on the site network (an HMI browser) open
  // the dev server by IP. Without this its HMR socket is refused and the page
  // never becomes interactive. Ignored by `next start` / server.mjs.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*"],
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: SECURITY_HEADERS }];
  },
};

export default nextConfig;
