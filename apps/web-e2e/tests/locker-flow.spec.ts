import { expect, test } from "@playwright/test";
import {
  register,
  scanAtStation,
  seedUser,
  statusOf,
  uniqueEmail,
} from "../support/helpers";

/** LK + 10 characters without the look-alikes 0/O and 1/I. */
const BARCODE = /^LK[A-HJ-NP-Z2-9]{10}$/;

test("guests are sent to the login page", async ({ page }) => {
  await page.goto("/app/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp%2Fdashboard/);
});

test("a new user stores and retrieves with the barcode from the status page", async ({
  page,
}) => {
  const email = uniqueEmail("loker");
  await register(page, {
    name: "Pengguna Loker",
    email,
    password: "rahasia-123",
  });

  // Registering lands on the status page with the user's barcode.
  await expect(
    page.getByRole("heading", { name: "Status", level: 1 }),
  ).toBeVisible();
  const barcode = (await page.getByText(BARCODE).first().textContent())?.trim();
  expect(barcode).toMatch(BARCODE);
  expect(barcode).toBe(statusOf(email).barcode);
  await expect(page.getByText("Kamu belum menyimpan barang.")).toBeVisible();

  // Simpan: a free locker is assigned and its unlock queued.
  const stored = scanAtStation(barcode!, "store");
  expect(stored.action).toBe("assign");
  expect(statusOf(email).assignment).toEqual({
    lockerLabel: stored.lockerLabel,
    phase: "depositing",
  });

  // The simulator opens the door and closes it again: the items are stored.
  await expect
    .poll(() => statusOf(email).assignment?.phase, { timeout: 15_000 })
    .toBe("stored");
  await expect(
    page.getByText(
      `Barangmu tersimpan di ${stored.lockerLabel}. Scan lagi untuk mengambil.`,
    ),
  ).toBeVisible();

  // Ambil: the same locker opens again for retrieving.
  const retrieved = scanAtStation(barcode!, "retrieve");
  expect(retrieved).toMatchObject({
    action: "retrieve",
    lockerId: stored.lockerId,
  });

  // The door closes again: the locker is released.
  await expect
    .poll(() => statusOf(email).assignment, { timeout: 15_000 })
    .toBeNull();
  await expect(page.getByText("Kamu belum menyimpan barang.")).toBeVisible();
});

test("a retrieve scan without stored items is refused", async () => {
  // Seeded, not registered: sign-up is rate limited per IP.
  const { email } = await seedUser("Kosong", "rahasia-123");
  const { barcode } = statusOf(email);
  expect(() => scanAtStation(barcode, "retrieve")).toThrow(
    "Kamu belum menyimpan barang. Pilih Simpan.",
  );
  expect(statusOf(email).assignment).toBeNull();
});
