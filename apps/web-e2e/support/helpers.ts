import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  createSession,
  createUser,
  findUserByEmail,
  getUserStatus,
  hashPassword,
  openDatabase,
  scanBarcode,
  type ScanIntent,
  type ScanOutcome,
  type UserStatus,
} from "@loker/core";
import { expect, type Page } from "@playwright/test";
import { ADMIN, BASE_URL, DB_PATH, MAIL_DIR, SESSION_COOKIE } from "./env";

let counter = 0;

/** A fresh email per test, so tests sharing the database never collide. */
export function uniqueEmail(prefix: string): string {
  counter++;
  return `${prefix}-${Date.now()}-${counter}@e2e.local`;
}

/** A fresh NIM per test, 14 digits, so tests never collide on it. */
export function uniqueNim(): string {
  counter++;
  return `${String(Date.now()).slice(-10)}${String(counter).padStart(4, "0")}`;
}

/**
 * Creates a user straight in the e2e database. Sign-up through the UI is
 * rate limited per IP (5 an hour), and every test comes from 127.0.0.1, so
 * only the tests about sign-up itself go through the form.
 */
export async function seedUser(
  name: string,
  password: string,
): Promise<{ email: string; password: string }> {
  const email = uniqueEmail(name.toLowerCase());
  const db = openDatabase(DB_PATH);
  try {
    const created = createUser(
      db,
      { email, name, passwordHash: await hashPassword(password), role: "user" },
      new Date(),
    );
    if (!created.ok) throw new Error(created.message);
  } finally {
    db.close();
  }
  return { email, password };
}

export async function register(
  page: Page,
  user: { name: string; email: string; password: string },
): Promise<void> {
  await page.goto("/login");
  await page.getByRole("button", { name: "Daftar" }).click();
  const panel = page.locator("form");
  await panel.getByLabel("Nama").fill(user.name);
  await panel.getByRole("textbox", { name: "Email" }).fill(user.email);
  await panel.getByLabel("Password").fill(user.password);
  await panel.getByRole("button", { name: "Daftar" }).click();
  await expect(page).toHaveURL(/\/app\/dashboard/);
}

/** Sign-up with a NIM instead of an email, through the form. */
export async function registerWithNim(
  page: Page,
  user: { name: string; nim: string; password: string },
): Promise<void> {
  await page.goto("/login");
  await page.getByRole("button", { name: "Daftar" }).click();
  const panel = page.locator("form");
  await panel.locator("label", { hasText: "NIM" }).click();
  await panel.getByLabel("Nama").fill(user.name);
  await panel.getByRole("textbox", { name: "NIM" }).fill(user.nim);
  await panel.getByLabel("Password").fill(user.password);
  await panel.getByRole("button", { name: "Daftar" }).click();
  await expect(page).toHaveURL(/\/app\/dashboard/);
}

/** Signs in with a NIM or an email: the form has one field for both. */
export async function login(
  page: Page,
  identifier: string,
  password: string,
): Promise<void> {
  await page.goto("/login");
  const panel = page.locator("form");
  await panel.getByLabel("NIM atau email").fill(identifier);
  await panel.getByLabel("Password").fill(password);
  await panel.getByRole("button", { name: "Masuk" }).click();
}

/** The admin signs in through the form, as on the real login page. */
export async function loginAsAdminThroughForm(page: Page): Promise<void> {
  await login(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(/\/app\/dashboard/);
}

/**
 * Signs the admin in with a fresh session made straight in the e2e database.
 * Sign-in through the form is rate limited per email and IP (10 per 15
 * minutes), and the suite needs the admin more often than that, so only
 * loginAsAdminThroughForm uses the form. Each call is its own session, so a
 * test that logs out does not sign the next test out.
 */
export async function loginAsAdmin(page: Page): Promise<void> {
  const db = openDatabase(DB_PATH);
  let token: string;
  try {
    const admin = findUserByEmail(db, ADMIN.email);
    if (!admin) throw new Error("the e2e admin was not seeded");
    token = createSession(db, admin.id, new Date()).token;
  } finally {
    db.close();
  }
  await page.context().addCookies([
    {
      name: SESSION_COOKIE,
      value: token,
      url: BASE_URL,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  await page.goto("/app/dashboard");
  await expect(page).toHaveURL(/\/app\/dashboard/);
}

/**
 * One scan at the station, as the HMI page would send it, through core
 * scanBarcode on the e2e database. The PLC runtime inside the web process
 * then runs the unlock on the simulator, which closes the door again after
 * SIM_AUTO_CLOSE_MS, and that closing moves the phase on.
 */
export function scanAtStation(
  barcode: string,
  intent: ScanIntent,
  lockerId: string | null = null,
): ScanOutcome {
  const db = openDatabase(DB_PATH);
  try {
    const result = scanBarcode(db, barcode, intent, lockerId, new Date());
    if (!result.ok) throw new Error(`scan refused: ${result.message}`);
    return result.value;
  } finally {
    db.close();
  }
}

/** The user's barcode and locker, read from the e2e database. */
export function statusOf(email: string): UserStatus {
  const db = openDatabase(DB_PATH);
  try {
    const user = findUserByEmail(db, email);
    if (!user) throw new Error(`no user ${email}`);
    const status = getUserStatus(db, user.id);
    if (!status) throw new Error(`no status for ${email}`);
    return status;
  } finally {
    db.close();
  }
}

export async function logout(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(page).toHaveURL(/\/login/);
}

function decodeQuotedPrintable(text: string): string {
  return text
    .replace(/=\r?\n/g, "")
    .replace(/=([0-9A-F]{2})/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    );
}

/** Waits for the SMTP sink to receive a message for `to`; returns its body. */
export async function waitForEmail(to: string): Promise<string> {
  let found: string | null = null;
  await expect
    .poll(
      () => {
        for (const file of readdirSync(MAIL_DIR)) {
          const raw = readFileSync(path.join(MAIL_DIR, file), "utf8");
          if (new RegExp(`^To: .*${to}`, "mi").test(raw)) {
            found = decodeQuotedPrintable(raw);
            return true;
          }
        }
        return false;
      },
      { timeout: 15_000 },
    )
    .toBe(true);
  return found ?? "";
}
