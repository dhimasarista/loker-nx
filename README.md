# loker-nx

Sistem loker berbasis PLC dan web. Pengguna mendaftar dan membuka loker lewat web di HP, PLC menggerakkan solenoid, dan satu monitor di lokasi menampilkan status seluruh loker. Satu PC menjalankan semuanya dan tetap berfungsi tanpa internet.

Status: Fase 0 sampai 9 selesai di level software, berjalan penuh di atas simulator. Yang masih menunggu pelanggan: peta register PLC final dan uji di meja dengan PLC asli (lihat pertanyaan di dokumen desain).

| Bagian                                                            | Isi                                                                                                                                  |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/web`                                                        | Next.js, satu proses: `/login` (masuk dan daftar), `/app/dashboard` (pengguna dan admin), `/scan`, API, SSE, dan PLC runtime         |
| `apps/kiosk`                                                      | Flutter Windows: papan loker layar penuh dan QR dinamis                                                                              |
| `packages/plc-runtime`                                            | PLC runtime di dalam proses web: perintah ke PLC lewat Modbus TCP/RTU, server Modbus TCP, atau simulator, status pintu, backup malam |
| `packages/core`                                                   | Skema SQLite (`node:sqlite`) dan seluruh logika domain                                                                               |
| `packages/contracts`, `packages/drivers`, `packages/signed-token` | Skema zod, driver PLC, token HMAC                                                                                                    |

## Menjalankan

Butuh Node.js 22.16+ (disarankan 24 LTS), pnpm 12, dan Flutter (untuk kiosk).

```bash
pnpm install
pnpm demo           # satu proses: web dev + PLC simulator, http://localhost:3000, admin admin@loker.local / admin12345
pnpm dev            # web dev server (paket workspace dibangun dulu), DRIVER dari apps/web/.env
pnpm nx run kiosk:run -- --dart-define=KIOSK_TOKEN=dev-only-kiosk-token-not-for-production-01
pnpm check          # nx run-many -t typecheck lint build
pnpm test           # nx run-many -t test (coverage minimal 80%)
pnpm e2e            # Playwright: build web, jalankan alur kritis di Chromium
pnpm format:check
```

Alur demo: buka kiosk, pindai QR dari HP (atau buka URL QR di browser), login, Pakai loker, Buka. Simulator membuka pintu dan menutupnya lagi setelah 5 detik.

- Kontrak runtime: [docs/superpowers/specs/2026-12-05-runtime-contract.md](docs/superpowers/specs/2026-12-05-runtime-contract.md)
- Operasional dan deployment: [docs/operasional.md](docs/operasional.md), skrip di `deploy/windows`
- Desain: [docs/superpowers/specs/2026-11-23-loker-nx-design.md](docs/superpowers/specs/2026-11-23-loker-nx-design.md)
- Rencana: [docs/superpowers/plans/2026-11-23-loker-nx-plan.md](docs/superpowers/plans/2026-11-23-loker-nx-plan.md)
