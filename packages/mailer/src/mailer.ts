import nodemailer from "nodemailer";
import type { MailConfig } from "./config.js";

/** Give up on an unreachable server quickly; callers never wait for mail. */
const CONNECT_TIMEOUT_MS = 10_000;

export type MailMessage = {
  readonly to: string | readonly string[];
  readonly subject: string;
  readonly text: string;
};

/** The slice of a nodemailer transport the mailer needs; tests pass a fake. */
export interface MailTransport {
  sendMail(message: {
    from: string;
    to: string;
    subject: string;
    text: string;
  }): Promise<unknown>;
  close?(): void;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
  close(): void;
}

export function smtpTransport(config: MailConfig): MailTransport {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    ...(config.user && config.password
      ? { auth: { user: config.user, pass: config.password } }
      : {}),
    connectionTimeout: CONNECT_TIMEOUT_MS,
    greetingTimeout: CONNECT_TIMEOUT_MS,
    socketTimeout: CONNECT_TIMEOUT_MS,
  });
}

export function createMailer(
  config: MailConfig,
  transport: MailTransport = smtpTransport(config),
): Mailer {
  return {
    async send(message) {
      const to = typeof message.to === "string" ? [message.to] : message.to;
      if (to.length === 0) return;
      await transport.sendMail({
        from: config.from,
        to: to.join(", "),
        subject: message.subject,
        text: message.text,
      });
    },
    close() {
      transport.close?.();
    },
  };
}
