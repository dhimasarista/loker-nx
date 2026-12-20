Note (2026-12-19): the booking flow was replaced by the barcode scan flow; see git history.

Note (2026-12-19): the kiosk and the QR presence check were removed; see git history.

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
| `DRIVER` | PLC runtime | `simulated` (default), `modbus` (loker-nx = master, TCP atau RTU), atau `modbus-server` (loker-nx = server TCP, PLC = client). Hanya `modbus-server` yang membuka port TCP |
| `POLL_MS` | PLC runtime | Interval polling, default 200 |
| `SIM_AUTO_CLOSE_MS` | PLC runtime | Simulator menutup pintu otomatis setelah N ms (default 5000, 0 = tidak) |
| `MODBUS_TRANSPORT` | PLC runtime | `tcp` atau `rtu` |
| `MODBUS_HOST`, `MODBUS_PORT` | PLC runtime | Modbus TCP |
| `MODBUS_SERIAL_PATH`, `MODBUS_BAUD` | PLC runtime | Modbus RTU (RS485) |
| `MODBUS_UNIT_ID`, `MODBUS_TIMEOUT_MS` | PLC runtime | Slave id (default 1), timeout per request (default 1000). Di mode server: unit id yang dijawab, ditambah 255; `0` atau `255` = semua unit id |
| `MODBUS_SERVER_UNIT_ANY` | PLC runtime | Mode server: `true` = jawab semua unit id (default `false`) |
| `MODBUS_SERVER_HOST`, `MODBUS_SERVER_PORT` | PLC runtime | Mode server: alamat listen (default `0.0.0.0`, `502`) |
| `MODBUS_SERVER_DOOR_OFFSET` | PLC runtime | Mode server: PLC menulis status pintu input N ke coil offset + N (default 1000) |
| `MODBUS_SERVER_LED_OFFSET` | PLC runtime | Mode server: coil offset + N bernilai 1 selama loker dengan coil N disewa, dibaca PLC dengan FC01 (default 2000, `0` = mati) |
| `MODBUS_SERVER_ONLINE_MS` | PLC runtime | Mode server: PLC online selama ada request valid dalam N ms (default 10000) |
| `MODBUS_SERVER_ALLOW` | PLC runtime | Mode server: override statis, daftar IP client dipisah koma. Diisi = hanya IP ini yang dijawab dan persetujuan admin tidak dipakai. Kosong = persetujuan admin per IP |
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

Dijalankan sekali per proses dari `apps/web/instrumentation.ts` (guard di `globalThis`, jadi HMR saat dev tidak menjalankan yang kedua). SIGINT dan SIGTERM menghentikan runtime dan melepas port. Pengaturan PLC yang tidak valid dicatat di log dan web tetap jalan; PLC tampil "status tidak terbaca". Log start: `PLC runtime starting {"driver","endpoint","listen","pollMs"}`, dengan `listen` berisi alamat listen di mode `modbus-server` dan `none` di mode lain. Isi runtime: loop perintah, driver manager, server Modbus TCP dengan gerbang persetujuan, alert email PLC offline dan pulih, dan backup malam. Backup manual: `pnpm --filter @loker/plc-runtime backup` (membaca `apps/web/.env`).

### Status PLC

Tabel `plc_status` (satu baris, `id` 1): `seen_at` (heartbeat loop), `plc_online`, `info` (JSON dari `recordPlcLinkInfo`), dan `owner`. Database lama ikut dimigrasi saat start: tabel status lama diganti nama menjadi `plc_status` dan diberi kolom `owner`, data tetap. `getPlcStatus`:
- `loopRunning` = heartbeat lebih baru dari 5 detik (`HEARTBEAT_STALE_MS`). Unlock dan alat uji I/O Sistem ditolak (`device_offline`) bila loop tidak berjalan.
- `online` = `loopRunning` dan link PLC hidup. Mode `modbus-server`: ada request valid dari client yang disetujui dalam `MODBUS_SERVER_ONLINE_MS`. Mode `modbus`: polling terakhir berhasil. Simulator: selalu.
- Satu PLC loop per database. `recordHeartbeat(db, plcOnline, now, owner)` hanya menulis bila `owner` sama, baris sudah dilepas, atau heartbeat terakhir sudah basi. Proses kedua di database yang sama (misalnya dev server yang lupa dimatikan) tidak menyentuh pintu, perintah, maupun info, dan menulis log `another PLC runtime is active on this database, standing by` sampai proses pertama berhenti (`releasePlcRuntime`) atau diam 5 detik.

