import { listAdminEmails, type Database } from "@loker/core";
import { plcOfflineEmail, plcOnlineEmail, type Mailer } from "@loker/mailer";
import { describeError, type Logger } from "./logger.js";

/** A blip shorter than this (PLC reboot, loose cable) sends nothing. */
export const DEFAULT_ALERT_AFTER_MS = 60_000;

export type PlcAlerterOptions = {
  readonly db: Database;
  readonly mailer: Mailer;
  readonly now: () => Date;
  readonly log: Logger;
  readonly endpoint: string;
  readonly afterMs?: number;
};

export type PlcAlerter = {
  /** Called every tick with the current link state and the last error. */
  observe(online: boolean, reason: string | null): Promise<void>;
};

/**
 * Emails every admin once when the PLC has been offline for afterMs, and
 * once more when it comes back. Mail failures are logged, never thrown: an
 * SMTP outage must not stop the gateway loop.
 */
export function createPlcAlerter(options: PlcAlerterOptions): PlcAlerter {
  const { db, mailer, now, log, endpoint } = options;
  const afterMs = options.afterMs ?? DEFAULT_ALERT_AFTER_MS;
  let offlineSince: Date | null = null;
  let alerted = false;

  const send = async (subject: string, text: string): Promise<void> => {
    const to = listAdminEmails(db);
    if (to.length === 0) return;
    try {
      await mailer.send({ to, subject, text });
      log.info("alert email sent", { subject, recipients: to.length });
    } catch (error) {
      log.error("alert email failed", { subject, error: describeError(error) });
    }
  };

  return {
    async observe(online, reason) {
      if (online) {
        const since = offlineSince;
        offlineSince = null;
        if (!alerted || !since) return;
        alerted = false;
        const email = plcOnlineEmail({
          downForMs: now().getTime() - since.getTime(),
          endpoint,
        });
        await send(email.subject, email.text);
        return;
      }
      offlineSince ??= now();
      if (alerted || now().getTime() - offlineSince.getTime() < afterMs) return;
      alerted = true;
      const email = plcOfflineEmail({
        since: offlineSince,
        reason: reason ?? "tidak diketahui",
        endpoint,
      });
      await send(email.subject, email.text);
    },
  };
}
