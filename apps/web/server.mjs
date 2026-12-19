// Production entry point (`pnpm start`, the loker-web service).
//
// Phones reach this process directly over the site Wi-Fi; there is no
// reverse proxy. `next start` keeps an incoming X-Forwarded-For header as
// is, so any client could pick the IP that rate limits are keyed by. Here the
// header is overwritten with the TCP peer address before Next.js sees it.
import { createServer } from "node:http";
import next from "next";

const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const hostname = process.env.HOSTNAME ?? "0.0.0.0";

// Opt-in for a reverse proxy on this same machine (nginx behind a tunnel):
// only a loopback peer is believed, and only about X-Forwarded-For, which
// the proxy itself must set from a header it trusts (CF-Connecting-IP).
const trustProxy = process.env.TRUST_PROXY === "true";
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

const app = next({ dev: false, hostname, port });
const handle = app.getRequestHandler();

await app.prepare();

createServer((req, res) => {
  const peer = req.socket.remoteAddress ?? "unknown";
  const proxied = trustProxy && LOOPBACK.has(peer);
  if (!proxied || !req.headers["x-forwarded-for"]) {
    req.headers["x-forwarded-for"] = peer;
  }
  handle(req, res);
}).listen(port, hostname, () => {
  console.log(`> loker-web listening on http://${hostname}:${port}`);
});
