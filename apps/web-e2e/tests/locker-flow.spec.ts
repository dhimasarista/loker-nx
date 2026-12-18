import { expect, test } from "@playwright/test";
import { register, scanKioskQr, uniqueEmail } from "../support/helpers";

test("guests are sent to the login page", async ({ page }) => {
  await page.goto("/app/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fdashboard/);
});

test("user books a locker, scans the kiosk QR, opens and releases it", async ({
  page,
  request,
}) => {
  await register(page, {
    name: "Pengguna Loker",
    email: uniqueEmail("loker"),
    password: "rahasia-123",
  });

  await expect(page.getByText("Pindai QR di layar kiosk")).toBeVisible();
  const firstLocker = page.getByRole("listitem").filter({ hasText: "Loker" });
  const label = (await firstLocker.first().locator("p").first().textContent())!;
  await firstLocker.first().getByRole("button", { name: "Pakai" }).click();

  // The page title reads "Loker kamu"; the card is the one to act on.
  const card = page.locator("[data-slot='card']").filter({
    hasText: "Sedang kamu pakai",
  });
  await expect(card).toContainText(label);

  // Without the kiosk scan the door must stay shut.
  await card.getByRole("button", { name: "Buka" }).click();
  await expect(page.getByText("Pindai QR di kiosk dulu")).toBeVisible();

  await scanKioskQr(page, request);
  await expect(page.getByText(/terverifikasi di lokasi/)).toBeVisible();

  await card.getByRole("button", { name: "Buka" }).click();
  await expect(page.getByText("Pintu terbuka.")).toBeVisible();
  await expect(card).toContainText("Terbuka");
  // The simulator closes the door again after 1.5 s; SSE refreshes the card.
  await expect(card).toContainText("Tertutup");

  await card.getByRole("button", { name: "Lepas" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Lepas loker" })
    .click();
  await expect(page.getByText("Loker tersedia")).toBeVisible();
});
