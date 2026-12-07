import { createMailer, readMailConfig, type Mailer } from "@loker/mailer";

let override: Mailer | null | undefined;
let cached: { readonly mailer: Mailer | null } | undefined;

/**
 * The SMTP mailer from SMTP_* in the environment, or null when mail is off
 * or misconfigured (logged once). Callers must work without it.
 */
export function getMailer(): Mailer | null {
  if (override !== undefined) return override;
  if (!cached) {
    try {
      const config = readMailConfig(process.env);
      cached = { mailer: config ? createMailer(config) : null };
    } catch (error) {
      console.error("[mail] disabled:", error);
      cached = { mailer: null };
    }
  }
  return cached.mailer;
}

/** Tests inject a fake (or null); undefined restores the real one. */
export function setMailer(mailer: Mailer | null | undefined): void {
  override = mailer;
  cached = undefined;
}
