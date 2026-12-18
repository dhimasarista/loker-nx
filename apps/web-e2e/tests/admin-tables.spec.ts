import { expect, test, type Page } from "@playwright/test";
import { loginAsAdmin, seedUser } from "../support/helpers";

const MAX_ROWS_PER_PAGE = 50;

/** Header row plus data rows. */
const rows = (page: Page) => page.getByRole("row");

test.beforeAll(async () => {
  // More than one page at the default size of 10.
  for (let i = 0; i < 12; i++) await seedUser(`Tabel${i}`, "rahasia-12345");
});

test.beforeEach(async ({ page }) => {
  await loginAsAdmin(page);
  await page.goto("/app/admin?tab=users");
});

test("users are paged, never more than the cap, and the state stays in the URL", async ({
  page,
}) => {
  await expect(page.getByText(/^Halaman 1 dari [2-9]\d*$/)).toBeVisible();
  expect(await rows(page).count()).toBeLessThanOrEqual(11);
  await expect(page.getByText(/^\d+ data$/)).toBeVisible();

  await page.getByRole("button", { name: "Berikutnya" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByText(/^Halaman 2 dari/)).toBeVisible();

  await page.reload();
  await expect(page.getByText(/^Halaman 2 dari/)).toBeVisible();

  await page.getByLabel("Baris per halaman").click();
  await page.getByRole("option", { name: "50" }).click();
  await expect(page).toHaveURL(/size=50/);
  await expect(page).not.toHaveURL(/page=/);
  expect(await rows(page).count()).toBeLessThanOrEqual(MAX_ROWS_PER_PAGE + 1);
});

test("a size above the cap in the URL is clamped by the server", async ({
  page,
}) => {
  await page.goto("/app/admin?tab=users&size=100000");
  expect(await rows(page).count()).toBeLessThanOrEqual(MAX_ROWS_PER_PAGE + 1);
  await page.goto("/app/admin?tab=audit&size=100000");
  expect(await rows(page).count()).toBeLessThanOrEqual(MAX_ROWS_PER_PAGE + 1);
});

test("search narrows the table without reloading the page", async ({
  page,
}) => {
  await page.evaluate("window.marker = 1");
  const search = page.getByRole("searchbox", { name: "Cari pengguna" });

  await search.fill("tabel3");
  await expect(page).toHaveURL(/q=tabel3/);
  await expect(page.getByRole("row").nth(1)).toContainText("tabel3");

  await search.fill("zzz-tidak-ada");
  await expect(
    page.getByText('Tidak ada hasil untuk "zzz-tidak-ada".'),
  ).toBeVisible();
  await page.getByRole("button", { name: "Hapus pencarian" }).first().click();
  await expect(page).not.toHaveURL(/q=/);
  await expect(page.getByText(/^Halaman 1 dari/)).toBeVisible();

  const marker = await page.evaluate("window.marker");
  expect(marker).toBe(1);
});

test("the audit log is searchable and capped", async ({ page }) => {
  await page.getByRole("tab", { name: "Audit" }).click();
  await expect(page).toHaveURL(/tab=audit/);
  await expect(page.getByText(/^Halaman 1 dari/)).toBeVisible();
  expect(await rows(page).count()).toBeLessThanOrEqual(11);

  await page
    .getByRole("searchbox", { name: "Cari catatan audit" })
    .fill("zzz-tidak-ada");
  await expect(
    page.getByText('Tidak ada hasil untuk "zzz-tidak-ada".'),
  ).toBeVisible();
});