### Loop

Loop tiap `POLL_MS`:
1. `recordHeartbeat(db, plcOnline, now, owner)`. Tidak memegang baris = tick dilewati.
2. `driver.readState()` → `applyDoorStates`. Gagal: sekali `markPlcOffline` per transisi ke offline.
3. `takePendingCommands` → untuk tiap perintah: `markCommandSent`, `driver.unlock`. Berhasil: `finishCommand ok`. `io_error`: baca ulang state; pintu terbuka berarti `ok`, selain itu `failed`. Kegagalan lain: `failed` dengan kode driver.
4. `takePendingIoRequests` → jalankan langsung ke alamat Modbus (FC05 tulis ON, FC02 baca), tanpa lewat peta loker, lalu `finishIoRequest`. Dijalankan paling akhir supaya tidak menunda pintu pengguna. Permintaan yang sudah selesai dihapus setelah 10 menit.
Mode `modbus-server`: driver `ModbusServerDriver` memakai alur yang sama, tetapi `unlock` baru selesai saat PLC menulis coil kembali ke 0 (ack) atau saat `expires_at` perintah lewat (coil dihapus PLC runtime, hasil `io_error`, lalu dicek lewat status pintu seperti di atas). Karena itu driver ini menandai `waitsForAck` dan loop menjalankan tiap unlock di samping tick, tidak menunggunya. `readState` gagal (`offline`) bila tidak ada request valid dalam `MODBUS_SERVER_ONLINE_MS` atau port gagal di-listen. Di awal tiap tick loop membaca loker berstatus `assigned` (`listLockers`, yang juga menjalankan `expireAssignments`) dan mengisi coil LED `MODBUS_SERVER_LED_OFFSET + coil` (1 = disewa, 0 = kosong atau nonaktif, tulisan PLC diabaikan); kegagalan di langkah ini dicatat di log dan tick tetap berjalan. Frame dengan unit id selain `MODBUS_UNIT_ID` dan 255 dibuang di socket sebelum parser Modbus (setelah gerbang persetujuan, sehingga unit id client pending tetap tercatat), kecuali `MODBUS_SERVER_UNIT_ANY=true`. Hanya mode ini yang membuka listener TCP (`MODBUS_SERVER_HOST:MODBUS_SERVER_PORT`, default `0.0.0.0:502`). Register map ada di `docs/operasional.md`, bagian Mode server Modbus; spesifikasi PLC Siemens di `docs/spesifikasi-plc-siemens.md`.

Persetujuan client (mode `modbus-server`, `MODBUS_SERVER_ALLOW` kosong): tabel `plc_clients` (`ip` PK, `status` pending, approved atau rejected, `unit_id`, `first_seen`, `last_seen`, `attempts`, `decided_by`, `decided_at`, `notified_at`) satu baris per IP, paling banyak 200 baris. PLC runtime mengabaikan data dari IP yang belum approved di level socket: tidak ada jawaban dan tidak ada akses ke register. Percobaan dicatat paling banyak sekali per IP tiap 10 detik (`recordAttempt`), daftar approved dibaca ulang tiap 3 detik, dan client yang dicabut diputus pada request berikutnya. Web memutuskan lewat `approvePlcClient`, `rejectPlcClient`, `revokePlcClient` (khusus admin, masing-masing menulis audit `plc_client_approve`, `plc_client_reject`, `plc_client_revoke`). Web mengirim email ke admin sekali per IP pending baru (`plc-client-watch`). Kontrol ini berbasis IP dan bisa dipalsukan di segmen yang sama; segmentasi jaringan dan firewall tetap wajib.
Saat start: `failInterruptedCommands`, lalu baca state (rekonsiliasi), lalu `recordPlcLinkInfo` (driver, alamat koneksi, unit ID, interval, jumlah loker dimuat). Info ditulis ulang saat PLC berganti online/offline (dengan error terakhir) dan saat jumlah loker berubah. Peta loker (coil, input pintu) dibaca dari tabel `lockers` dan dimuat ulang tiap 5 detik.

Alert PLC (hanya bila `SMTP_HOST` diisi): PLC offline lebih dari `ALERT_AFTER_MS` = satu email ke semua admin, lalu satu lagi saat PLC kembali online. Kegagalan kirim hanya dicatat di log dan tidak menghentikan loop.

Backup malam: 02:00 waktu lokal ke `BACKUP_DIR`, menyimpan `BACKUP_KEEP` file terakhir.
