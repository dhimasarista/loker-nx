Note (2026-12-19): the booking flow was replaced by the barcode scan flow; see git history.

Note (2026-12-19): the kiosk and the QR presence check were removed; see git history.

Note (2026-12-20, branch feat/s7-protocol): the Modbus transport (master, server, client approval, plc_clients code) was replaced by Siemens S7 PUT/GET with loker-nx as the active client; see docs/spesifikasi-s7-plc.md and git history.

# loker-nx: Kontrak runtime

Tanggal: 2026-12-05. Pelengkap `2026-11-23-loker-nx-design.md`. Dokumen ini mengikat `apps/web` (termasuk `packages/plc-runtime` yang berjalan di dalam proses web) dan `apps/kiosk`.

## Database

- Satu file SQLite, default `data/loker.db` di root repo (folder `data/` di-gitignore). Override lewat `LOKER_DB_PATH` (absolut, atau relatif terhadap cwd proses).
- Dibuka hanya lewat `openDatabase(path)` dari `@loker/core` (`node:sqlite`, WAL, `busy_timeout` 5 detik, migrasi otomatis). Satu koneksi per proses.
- Hanya ada satu proses server: web (`apps/web`, production `node server.mjs`, dev `next dev`) yang menjalankan PLC runtime di dalam prosesnya. PLC adalah satu-satunya perangkat luar.
- Semua logika domain ada di `@loker/core`. Web dan PLC runtime tidak menulis SQL sendiri.

## Environment

Semua variabel server dibaca dari `apps/web/.env` (contoh di `apps/web/.env.example`), termasuk variabel PLC runtime.

| Variabel | Dipakai | Arti |
|---|---|---|
| `LOKER_DB_PATH` | web, PLC runtime | Lokasi file SQLite |
| `QR_SECRET` | web | Rahasia HMAC token QR dan cookie presence, minimal 32 karakter |
| `KIOSK_TOKEN` | web, kiosk | Bearer token kiosk, minimal 32 karakter |
| `PUBLIC_BASE_URL` | web | URL yang dibuka HP, mis. `http://192.168.1.10:3000` |
| `WIFI_NAME` | web | Nama Wi-Fi lokasi yang ditampilkan kiosk |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | web | Admin awal, dibuat saat start bila belum ada |
| `SEED_LOCKERS` | web | Jumlah loker A01..An (coil dan door input 0..n-1) untuk database yang belum punya loker (default 6). Database yang sudah berisi tidak disentuh |
| `DRIVER` | PLC runtime | `simulated` (default) atau `s7` (loker-nx = S7 client, menyambung ke PLC Siemens di port 102 dan memakai bit Merker, tanpa data block). Tidak ada mode yang membuka port TCP |
| `POLL_MS` | PLC runtime | Interval polling, default 200 |
| `SIM_AUTO_CLOSE_MS` | PLC runtime | Simulator menutup pintu otomatis setelah N ms (default 5000, 0 = tidak) |
| `S7_HOST` | PLC runtime | IP atau host name PLC, wajib untuk `DRIVER=s7` |
| `S7_PORT`, `S7_RACK`, `S7_SLOT` | PLC runtime | Default `102`, `0`, `1` (S7-1200/1500) |
| `S7_STORE_BYTE`, `S7_TAKE_BYTE`, `S7_DOOR_BYTE`, `S7_OCCUPIED_BYTE` | PLC runtime | Byte Merker perintah simpan, perintah ambil, pintu, dan terisi (default `10`, `11`, `20`, `21`; harus berbeda). `S7_DB`, `S7_CMD_OFFSET`, `S7_FB_OFFSET` dari protokol data block tidak dibaca lagi |
| `S7_PULSE_MS` | PLC runtime | Lama bit perintah ditahan 1 (default 500, 50 sampai 10000) |
| `S7_TIMEOUT_MS` | PLC runtime | Batas waktu tiap connect, baca, dan tulis (default 2000) |
| `BACKUP_DIR`, `BACKUP_KEEP` | PLC runtime | Backup malam (02:00 waktu lokal), default `data/backups`, simpan 14 |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | web, PLC runtime | SMTP (`@loker/mailer`). `SMTP_HOST` kosong = email mati. Default port 25, tanpa TLS implisit, pengirim `Loker <loker@localhost>` |
| `ALERT_AFTER_MS` | PLC runtime | Email ke semua admin bila PLC offline selama N ms (default 60000), lalu sekali lagi saat pulih |
| `LOKER_API_BASE` | kiosk | Base URL web, default `http://localhost:3000` |

