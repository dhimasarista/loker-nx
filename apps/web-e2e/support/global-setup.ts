import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getPlcStatus, openDatabase } from "@loker/core";
import { SMTPServer } from "smtp-server";
import { DB_PATH, MAIL_DIR, SMTP_PORT } from "./env";

const PLC_READY_TIMEOUT_MS = 30_000;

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

/** True once the PLC runtime's heartbeat in the e2e database says online. */
function plcOnline(): boolean {
  if (!existsSync(DB_PATH)) return false;
  const db = openDatabase(DB_PATH);
  try {
    return getPlcStatus(db, new Date()).online;
  } finally {
    db.close();
  }
}

/**
 * The web runs the PLC runtime (simulator) in its own process; unlocks are
 * refused until its first heartbeat reports the PLC online.
 */
async function waitForPlc(): Promise<void> {
  const deadline = Date.now() + PLC_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      if (plcOnline()) return;
    } catch {
      // Database busy or still being created by the web.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("the PLC runtime did not come online");
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  const mail = await startMailSink();
  await waitForPlc();
  return async () => {
    await new Promise<void>((resolve) => mail.close(() => resolve()));
  };
}
