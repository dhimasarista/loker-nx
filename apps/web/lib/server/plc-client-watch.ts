import {
  listAdminEmails,
  listUnnotifiedPending,
  markPlcClientsNotified,
  type Database,
} from "@loker/core";
import { plcClientPendingEmail, type Mailer } from "@loker/mailer";
import { dbReady } from "./db";
import { getEnv } from "./env";
import { getMailer } from "./mail";

export const WATCH_INTERVAL_MS = 10_000;

/**
 * Emails the admins once per new PLC client IP waiting for approval. Marked
 * before sending, so a dead SMTP server does not mean a mail every check.
 * Returns the IPs announced.
 */
export async function checkPlcClients(
  db: Database,
  mailer: Mailer,
  now: Date,
  baseUrl?: string,
): Promise<string[]> {
  const pending = listUnnotifiedPending(db);
  if (pending.length === 0) return [];
  markPlcClientsNotified(
    db,
    pending.map((c) => c.ip),
    now,
  );
  const to = listAdminEmails(db);
  const url = baseUrl ? `${baseUrl.replace(/\/+$/, "")}/app/system` : undefined;
  for (const client of pending) {
    if (to.length === 0) break;
    const content = plcClientPendingEmail({
      ip: client.ip,
      unitId: client.unitId,
      ...(url ? { url } : {}),
    });
    try {
      await mailer.send({ to, ...content });
    } catch (error) {
      console.error(`[mail] alert "${content.subject}" failed:`, error);
    }
  }
  return pending.map((c) => c.ip);
}

type WatchHolder = { __lokerPlcClientWatch?: () => void };

/**
 * Started once per server process from instrumentation.ts. Does nothing
 * when mail is off. Returns a stop function (tests, hot reload).
 */
export function startPlcClientWatch(
  intervalMs: number = WATCH_INTERVAL_MS,
): () => void {
  const holder = globalThis as WatchHolder;
  if (holder.__lokerPlcClientWatch) return holder.__lokerPlcClientWatch;
  const mailer = getMailer();
  if (!mailer) {
    console.info("[loker] PLC client email off (SMTP_HOST unset)");
    return () => {};
  }
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void dbReady()
      .then((db) =>
        checkPlcClients(db, mailer, new Date(), getEnv().PUBLIC_BASE_URL),
      )
      .catch((error: unknown) =>
        console.error("[loker] PLC client watch failed:", error),
      )
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  timer.unref();
  const stop = () => {
    clearInterval(timer);
    delete holder.__lokerPlcClientWatch;
  };
  holder.__lokerPlcClientWatch = stop;
  console.info("[loker] PLC client email on");
  return stop;
}
