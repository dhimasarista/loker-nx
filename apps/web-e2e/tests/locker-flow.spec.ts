import { expect, test } from "@playwright/test";
import { register, uniqueEmail } from "../support/helpers";

test("guests are sent to the login page", async ({ page }) => {
  await page.goto("/app/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fdashboard/);
});

test("user books a locker, opens and releases it", async ({ page }) => {
  await register(page, {
    name: "Pengguna Loker",
    email: uniqueEmail("loker"),
    password: "rahasia-123",
  });

  const firstLocker = page.getByRole("listitem").filter({ hasText: "Loker" });
  const label = (await firstLocker.first().locator("p").first().textContent())!;
  await firstLocker.first().getByRole("button", { name: "Pakai" }).click();

  // The page title reads "Loker kamu"; the card is the one to act on.
  const card = page.locator("[data-slot='card']").filter({
    hasText: "Sedang kamu pakai",
  });
  await expect(card).toContainText(label);

  // No presence check is on by default, so Buka works straight away.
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
