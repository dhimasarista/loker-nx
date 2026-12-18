import {
  clearAlertState,
  getGatewayStatus,
  listAdminEmails,
  listUnnotifiedPending,
  markAlerted,
  markDown,
  markPlcClientsNotified,
  type Database,
} from "@loker/core";
import {
  gatewayOfflineEmail,
  gatewayOnlineEmail,
  plcClientPendingEmail,
  type EmailContent,
  type Mailer,
} from "@loker/mailer";
import { dbReady } from "./db";
import { getEnv } from "./env";
import { getMailer } from "./mail";

export const GATEWAY_ALERT_KEY = "gateway";
export const WATCH_INTERVAL_MS = 10_000;

export type WatchResult = "ok" | "down" | "alerted" | "recovered";

async function notifyAdmins(
  db: Database,
  mailer: Mailer,
  content: EmailContent,
): Promise<void> {
  const to = listAdminEmails(db);
  if (to.length === 0) return;
  try {
    await mailer.send({ to, ...content });
  } catch (error) {
    console.error(`[mail] alert "${content.subject}" failed:`, error);
  }
}

/**
 * One check. The gateway is the one that would alert about the PLC, so the
 * gateway itself is watched from here, through its heartbeat in SQLite.
 * The outage start is its last heartbeat; the alert goes out once, marked
 * even when sending fails so a dead SMTP server does not mean a retry every
 * check. State lives in the database to survive web restarts.
 */
export async function checkGateway(
  db: Database,
  mailer: Mailer,
  now: Date,
  afterMs: number,
): Promise<WatchResult> {
  const status = getGatewayStatus(db, now);
  if (status.online) {
    const ended = clearAlertState(db, GATEWAY_ALERT_KEY);
    if (!ended?.alertedAt) return "ok";
    const downForMs = now.getTime() - Date.parse(ended.downSince);
    await notifyAdmins(db, mailer, gatewayOnlineEmail({ downForMs }));
    return "recovered";
  }
  const lastSeen = status.seenAt ? new Date(status.seenAt) : null;
  const state = markDown(db, GATEWAY_ALERT_KEY, lastSeen ?? now);
  if (state.alertedAt) return "down";
  if (now.getTime() - Date.parse(state.downSince) < afterMs) return "down";
  markAlerted(db, GATEWAY_ALERT_KEY, now);
  await notifyAdmins(db, mailer, gatewayOfflineEmail({ lastSeen }));
  return "alerted";
}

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
  const url = baseUrl ? `${baseUrl.replace(/\/+$/, "")}/app/system` : undefined;
  for (const client of pending) {
    await notifyAdmins(
      db,
      mailer,
      plcClientPendingEmail({
        ip: client.ip,
        unitId: client.unitId,
        ...(url ? { url } : {}),
      }),
    );
  }
  return pending.map((c) => c.ip);
}

type WatchHolder = { __lokerGatewayWatch?: () => void };

/**
 * Started once per server process from instrumentation.ts. Does nothing
 * when mail is off. Returns a stop function (tests, hot reload).
 */
export function startGatewayWatch(
  intervalMs: number = WATCH_INTERVAL_MS,
): () => void {
  const holder = globalThis as WatchHolder;
  if (holder.__lokerGatewayWatch) return holder.__lokerGatewayWatch;
  const mailer = getMailer();
  if (!mailer) {
    console.info("[loker] gateway alert email off (SMTP_HOST unset)");
    return () => {};
  }
  const afterMs = getEnv().ALERT_AFTER_MS;
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void dbReady()
      .then(async (db) => {
        await checkGateway(db, mailer, new Date(), afterMs);
        await checkPlcClients(db, mailer, new Date(), getEnv().PUBLIC_BASE_URL);
      })
      .catch((error: unknown) =>
        console.error("[loker] gateway watch failed:", error),
      )
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  timer.unref();
  const stop = () => {
    clearInterval(timer);
    delete holder.__lokerGatewayWatch;
  };
  holder.__lokerGatewayWatch = stop;
  console.info("[loker] gateway alert email on");
  return stop;
}