## HTTP API (apps/web)

Semua error memakai `apiErrorSchema` dari contracts: `{ "error": { "code", "message" } }`. Status: validation_failed 400, unauthorized 401, forbidden 403, not_found 404, conflict 409, rate_limited 429, device_offline 503, internal 500.

Pengguna (cookie sesi `loker_session`, httpOnly, SameSite=Lax):
- `POST /api/lockers/{id}/unlock`: wajib sesi, cookie `loker_presence` yang valid, Origin sama dengan host, rate limit `unlock` per user. Jawaban 202 `unlockResponseSchema`. Tanpa presence: 403 dengan pesan "Pindai QR di kiosk dulu".
- `GET /api/commands/{id}`: status perintah milik sendiri (admin: semua).
- `GET /api/events`: SSE untuk dashboard (lihat format di bawah).
- Form login, daftar, pakai, lepas, keluar, dan aksi admin memakai Server Actions.

Admin, halaman `/app/system` (sesi dengan role admin):
- `POST /api/system/io` dengan body `{ "kind": "write_coil", "address": n }` atau `{ "kind": "read_inputs", "address": n, "count": 1..64 }`. Wajib Origin sama dengan host dan PLC loop berjalan (heartbeat segar). Jawaban 202 `{ "id" }`. Permintaan disimpan di tabel `io_requests` dengan TTL 10 detik. Hanya `write_coil` yang dicatat di audit (`io_write_coil`).
- `GET /api/system/io/{id}` → `{ id, kind, address, count, status: pending|done|failed|expired, values: boolean[] | null, error }`.
- Ubah alamat loker (`updateLockerAddress`, audit `locker_rewire`) memakai Server Action.

Lupa password (halaman publik, Server Actions):
- `/forgot-password`: kirim email berisi `{PUBLIC_BASE_URL}/reset-password?t={token}`. Jawaban sama untuk email terdaftar atau tidak. Rate limit `passwordReset` per IP dan per email. Di production tanpa `PUBLIC_BASE_URL` fitur ini mati (tautan tidak boleh dibangun dari header Host).
- `/reset-password?t=`: token sekali pakai, berlaku 30 menit, hanya hash yang disimpan (`password_resets`). Token baru membatalkan token lama. Berhasil = password diganti dan semua sesi pengguna itu dihapus.

Akun (Server Actions):
- `/app/account`: ganti password sendiri (password lama wajib benar), sesi lain pengguna itu dihapus, sesi yang dipakai tetap.
- Admin, tab Pengguna: reset password (password sementara 12 karakter, tampil sekali, `users.must_change_password = 1`, semua sesi dan tautan reset dihapus) dan nonaktifkan/aktifkan (`users.disabled_at`). Akun nonaktif ditolak saat login setelah password cocok, sesinya tidak berlaku, dan tidak bisa minta tautan reset.
- Halaman selain `/app/account` mengalihkan pengguna dengan `must_change_password = 1` ke `/app/account?wajib=1`.

Scan:
- `GET /scan?t={token}`: verifikasi token `kiosk_qr`, pasang cookie `loker_presence` (token `presence`, subject = kioskId, 10 menit, httpOnly, SameSite=Lax), alihkan ke `/app/dashboard`. Belum login: alihkan ke `/login?next=/app/dashboard`, cookie tetap dipasang. Token salah atau kedaluwarsa: halaman `/login` dengan pesan "QR sudah kedaluwarsa. Pindai ulang QR di kiosk.".

