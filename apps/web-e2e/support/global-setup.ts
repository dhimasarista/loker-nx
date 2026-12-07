import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SMTPServer } from "smtp-server";
import {
  BASE_URL,
  GATEWAY_DIR,
  KIOSK_TOKEN,
  MAIL_DIR,
  SERVER_ENV,
  SMTP_PORT,
} from "./env";

const GATEWAY_READY_TIMEOUT_MS = 30_000;

/** Accepts every message and writes it to MAIL_DIR for the tests to read. */
function startMailSink(): Promise<SMTPServer> {
  mkdirSync(MAIL_DIR, { recursive: true });
  let count = 0;
  const server = new SMTPServer({
    authOptional: true,
    disabledCommands: ["STARTTLS"],
    logger: false,
    onData(stream, _session, callback) {
      const chunks: Buffer[] = [];
      stream.on("data", (chunk: Buffer) => chunks.push(chunk));
      stream.on("end", () => {
        count++;
        const file = path.join(MAIL_DIR, `${Date.now()}-${count}.eml`);
        writeFileSync(file, Buffer.concat(chunks));
        callback();
      });
    },
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(SMTP_PORT, "127.0.0.1", () => resolve(server));
  });
}

function startGateway(): ChildProcess {
  const child = spawn(process.execPath, ["dist/main.js"], {
    cwd: GATEWAY_DIR,
    env: { ...process.env, ...SERVER_ENV },
    // Errors only; the INFO stream would bury the test report.
    stdio: ["ignore", "ignore", "inherit"],
  });
  child.on("exit", (code) => {
    if (code !== null && code !== 0) {
      console.error(`[e2e] gateway exited with code ${code}`);
    }
  });
  return child;
}

/** The web refuses unlocks until it sees the gateway's heartbeat. */
async function waitForGateway(): Promise<void> {
  const deadline = Date.now() + GATEWAY_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE_URL}/api/kiosk/lockers`, {
        headers: { authorization: `Bearer ${KIOSK_TOKEN}` },
      });
      if (response.ok) {
        const body = (await response.json()) as {
          gateway: { online: boolean; plcOnline: boolean };
        };
        if (body.gateway.online && body.gateway.plcOnline) return;
      }
    } catch {
      // Web still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("gateway did not come online");
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  const mail = await startMailSink();
  const gateway = startGateway();
  await waitForGateway();
  return async () => {
    gateway.kill();
    await new Promise<void>((resolve) => mail.close(() => resolve()));
  };
}
