export type MailConfig = {
  readonly host: string;
  readonly port: number;
  /** true = TLS from the first byte (port 465); false = plain, STARTTLS if offered. */
  readonly secure: boolean;
  readonly user: string | null;
  readonly password: string | null;
  readonly from: string;
};

export const DEFAULT_SMTP_PORT = 25;
export const DEFAULT_MAIL_FROM = "SIMAS LOKER <loker@localhost>";

export class MailConfigError extends Error {
  constructor(readonly issues: readonly string[]) {
    super(`invalid mail configuration:\n- ${issues.join("\n- ")}`);
    this.name = "MailConfigError";
  }
}

type Env = Readonly<Record<string, string | undefined>>;

function text(env: Env, name: string): string | null {
  const value = env[name]?.trim();
  return value ? value : null;
}

/**
 * Reads SMTP_* and MAIL_FROM. No SMTP_HOST means mail is off (null); every
 * caller must work without it. Collects all problems before throwing.
 */
export function readMailConfig(env: Env): MailConfig | null {
  const host = text(env, "SMTP_HOST");
  if (!host) return null;
  const issues: string[] = [];

  const portText = text(env, "SMTP_PORT");
  let port = DEFAULT_SMTP_PORT;
  if (portText !== null) {
    port = /^\d+$/.test(portText) ? Number(portText) : Number.NaN;
    if (!Number.isInteger(port) || port < 1 || port > 65_535) {
      issues.push(`SMTP_PORT must be 1 to 65535, got "${portText}"`);
    }
  }

  const secureText = text(env, "SMTP_SECURE")?.toLowerCase() ?? "false";
  if (secureText !== "true" && secureText !== "false") {
    issues.push(`SMTP_SECURE must be true or false, got "${secureText}"`);
  }

  const user = text(env, "SMTP_USER");
  const password = text(env, "SMTP_PASSWORD");
  if ((user === null) !== (password === null)) {
    issues.push("SMTP_USER and SMTP_PASSWORD must be set together");
  }

  if (issues.length > 0) throw new MailConfigError(issues);
  return {
    host,
    port,
    secure: secureText === "true",
    user,
    password,
    from: text(env, "MAIL_FROM") ?? DEFAULT_MAIL_FROM,
  };
}