Kiosk (header `Authorization: Bearer {KIOSK_TOKEN}`, dibandingkan timing-safe; salah = 401):
- `GET /api/kiosk/qr` → `{ "url": "http://.../scan?t=...", "expiresAt": "ISO", "refreshSeconds": 20 }`. TTL token 45 detik.
- `GET /api/kiosk/lockers` → snapshot (format di bawah).
- `GET /api/kiosk/events` → SSE.

Snapshot:
```json
{
  "lockers": [{ "id": "A01", "label": "Loker A01", "status": "available", "door": "closed" }],
  "plc": { "online": true },
  "wifiName": "LOKER-WIFI",
  "generatedAt": "2026-12-05T10:00:00.000Z"
}
```

`plc.online` = PLC loop berjalan dan link PLC hidup (lihat Status PLC). Key lama `gateway` (`online`, `plcOnline`) masih ikut dikirim hanya supaya build kiosk lama tetap jalan; klien baru membaca `plc`.

SSE (kiosk dan dashboard): server memeriksa database tiap 500 ms. Maksimal 4 stream per pengguna (kiosk dihitung satu klien) dan 100 stream total; lebih dari itu dijawab 429. Pengguna biasa tidak bisa memutar ulang riwayat lewat `Last-Event-ID` (mulai dari event terbaru) dan menerima `payload: null`; admin dan kiosk boleh melanjutkan dari `Last-Event-ID`.

