import {
  listDueReminders,
  markReminded,
  type Database,
  type DueReminder,
} from "@loker/core";
import { rentalEndingEmail, type Mailer } from "@loker/mailer";
import { dbReady } from "./db";
import { getEnv } from "./env";
import { getMailer } from "./mail";

export const REMINDER_INTERVAL_MS = 60_000;

export type ReminderResult = { readonly sent: number; readonly failed: number };

async function sendReminder(
  db: Database,
  mailer: Mailer,
  due: DueReminder,
  now: Date,
  baseUrl: string | undefined,
): Promise<boolean> {
  const content = rentalEndingEmail({
    name: due.name,
    lockerLabel: due.lockerLabel,
    endsAt: new Date(due.endsAt),
    url: baseUrl ? `${baseUrl.replace(/\/+$/, "")}/app/dashboard` : undefined,
  });
  try {
    await mailer.send({ to: [due.email], ...content });
  } catch (error) {
    // Left unmarked: the next tick retries, one minute later.
    console.error(`[mail] reminder for ${due.lockerLabel} failed:`, error);
    return false;
  }
  markReminded(db, due.assignmentId, now);
  return true;
}

/**
 * One pass: one email per assignment ending within 24 hours, marked only
 * after a successful send so a SMTP outage delays the email instead of
 * losing it.
 */
export async function checkReminders(
  db: Database,
  mailer: Mailer,
  now: Date,
  baseUrl?: string,
): Promise<ReminderResult> {
  let sent = 0;
  let failed = 0;
  for (const due of listDueReminders(db, now)) {
    if (await sendReminder(db, mailer, due, now, baseUrl)) sent += 1;
    else failed += 1;
  }
  return { sent, failed };
}

type WatchHolder = { __lokerReminderWatch?: () => void };

/**
 * Started once per server process from instrumentation.ts. Does nothing
 * when mail is off. Returns a stop function (tests, hot reload).
 */
export function startReminderWatch(
  intervalMs: number = REMINDER_INTERVAL_MS,
): () => void {
  const holder = globalThis as WatchHolder;
  if (holder.__lokerReminderWatch) return holder.__lokerReminderWatch;
  const mailer = getMailer();
  if (!mailer) {
    console.info("[loker] expiry reminder email off (SMTP_HOST unset)");
    return () => {};
  }
  const baseUrl = getEnv().PUBLIC_BASE_URL;
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void dbReady()
      .then((db) => checkReminders(db, mailer, new Date(), baseUrl))
      .catch((error: unknown) =>
        console.error("[loker] reminder watch failed:", error),
      )
      .finally(() => {
        running = false;
      });
  }, intervalMs);
  timer.unref();
  const stop = () => {
    clearInterval(timer);
    delete holder.__lokerReminderWatch;
  };
  holder.__lokerReminderWatch = stop;
  console.info("[loker] expiry reminder email on");
  return stop;
}
