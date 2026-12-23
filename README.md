# loker-nx

Sistem loker berbasis PLC dan web. Pengguna mendaftar di web dan mendapat barcode tetap. Di lokasi, layar HMI dengan scanner barcode USB dipakai untuk Simpan (pilih loker, scan, pintu terbuka, tutup pintu: tersimpan) dan Ambil (scan, pintu terbuka, tutup pintu: loker dilepas). Tidak ada batas waktu, maksimal 6 loker. PLC menggerakkan solenoid, dan satu monitor di lokasi menampilkan status seluruh loker. Satu PC menjalankan semuanya dan tetap berfungsi tanpa internet.

Status: Fase 0 sampai 9 selesai di level software, berjalan penuh di atas simulator. Yang masih menunggu pelanggan: peta register PLC final dan uji di meja dengan PLC asli (lihat bagian 13 dan 14 di [spesifikasi-s7-plc.md](docs/spesifikasi-s7-plc.md)).

| Bagian                                                      | Isi                                                                                                                                                 |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`                                                  | Next.js, satu proses: `/login` (masuk dan daftar), `/app/dashboard` (status dan barcode pengguna, monitor admin), `/hmi`, API, SSE, dan PLC runtime |
| `packages/plc-runtime`                                      | PLC runtime di dalam proses web: perintah ke PLC Siemens lewat S7 (PUT/GET, port 102) atau simulator, status pintu, backup malam                    |
| `packages/core`                                             | Skema SQLite (`node:sqlite`) dan seluruh logika domain                                                                                              |
| `packages/contracts`, `packages/drivers`, `packages/mailer` | Skema zod, driver PLC, email (lupa password, alert PLC)                                                                                             |

## Menjalankan

Butuh Node.js 22.16+ (disarankan 24 LTS) dan pnpm 12.

```bash
pnpm install
pnpm demo           # satu proses: web dev + PLC simulator, http://localhost:3000, admin admin@loker.local / admin12345
pnpm dev            # web dev server (paket workspace dibangun dulu), DRIVER dari apps/web/.env
pnpm check          # nx run-many -t typecheck lint build
pnpm test           # nx run-many -t test (coverage minimal 80%)
pnpm e2e            # Playwright: build web, jalankan alur kritis di Chromium
pnpm format:check
```

Alur demo: daftar di web dan buka halaman Status untuk melihat barcode, lalu Simpan dan Ambil lewat layar HMI ([docs/hmi.md](docs/hmi.md)). Simulator membuka pintu dan menutupnya lagi setelah 5 detik, dan penutupan itu memindahkan tahap (tersimpan, lalu dilepas). Pada database kosong, demo mengisi enam loker dan pengguna demo1 sampai demo8@loker.local.

- Arsitektur sistem (monorepo, runtime, realtime, data, deploy, keamanan): [docs/arsitektur.md](docs/arsitektur.md)
- Flowchart sistem (diagram alur dari gambaran besar sampai deploy): [docs/flowchart.md](docs/flowchart.md)
- Cara kerja sistem (komponen, alur, tahap penyimpanan, komunikasi PLC): [docs/cara-kerja.md](docs/cara-kerja.md)
- Kontrak runtime: [docs/runtime-contract.md](docs/runtime-contract.md)
- Operasional dan deployment: [docs/operasional.md](docs/operasional.md) (alur pemakaian, backup, skenario gagal), skrip di `deploy/windows`
- Deploy di server Linux dengan pm2 (first run, redeploy, rollback): [docs/deploy-pm2.md](docs/deploy-pm2.md)
- Deploy di Windows dengan pm2: [docs/deploy-windows-pm2.md](docs/deploy-windows-pm2.md)
- Layar HMI dan scanner: [docs/hmi.md](docs/hmi.md)
- Spesifikasi S7 untuk programmer PLC: [docs/spesifikasi-s7-plc.md](docs/spesifikasi-s7-plc.md), program SCL di [docs/plc](docs/plc/)
- Indeks seluruh dokumen: [docs/README.md](docs/README.md)