Keamanan umum web:
- IP klien = alamat socket TCP (`server.mjs` menimpa `X-Forwarded-For`). Rate limit: login per email+IP (10/15 menit) dan per IP (30/15 menit), register per IP (5/jam), lupa password per IP dan per email (5/jam), ganti password per pengguna (5/15 menit). Baris `rate_limits` lebih tua dari 1 jam dihapus.
- Pengguna dengan password sementara hanya bisa membuka `/app/account` dan mengganti password; API unlock, `/api/system/io`, `/api/events`, dan Server Actions lain menolak dengan 403.
- Perintah unlock yang masih `pending` dibatalkan (`expired`, error `locker changed hands`) saat loker dilepas, dilepas paksa, atau masa pakainya habis.
- Header: `Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, tanpa `X-Powered-By`.
- `event: snapshot` dengan data snapshot di atas, dikirim saat terhubung dan setiap kali isinya (tanpa `generatedAt`) berubah. Ini menangkap perubahan pemesanan, pintu, dan status PLC.
- `event: door` dengan data `StoredEvent` dari `@loker/core` untuk setiap baris `events` baru (kursor `events.id`, mendukung header `Last-Event-ID`).
- Komentar `: ping` tiap 15 detik.
- Dashboard pengguna menerima snapshot yang sama (tanpa alamat PLC dan tanpa email pemegang).

## PLC runtime (packages/plc-runtime)

Dijalankan sekali per proses dari `apps/web/instrumentation.ts` (guard di `globalThis`, jadi HMR saat dev tidak menjalankan yang kedua). SIGINT dan SIGTERM menghentikan runtime: semua bit perintah Merker ditulis 0 sekali lagi, lalu koneksi S7 ditutup. Pengaturan PLC yang tidak valid dicatat di log dan web tetap jalan; PLC tampil "status tidak terbaca". `DRIVER=modbus` atau `modbus-server` dari versi lama ditolak dengan pesan yang menyebut `DRIVER=s7`. Log start: `PLC runtime starting {"driver","endpoint","pollMs"}`. Isi runtime: loop perintah, driver manager, driver S7 (`S7Driver` di `@loker/drivers` di atas `NodeS7Link`, nodes7 0.3.18), alert email PLC offline dan pulih, dan backup malam. Backup manual: `pnpm --filter @loker/plc-runtime backup` (membaca `apps/web/.env`).

### Status PLC

Tabel `plc_status` (satu baris, `id` 1): `seen_at` (heartbeat loop), `plc_online`, `info` (JSON dari `recordPlcLinkInfo`), dan `owner`. Database lama ikut dimigrasi saat start: tabel status lama diganti nama menjadi `plc_status` dan diberi kolom `owner`, data tetap. `getPlcStatus`:
- `loopRunning` = heartbeat lebih baru dari 5 detik (`HEARTBEAT_STALE_MS`). Unlock dan alat uji I/O Sistem ditolak (`device_offline`) bila loop tidak berjalan.
- `online` = `loopRunning` dan link PLC hidup. Mode `s7`: pertukaran S7 terakhir (baca `MB20` dan `MB21`) berhasil, dalam 10 detik terakhir. Simulator: selalu.
- Satu PLC loop per database. `recordHeartbeat(db, plcOnline, now, owner)` hanya menulis bila `owner` sama, baris sudah dilepas, atau heartbeat terakhir sudah basi. Proses kedua di database yang sama (misalnya dev server yang lupa dimatikan) tidak menyentuh pintu, perintah, maupun info, dan menulis log `another PLC runtime is active on this database, standing by` sampai proses pertama berhenti (`releasePlcRuntime`) atau diam 5 detik.

### Loop

Loop tiap `POLL_MS`:
1. `recordHeartbeat(db, plcOnline, now, owner)`. Tidak memegang baris = tick dilewati.
2. `driver.readState()` → `applyDoorStates`. Gagal: sekali `markPlcOffline` per transisi ke offline.
3. `takePendingCommands` → untuk tiap perintah: `markCommandSent`, `driver.unlock`. Berhasil: `finishCommand ok`. `io_error`: baca ulang state; pintu terbuka berarti `ok`, selain itu `failed`. Kegagalan lain: `failed` dengan kode driver.
4. `takePendingIoRequests` → jalankan per slot register (`write_coil` = satu pulse perintah slot itu (simpan bila kosong, ambil bila terisi), `read_inputs` = bit pintu slot dari `MB20` terakhir; di simulator: buka loker slot itu dan baca pintu simulasi), lalu `finishIoRequest`. Nama kind adalah nilai tersimpan dari versi pertama. Dijalankan paling akhir supaya tidak menunda pintu pengguna. Permintaan yang sudah selesai dihapus setelah 10 menit.
Mode `s7`: driver `S7Driver` memakai bit Merker ([spesifikasi-s7-plc.md](../../spesifikasi-s7-plc.md)). Tiap `POLL_MS` satu pertukaran: baca `MB20` dan `MB21` dalam satu request dan pecah menjadi bit per loker. `unlock` memilih bit perintah dari `MB21` (kosong = simpan, `MB10`; terisi = ambil, `MB11`), menulis bit 1, menahannya `S7_PULSE_MS` (500 ms), menulis 0, dan baru selesai saat bit kembali 0 (tanpa ack dari PLC). Menulis 0 yang gagal diulang 3 kali dan berakhir sebagai error keras (`io_error`, lalu dicek lewat status pintu seperti di atas); semua bit perintah ditulis 0 saat menyambung dan saat berhenti. Driver ini menandai `waitsForAck` (unlock butuh sedikit waktu) dan loop menjalankan tiap unlock di samping loop.

Saat start: `failInterruptedCommands`, lalu baca state (rekonsiliasi), lalu `recordPlcLinkInfo` (driver, alamat koneksi `s7 host:port rack r slot s`, byte Merker dan lama pulse, interval, jumlah loker dimuat, pertukaran terakhir). Info ditulis ulang saat PLC berganti online/offline (dengan error terakhir), saat alasan offline berubah, saat jumlah loker berubah, dan paling sering tiap 5 detik bila waktu pertukaran terakhir bergerak. Peta loker (coil, input pintu) dibaca dari tabel `lockers` dan dimuat ulang tiap 5 detik.

Alert PLC (hanya bila `SMTP_HOST` diisi): PLC offline lebih dari `ALERT_AFTER_MS` = satu email ke semua admin, lalu satu lagi saat PLC kembali online. Kegagalan kirim hanya dicatat di log dan tidak menghentikan loop.

Backup malam: 02:00 waktu lokal ke `BACKUP_DIR`, menyimpan `BACKUP_KEEP` file terakhir.
