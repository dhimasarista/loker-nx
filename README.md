# loker-nx

Sistem loker berbasis PLC dan web. Pengguna mendaftar dan membuka loker lewat web di HP, PLC menggerakkan solenoid, dan satu monitor di lokasi menampilkan status seluruh loker. Satu PC menjalankan semuanya dan tetap berfungsi tanpa internet.

Status: Fase 1 selesai. `packages/contracts` (skema zod) dan `packages/drivers` (`LockerDriver`, `SimulatedDriver`, kerangka `ModbusDriver`) sudah ada dengan tes. Login, registrasi, dan dashboard di `apps/web` masih UI saja.

## Menjalankan

Butuh Node.js 20.9+ dan pnpm 12.

```bash
pnpm install
pnpm dev            # apps/web di http://localhost:3000
pnpm check          # nx run-many -t typecheck lint build
pnpm test           # nx run-many -t test (coverage minimal 80%)
pnpm format:check
```

- Desain: [docs/superpowers/specs/2026-11-23-loker-nx-design.md](docs/superpowers/specs/2026-11-23-loker-nx-design.md)
- Rencana: [docs/superpowers/plans/2026-11-23-loker-nx-plan.md](docs/superpowers/plans/2026-11-23-loker-nx-plan.md)

Monorepo Nx: `apps/web` (Next.js), `apps/gateway` (Modbus), `apps/board` (.NET Avalonia), `packages/contracts`, `packages/drivers`.
