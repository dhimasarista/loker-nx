import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createUser, hashPassword, openDatabase } from "@loker/core";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { ADMIN, DB_PATH, KIOSK_TOKEN, MAIL_DIR } from "./env";

let counter = 0;

/** A fresh email per test, so tests sharing the database never collide. */
export function uniqueEmail(prefix: string): string {
  counter++;
  return `${prefix}-${Date.now()}-${counter}@e2e.local`;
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
  await page.getByRole("tab", { name: "Daftar" }).click();
  const panel = page.getByRole("tabpanel", { name: "Daftar" });
  await panel.getByLabel("Nama").fill(user.name);
  await panel.getByLabel("Email").fill(user.email);
  await panel.getByLabel("Password").fill(user.password);
  await panel.getByRole("button", { name: "Daftar" }).click();
  await expect(page).toHaveURL(/\/app\/dashboard/);
}

export async function login(
  page: Page,
  email: string,
  password: string,
): Promise<void> {
  await page.goto("/login");
  const panel = page.getByRole("tabpanel", { name: "Masuk" });
  await panel.getByLabel("Email").fill(email);
  await panel.getByLabel("Password").fill(password);
  await panel.getByRole("button", { name: "Masuk" }).click();
}

export async function loginAsAdmin(page: Page): Promise<void> {
  await login(page, ADMIN.email, ADMIN.password);
  await expect(page).toHaveURL(/\/app\/dashboard/);
}

export async function logout(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Keluar" }).click();
  await expect(page).toHaveURL(/\/login/);
}

/**
 * What a phone does at the kiosk: fetch the current QR link with the kiosk
 * token, then open it, which sets the presence cookie.
 */
export async function scanKioskQr(
  page: Page,
  request: APIRequestContext,
): Promise<void> {
  const response = await request.get("/api/kiosk/qr", {
    headers: { authorization: `Bearer ${KIOSK_TOKEN}` },
  });
  expect(response.ok()).toBe(true);
  const { url } = (await response.json()) as { url: string };
  await page.goto(url);
  await expect(page).toHaveURL(/\/app\/dashboard/);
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
