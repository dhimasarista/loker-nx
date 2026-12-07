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

const app = next({ dev: false, hostname, port });
const handle = app.getRequestHandler();

await app.prepare();

createServer((req, res) => {
  req.headers["x-forwarded-for"] = req.socket.remoteAddress ?? "unknown";
  handle(req, res);
}).listen(port, hostname, () => {
  console.log(`> loker-web listening on http://${hostname}:${port}`);
});
