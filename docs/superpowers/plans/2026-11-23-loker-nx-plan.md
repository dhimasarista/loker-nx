Note (2026-12-19): the booking flow was replaced by the barcode scan flow; see git history.

Note (2026-12-19): the kiosk and the QR presence check were removed; see git history.

# loker-nx: Rencana Implementasi

Status: Fase 0 sampai 9 terimplementasi (2026-12-05) di atas simulator. Sisa Fase 7: peta register final dan uji dengan PLC asli. Sisa Fase 8: uji kegagalan fisik di lokasi (daftar periksa di `docs/operasional.md`).

Prinsip kerja: TDD (tes dulu), `SimulatedDriver` sebelum PLC asli, commit kecil per tugas. Setiap fase punya kriteria selesai yang bisa diperiksa.

## Fase 0: Bootstrap monorepo

- Inisialisasi Nx dengan pnpm workspace (`apps/*`, `packages/*`).
- Salin starter `archmage-blackcorp-next-starter` ke `apps/web` (salin file, bukan submodule). Bawa `CLAUDE.md` dan `DESIGN.md` starter ke `apps/web`.
- Hapus route group `(landing)`. Sisakan `(auth)` (login, registrasi) dan dashboard.
- Target Nx: `typecheck`, `lint`, `test`, `build` per proyek. CI GitHub Actions untuk web dan packages.
- Selesai bila: `pnpm nx run-many -t typecheck lint build` hijau, dan `apps/web` jalan dengan login, registrasi, dashboard kosong.

## Fase 1: Contracts dan drivers

- `packages/contracts`: skema zod untuk `Command`, `Event`, `Locker`, `Assignment`, request dan response API.
- `packages/drivers`: antarmuka `LockerDriver` (`unlock(lockerId)`, `readState()`), `SimulatedDriver` (dengan injeksi kegagalan, latensi, pintu macet), dan kerangka `ModbusDriver`.
- Tes unit untuk perilaku `SimulatedDriver`.
- Selesai bila: tes hijau, cakupan paket 80 persen atau lebih.

## Fase 2: Database dan auth

- Skema SQL di `packages/core` (`node:sqlite`): `users`, `sessions`, `lockers`, `assignments`, `commands`, `events`, `audit_log`, `rate_limits`, `plc_status`. Migrasi berbasis `user_version`.
- Pengaturan SQLite: WAL, `busy_timeout`, satu koneksi per proses.
- Auth: registrasi, login, sesi, role `user` dan `admin`, rate limit, hashing password.
- Tes integrasi untuk registrasi, login, dan penolakan akses.
- Selesai bila: pengguna bisa mendaftar dan login, dan admin dibedakan dari user.

## Fase 3: Domain loker

- API: daftar loker kosong, pesan loker, lepas loker, lihat loker saya.
- Admin: kelola loker, tetapkan atau lepas loker, lihat pengguna.
- Aturan: satu loker satu pemilik aktif, masa pakai, konflik pemesanan serentak (transaksi).
- Selesai bila: tes menutup pemesanan ganda dan aturan masa pakai.

## Fase 4: Perintah dan PLC runtime (dengan simulator)

- Next: `POST /api/lockers/{id}/unlock` memeriksa otorisasi dan rate limit, lalu menulis `commands` dan `audit_log` dalam satu transaksi.
- `packages/plc-runtime` (berjalan di dalam proses web): loop polling 200 ms, ambil `pending`, eksekusi lewat `LockerDriver`, tulis `events`, tutup perintah. Tangani `expires_at`, idempotensi, dan kegagalan.
- Rekonsiliasi saat start: baca status fisik dan sinkronkan.
- Tes end-to-end di mesin lokal memakai `SimulatedDriver`.
- Selesai bila: menekan Buka di web menghasilkan event "pintu terbuka" dari simulator, kasus gagal, kedaluwarsa, dan duplikat tertangani.

## Fase 5: UI web

- Halaman pengguna: loker saya, tombol Buka, hasil langsung.
- Web hanya dua halaman: `/login` (masuk dan daftar dalam satu halaman) dan `/app/dashboard`. Admin memakai dashboard yang sama dengan bagian tambahan.
- Halaman admin: loker, pengguna, audit log.
- SSE untuk pembaruan langsung (kursor `events.id`).
- Rute `/scan`: verifikasi token QR, pasang cookie `presence`, alihkan ke dashboard.
- `GET /api/kiosk/qr` dan `GET /api/kiosk/lockers` dengan token kiosk.
- Ikuti konvensi starter: token warna, shadcn lewat CLI, nama file kebab-case.
- Selesai bila: alur penuh di HP (pindai QR kiosk, login, pakai loker, buka) berjalan di atas simulator.

## Fase 6: Kiosk (Flutter Windows)

- `apps/kiosk` Flutter target Windows: layar penuh, daftar loker tersedia lewat SSE, QR dinamis yang diperbarui tiap 20 detik, nama Wi-Fi.
- Target Nx lewat `nx:run-commands` (`flutter analyze`, `flutter test`, `flutter build windows`).
- Selesai bila: kiosk menampilkan perubahan status dalam kurang dari satu detik dan QR yang dipindai membawa HP ke dashboard.

## Fase 7: ModbusDriver dan PLC asli

Bergantung pada jawaban pelanggan (pertanyaan 1 dan 8 di desain).
- Sepakati peta register dengan pemrogram PLC (coil buka, input sensor pintu, register kesalahan).
- Implementasi `ModbusDriver` (`modbus-serial`, TCP atau RTU).
- Uji dengan simulator Modbus dahulu, lalu PLC sebenarnya di meja uji.
- Selesai bila: loker fisik terbuka dan statusnya terbaca, termasuk kasus PLC dicabut dan dicolok kembali.

## Fase 8: Pengerasan dan deployment

- Windows service `loker-web` yang menjalankan web dan PLC runtime (auto-restart), kiosk lockdown untuk `apps/kiosk`, auto-login.
- Matikan restart otomatis Windows Update, atur NTP, backup SQLite malam hari.
- Pemeriksaan keamanan: rate limit, endpoint admin, token kiosk, akses jaringan, tanpa rahasia di repo.
- Uji kegagalan: cabut listrik, cabut PLC, matikan service web, penuh disk.
- Selesai bila: daftar periksa deployment selesai dan skenario kegagalan terdokumentasi.

## Fase 9: Dokumentasi dan serah terima

- README dengan cara menjalankan (mode simulator dan mode asli).
- Panduan operasional: reboot, backup, ganti loker, baca audit log.
- Skrip demo yang berjalan tanpa perangkat keras.

## Risiko

| Risiko | Dampak | Penanganan |
|---|---|---|
| Peta register PLC belum jelas | Fase 7 mundur | Simulator dan antarmuka driver |
| Pelanggan mewajibkan akses dari luar lokasi | Perubahan keamanan | Tambahkan tunnel terisolasi; QR kiosk tetap jadi bukti kehadiran |
| PC mati atau hang | Sistem tidak bisa dipakai | Service auto-restart, UPS, timer di PLC, pelepas manual |
| Lebih dari satu koneksi menulis SQLite | Kunci database | WAL, transaksi pendek, `busy_timeout` |
| Waktu proyek singkat | Tidak selesai | Fase 0 sampai 5 sudah menghasilkan demo penuh dengan simulator |

## Urutan prioritas bila waktu mepet

Fase 0, 1, 2, 3, 4, 5 membentuk demo yang utuh. Fase 6 (papan status) lalu 7 (PLC asli) mengikuti. Fase 8 wajib sebelum dipasang di lokasi.
