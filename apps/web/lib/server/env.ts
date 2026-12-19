import { loadPlcConfig, type PlcConfig } from "@loker/plc-runtime/config";
import { MIN_SECRET_LENGTH } from "@loker/signed-token";
import { z } from "zod";

/**
 * Development-only fallbacks so `pnpm dev` works without a .env file.
 * Never used when NODE_ENV is "production".
 */
export const DEV_PRESENCE_SECRET =
  "dev-only-presence-secret-not-for-production";

/** The site has 6 lockers: A01..A06 on coils and door inputs 0..5. */
const DEFAULT_SEED_LOCKERS = 6;

/**
 * Values copied from .env.example or the dev fallbacks pass the length
 * check, yet are public. In production they would give anyone the admin
 * account or forged presence cookies.
 */
const PLACEHOLDER = /replace|change[-_ ]?me|example|placeholder|dev-only/i;
const PRODUCTION_SECRETS = ["PRESENCE_SECRET", "ADMIN_PASSWORD"] as const;

export function placeholderSecrets(env: Readonly<Record<string, unknown>>) {
  return PRODUCTION_SECRETS.filter((name) => {
    const value = env[name];
    return typeof value === "string" && PLACEHOLDER.test(value);
  });
}

const optionalText = z
  .string()
  .trim()
  .transform((v) => (v.length === 0 ? undefined : v))
  .optional();

const envSchema = z.object({
  LOKER_DB_PATH: optionalText,
  PRESENCE_SECRET: z
    .string()
    .min(
      MIN_SECRET_LENGTH,
      `PRESENCE_SECRET minimal ${MIN_SECRET_LENGTH} karakter`,
    ),
  PUBLIC_BASE_URL: optionalText.pipe(z.url().optional()),
  ADMIN_EMAIL: optionalText,
  ADMIN_PASSWORD: optionalText,
  ADMIN_NAME: optionalText,
  SEED_LOCKERS: z.coerce
    .number()
    .int()
    .min(0)
    .max(500)
    .default(DEFAULT_SEED_LOCKERS),
});

export type WebEnv = z.infer<typeof envSchema>;

type RawEnv = Readonly<Record<string, string | undefined>>;

function withDevDefaults(raw: RawEnv): RawEnv {
  if (raw.NODE_ENV === "production") return raw;
  return {
    ...raw,
    PRESENCE_SECRET: raw.PRESENCE_SECRET || DEV_PRESENCE_SECRET,
  };
}

function blankToUndefined(raw: RawEnv): RawEnv {
  return Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k, v === "" ? undefined : v]),
  );
}

/**
 * Parsed on every call (cheap) so nothing is read at build time and tests can
 * change process.env freely. Throws with every problem listed.
 */
export function getEnv(raw: RawEnv = process.env): WebEnv {
  const parsed = envSchema.safeParse(withDevDefaults(blankToUndefined(raw)));
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${String(i.path[0] ?? "env")}: ${i.message}`)
      .join("; ");
    throw new Error(`Konfigurasi environment tidak valid: ${issues}`);
  }
  if (raw.NODE_ENV === "production") {
    const bad = placeholderSecrets(parsed.data);
    if (bad.length > 0) {
      throw new Error(
        `Konfigurasi environment tidak valid: ${bad.join(", ")} masih berisi contoh, ganti dengan nilai acak`,
      );
    }
  }
  return parsed.data;
}

/** Cookies are marked Secure only when phones reach the site over https. */
export function isSecureDeployment(env: WebEnv = getEnv()): boolean {
  return env.PUBLIC_BASE_URL?.startsWith("https://") ?? false;
}

/**
 * The PLC part of the environment (DRIVER, POLL_MS, MODBUS_*,
 * MODBUS_SERVER_*, SIM_AUTO_CLOSE_MS, BACKUP_*, ALERT_AFTER_MS). Relative
 * paths resolve against the web's working directory, like LOKER_DB_PATH.
 * Throws a ConfigError listing every problem.
 */
export function getPlcConfig(
  raw: RawEnv = process.env,
  cwd: string = process.cwd(),
): PlcConfig {
  return loadPlcConfig(raw, cwd);
}
