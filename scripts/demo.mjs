// Demo without hardware: web (dev) + gateway on the simulator, sharing
// data/loker.db. Demo admin and dev secrets apply only when unset.
import { spawn, spawnSync } from "node:child_process";
import process from "node:process";
import { seedDemo } from "./demo-seed.mjs";

const env = {
  ...process.env,
  ADMIN_EMAIL: process.env.ADMIN_EMAIL ?? "admin@loker.local",
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD ?? "admin12345",
  ADMIN_NAME: process.env.ADMIN_NAME ?? "Admin Demo",
  DRIVER: process.env.DRIVER ?? "simulated",
  WIFI_NAME: process.env.WIFI_NAME ?? "LOKER-DEMO",
};

console.log(
  `Demo: http://localhost:3000  admin ${env.ADMIN_EMAIL} / ${env.ADMIN_PASSWORD}`,
);

// The seed imports @loker/core from its build output.
spawnSync("pnpm", ["nx", "run", "@loker/core:build"], {
  stdio: "inherit",
  env,
  shell: process.platform === "win32",
});
try {
  const demo = await seedDemo();
  if (demo.seeded) {
    console.log(
      `Demo: ${demo.users} pengguna demo (demo1..demo8@loker.local) dan ${demo.rentals} penyewaan ditambahkan.`,
    );
  }
} catch (error) {
  console.error(`Demo: data demo tidak ditambahkan: ${error.message}`);
}

const child = spawn(
  "pnpm",
  [
    "nx",
    "run-many",
    "-t",
    "dev",
    "-p",
    "@loker/web",
    "@loker/gateway",
    "--parallel=2",
  ],
  { stdio: "inherit", env, shell: process.platform === "win32" },
);
child.on("exit", (code) => process.exit(code ?? 0));
