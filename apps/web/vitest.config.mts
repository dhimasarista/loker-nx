import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  resolve: {
    alias: { "@": root },
  },
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
    exclude: ["node_modules/**", ".next/**"],
    env: {
      QR_SECRET: "test-qr-secret-0123456789abcdefghijklmnop",
      KIOSK_TOKEN: "test-kiosk-token-0123456789abcdefghijklmn",
      WIFI_NAME: "LOKER-TEST",
    },
    testTimeout: 20_000,
    coverage: {
      provider: "v8",
      include: ["lib/server/**/*.ts"],
      exclude: ["**/*.test.ts"],
      thresholds: { lines: 80, functions: 80, branches: 80, statements: 80 },
    },
  },
});
