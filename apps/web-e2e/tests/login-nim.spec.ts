import { expect, test } from "@playwright/test";
import {
  login,
  loginAsAdmin,
  logout,
  registerWithNim,
  uniqueNim,
} from "../support/helpers";

test("an account made with a NIM signs in with that NIM, and the admin can reset it", async ({
  page,
}) => {
  const nim = uniqueNim();
  await registerWithNim(page, {
    name: "Mahasiswa",
    nim,
    password: "nim-12345678",
  });
  await expect(page.getByText(nim).first()).toBeVisible();
  await logout(page);

  await login(page, nim, "salah-12345");
  await expect(page.getByText("NIM/email atau password salah")).toBeVisible();
  await login(page, ` ${nim} `, "nim-12345678");
  await expect(page).toHaveURL(/\/app\/dashboard/);
  await logout(page);

  await loginAsAdmin(page);
  await page.getByRole("link", { name: "Kelola" }).click();
  await page.getByRole("tab", { name: "Pengguna" }).click();
  await page.getByRole("searchbox", { name: "Cari pengguna" }).fill(nim);
  const row = page.getByRole("row").filter({ hasText: nim });
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "Reset password" }).click();
  await expect(page.getByRole("dialog")).toContainText(nim);
});

test("the sign-up form offers Email and NIM and keeps errors readable", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByRole("button", { name: "Daftar" }).click();
  const panel = page.locator("form");
  const emailBox = panel.getByRole("textbox", { name: "Email" });
  const nimBox = panel.getByRole("textbox", { name: "NIM" });
  await expect(emailBox).toBeVisible();
  await panel.locator("label", { hasText: "NIM" }).click();
  await expect(nimBox).toBeVisible();
  await expect(emailBox).toHaveCount(0);

  await panel.getByLabel("Nama").fill("Salah");
  await nimBox.fill("12ab5");
  await panel.getByLabel("Password").fill("rahasia-123");
  await panel.getByRole("button", { name: "Daftar" }).click();
  const error = page.getByRole("alert").filter({ hasText: "NIM tidak valid" });
  await expect(error).toBeVisible();
  await expect(nimBox).toHaveAttribute("aria-invalid", "true");
});
