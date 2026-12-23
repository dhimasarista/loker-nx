import { expect, test, type Page } from "@playwright/test";
import {
  login,
  loginAsAdmin,
  loginAsAdminThroughForm,
  logout,
  register,
  seedUser,
  uniqueEmail,
  waitForEmail,
} from "../support/helpers";

async function changePassword(page: Page, current: string, next: string) {
  await page.getByLabel("Password saat ini").fill(current);
  await page.getByLabel("Password baru", { exact: true }).fill(next);
  await page.getByLabel("Ulangi password baru").fill(next);
  await page.getByRole("button", { name: "Simpan password" }).click();
  await expect(page.getByText(/^Password diganti/)).toBeVisible();
}

/**
 * User management lives on Kelola (/app/admin) since the dashboard became the
 * monitor. The table is paged and the e2e database keeps growing, so the user
 * is found through the search box, never by scanning the first page.
 */
async function openUsersTab(page: Page, email: string) {
  await page.getByRole("link", { name: "Kelola" }).click();
  await expect(page).toHaveURL(/\/app\/admin/);
  await page.getByRole("tab", { name: "Pengguna" }).click();
  await page.getByRole("searchbox", { name: "Cari pengguna" }).fill(email);
  await expect(page).toHaveURL(/q=/);
  await expect(page.getByRole("row")).toHaveCount(2);
}

test("user changes their own password", async ({ page }) => {
  const email = uniqueEmail("ganti");
  await register(page, { name: "Ganti", email, password: "lama-12345" });
  await page.getByRole("link", { name: "Akun" }).click();
  await changePassword(page, "lama-12345", "baru-12345");
  await logout(page);

  await login(page, email, "lama-12345");
  await expect(page.getByText("NIM/email atau password salah")).toBeVisible();
  await login(page, email, "baru-12345");
  await expect(page).toHaveURL(/\/app\/dashboard/);
});

test("forgotten password is reset through the emailed link, once", async ({
  page,
}) => {
  const { email } = await seedUser("Lupa", "lama-12345");

  await page.goto("/login");
  await page.getByRole("link", { name: "Lupa password?" }).click();
  await expect(
    page.getByRole("heading", { name: "Lupa password" }),
  ).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: "Kirim tautan" }).click();
  await expect(
    page.getByText(/tautan atur ulang password sudah dikirim/),
  ).toBeVisible();

  const body = await waitForEmail(email);
  const link = /(http:\/\/\S+\/reset-password\?t=[\w%-]+)/.exec(body)?.[1];
  expect(link).toBeTruthy();

  await page.goto(link!);
  await page.getByLabel("Password baru").fill("dari-email-123");
  await page.getByLabel("Ulangi password").fill("dari-email-123");
  await page.getByRole("button", { name: "Simpan password" }).click();
  await expect(page.getByText("Password sudah diganti")).toBeVisible();

  await page.goto(link!);
  await expect(
    page.getByText("Tautan tidak berlaku atau sudah dipakai"),
  ).toBeVisible();

  await login(page, email, "dari-email-123");
  await expect(page).toHaveURL(/\/app\/dashboard/);
});

test("admin issues a temporary password that must be replaced", async ({
  page,
}) => {
  const { email } = await seedUser("Sementara", "lama-12345");

  await loginAsAdminThroughForm(page);
  await openUsersTab(page, email);
  const row = page.getByRole("row").filter({ hasText: email });
  await row.getByRole("button", { name: "Reset password" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Buat password sementara" }).click();
  const temp = (await dialog.locator("code").textContent())!.trim();
  expect(temp).toMatch(/^[A-Za-z2-9]{12}$/);
  await dialog.getByRole("button", { name: "Selesai" }).click();
  await expect(row).toContainText("Wajib ganti password");
  await logout(page);

  await login(page, email, temp);
  await expect(page).toHaveURL(/\/app\/account\?wajib=1/);
  await expect(page.getByText("Ganti password dulu")).toBeVisible();
  // Other pages stay closed until the password is replaced.
  await page.goto("/app/dashboard");
  await expect(page).toHaveURL(/\/app\/account\?wajib=1/);

  await changePassword(page, temp, "punyaku-12345");
  await page.goto("/app/dashboard");
  await expect(page).toHaveURL(/\/app\/dashboard/);
});

test("a disabled account cannot sign in until enabled again", async ({
  page,
}) => {
  const { email } = await seedUser("Nonaktif", "lama-12345");

  await loginAsAdmin(page);
  await openUsersTab(page, email);
  const row = page.getByRole("row").filter({ hasText: email });
  await row.getByRole("button", { name: "Nonaktifkan" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Nonaktifkan" })
    .click();
  await expect(row).toContainText("Nonaktif");
  await logout(page);

  await login(page, email, "lama-12345");
  await expect(
    page.getByText("Akun dinonaktifkan. Hubungi admin."),
  ).toBeVisible();

  await loginAsAdmin(page);
  await openUsersTab(page, email);
  await page
    .getByRole("row")
    .filter({ hasText: email })
    .getByRole("button", { name: "Aktifkan" })
    .click();
  await expect(page.getByRole("row").filter({ hasText: email })).toContainText(
    "Aktif",
  );
  await logout(page);

  await login(page, email, "lama-12345");
  await expect(page).toHaveURL(/\/app\/dashboard/);
});
