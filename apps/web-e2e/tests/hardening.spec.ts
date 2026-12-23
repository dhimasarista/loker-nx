import { openDatabase } from "@loker/core";
import { expect, test } from "@playwright/test";
import { DB_PATH } from "../support/env";
import { login } from "../support/helpers";

test.describe("behind no proxy", () => {
  test.use({ extraHTTPHeaders: { "x-forwarded-for": "6.6.6.6" } });

  test("rate limits key on the socket address, not X-Forwarded-For", async ({
    page,
  }) => {
    await login(page, "nobody@e2e.local", "salah-12345");
    await expect(page.getByText("NIM/email atau password salah")).toBeVisible();
    const db = openDatabase(DB_PATH);
    try {
      const keys = (
        db.prepare("SELECT key FROM rate_limits").all() as { key: string }[]
      ).map((row) => row.key);
      expect(keys.some((key) => key.includes("6.6.6.6"))).toBe(false);
      expect(keys).toContain("login-ip:127.0.0.1");
    } finally {
      db.close();
    }
  });
});

test("responses carry the security headers", async ({ request }) => {
  const response = await request.get("/login");
  const headers = response.headers();
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["content-security-policy"]).toContain(
    "frame-ancestors 'none'",
  );
  expect(headers["x-powered-by"]).toBeUndefined();
});
