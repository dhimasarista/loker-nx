import path from "node:path";
import { fileURLToPath } from "node:url";

/** One place for every value the servers and the tests must agree on. */
const here = path.dirname(fileURLToPath(import.meta.url));

export const E2E_ROOT = path.resolve(here, "..");
export const TMP_DIR = path.join(E2E_ROOT, ".tmp");
export const MAIL_DIR = path.join(TMP_DIR, "mail");
export const DB_PATH = path.join(TMP_DIR, "loker.db");
export const WEB_DIR = path.resolve(E2E_ROOT, "../web");

export const PORT = 3100;
export const SMTP_PORT = 2526;
export const BASE_URL = `http://127.0.0.1:${PORT}`;

/** Name of the session cookie, as set by apps/web/lib/server/session.ts. */
export const SESSION_COOKIE = "loker_session";

export const KIOSK_TOKEN = "e2e-kiosk-token-0123456789abcdefghijkl";
export const ADMIN = {
  email: "admin@e2e.local",
  password: "admin-e2e-123",
  name: "Admin E2E",
} as const;

/** Environment of the web server, PLC runtime settings included. */
export const SERVER_ENV: Record<string, string> = {
  LOKER_DB_PATH: DB_PATH,
  QR_SECRET: "e2e-qr-secret-0123456789abcdefghijklmnop",
  KIOSK_TOKEN,
  PUBLIC_BASE_URL: BASE_URL,
  WIFI_NAME: "LOKER-E2E",
  ADMIN_EMAIL: ADMIN.email,
  ADMIN_PASSWORD: ADMIN.password,
  ADMIN_NAME: ADMIN.name,
  SEED_LOCKERS: "6",
  SMTP_HOST: "127.0.0.1",
  SMTP_PORT: String(SMTP_PORT),
  MAIL_FROM: "Loker E2E <loker@e2e.local>",
  // Long enough that no alert fires during a run.
  ALERT_AFTER_MS: "3600000",
  DRIVER: "simulated",
  POLL_MS: "100",
  SIM_AUTO_CLOSE_MS: "1500",
  BACKUP_DIR: path.join(TMP_DIR, "backups"),
};
