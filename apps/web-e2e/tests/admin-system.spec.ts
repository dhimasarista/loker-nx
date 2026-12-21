import { expect, test } from "@playwright/test";
import { login, loginAsAdmin, logout, seedUser } from "../support/helpers";

test.beforeEach(async ({ page }) => {
  await loginAsAdmin(page);
  await page.getByRole("link", { name: "Sistem" }).click();
  await expect(page).toHaveURL(/\/app\/system/);
});

test("shows the PLC link and the simulator connection", async ({ page }) => {
  await expect(page.getByText("PLC: online")).toBeVisible();
  await expect(page.getByText(/^Gateway/)).toHaveCount(0);
  // The driver row; the same words also sit in the mode dropdown.
  await expect(
    page.locator("dd", { hasText: "Simulator (no PLC)" }),
  ).toBeVisible();
});

test("an open request for a slot opens its door, seen on its door bit", async ({
  page,
}) => {
  await page.getByLabel("Slot", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Request open", exact: true }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("locker A02");
  await confirm.getByRole("button", { name: "Send request" }).click();
  await expect(
    page.getByText("Permintaan buka slot 1 dikirim ke simulator."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Read once" }).click();
  const slot1 = page.getByRole("listitem").filter({ hasText: /^1\s*ON/ });
  await expect(slot1).toContainText("A02");
});

test("six lockers: the add form is replaced by the cap", async ({ page }) => {
  await expect(page.getByText("Maksimal 6 loker")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Add", exact: true }),
  ).toHaveCount(0);
});

test("admin keeps a locker on its slot and cannot take another's", async ({
  page,
}) => {
  const row = page.getByRole("row").filter({ hasText: "A06" });
  await expect(row).toContainText("LOKER-06");
  await expect(row.getByRole("cell").nth(1)).toHaveText("5");
  await row.getByRole("button", { name: "Change slot" }).click();
  const dialog = page.getByRole("dialog");
  // All six slots are taken: another locker's slot is refused.
  await dialog.getByLabel("Slot").fill("0");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByText("Slot PLC sudah dipakai A01")).toBeVisible();

  await dialog.getByLabel("Slot").fill("5");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(row.getByRole("cell").nth(1)).toHaveText("5");
});

test("admin dashboard is the monitor, Kelola holds the tables", async ({
  page,
}) => {
  await page.goto("/app/dashboard");
  await expect(
    page.getByRole("heading", { name: "Status loker", level: 1 }),
  ).toBeVisible();
  // The PLC link state lives on the Sistem page only, never on the monitor.
  await expect(page.getByRole("region", { name: "Sistem" })).toHaveCount(0);
  await expect(page.getByRole("main").getByText(/PLC/i)).toHaveCount(0);
  // The wall shows no holder identity. The header names the signed-in admin,
  // so only the monitor itself is checked.
  await expect(page.getByRole("main").getByText(/@e2e\.local/)).toHaveCount(0);

  await page.getByRole("button", { name: "Layar penuh" }).click();
  await expect(page).toHaveURL(/\/app\/dashboard\?wall=1/);
  await expect(page.getByRole("link", { name: "Kelola" })).toHaveCount(0);
  await page.getByRole("button", { name: "Tutup mode dinding" }).click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);

  await page.getByRole("link", { name: "Kelola" }).click();
  await expect(page).toHaveURL(/\/app\/admin/);
  for (const tab of ["Loker", "Pengguna", "Audit"]) {
    await expect(page.getByRole("tab", { name: tab })).toBeVisible();
  }
  await expect(
    page.getByRole("columnheader", { name: /tahap/i }).first(),
  ).toBeVisible();
});

test("a regular user neither sees nor opens the Sistem page", async ({
  page,
}) => {
  await logout(page);
  const user = await seedUser("Biasa", "rahasia-123");
  await login(page, user.email, user.password);
  await expect(page).toHaveURL(/\/app\/dashboard/);
  await expect(page.getByRole("link", { name: "Sistem" })).toHaveCount(0);
  await page.goto("/app/system");
  await expect(page).toHaveURL(/\/app\/dashboard/);
  await expect(page.getByRole("link", { name: "Kelola" })).toHaveCount(0);
  await page.goto("/app/admin");
  await expect(page).toHaveURL(/\/app\/dashboard/);
  const response = await page.request.post("/api/system/io", {
    headers: { origin: page.url().replace(/\/app.*$/, "") },
    data: { kind: "write_coil", address: 0 },
  });
  expect(response.status()).toBe(403);
});
