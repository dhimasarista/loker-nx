# Arsitektur sistem SIMAS LOKER

Dokumen ini menjelaskan bagaimana sistem dibangun, untuk orang yang baru bergabung. Semua isi dicocokkan dengan kode. Untuk alur kerja langkah demi langkah lihat [flowchart.md](flowchart.md) dan [cara-kerja.md](cara-kerja.md). Untuk detail fungsi dan modul lihat [cara-kerja-kode.md](cara-kerja-kode.md).

Gambar satu halaman dari scanner sampai PLC, ditambah auto-start dan deploy: [arsitektur-visual.html](arsitektur-visual.html) (buka di browser) atau [img/arsitektur.png](img/arsitektur.png).

## 1. Monorepo

Repo memakai Nx dan pnpm workspace (`apps/*`, `packages/*`). Semua paket TypeScript berformat ESM (`"type": "module"`).

| Folder | Tugas |
|---|---|
| `apps/web` | Next.js: halaman web, Server Actions, API route, SSE, layar `/hmi`, dan `server.mjs` (entry production). Memulai PLC runtime di dalam prosesnya |
| `apps/hmi-vb` | Aplikasi HMI Windows (VB.NET WinForms, .NET Framework 4.8). Bukan paket Node: hanya klien HTTP ke `/api/hmi/*` |
| `apps/web-e2e` | Tes end-to-end Playwright terhadap build production dengan simulator dan SMTP tiruan |
| `packages/contracts` | Skema zod dan tipe bersama (API, command, event, locker) |
| `packages/core` | Semua logika domain dan SQLite (`node:sqlite`): scan, assignment, pintu, command queue, auth, rate limit, audit, migrasi |
| `packages/drivers` | Interface `LockerDriver`, `S7Driver` (Merker, debounce pintu), dan `SimulatedDriver` |
| `packages/plc-runtime` | Loop PLC (poll, antrean perintah, heartbeat lease), alert email, backup malam, probe S7 |
| `packages/mailer` | Pengiriman email lewat nodemailer (lupa password, alert PLC) |

```mermaid
flowchart TD
    WEB["apps/web"] --> RT["packages/plc-runtime"]
    WEB --> CORE["packages/core"]
    WEB --> MAIL["packages/mailer"]
    WEB --> CON["packages/contracts"]
    RT --> DRV["packages/drivers"]
    RT --> CORE
    RT --> MAIL
    DRV --> CON
    CORE --> CON
    VB["apps/hmi-vb (.NET)"] -.->|"HTTP /api/hmi/*"| WEB
```

Aturan arah ketergantungan: `core` tidak tahu PLC, HTTP, atau email. `drivers` tidak tahu `core`. Web tidak mengimpor `drivers` langsung. Fungsi domain hanya menerima `Database` dan waktu (`now`), jadi bisa dites tanpa perangkat keras. Hasil fungsi domain berbentuk `Result` (`ok` atau `fail` dengan kode), bukan exception.

## 2. Satu proses: Next.js dan Node

Production berjalan sebagai **satu proses Node** bernama `loker-web`. Entry-nya `apps/web/server.mjs`: server HTTP dari `node:http` yang membungkus request handler Next.js.

```mermaid
flowchart LR
    REQ["Request HTTP"] --> SV["server.mjs<br/>isi X-Forwarded-For dari koneksi TCP"]
    SV --> PX["proxy.ts<br/>/app/* tanpa cookie ke /login"]
    PX --> NX["Next.js<br/>halaman, Server Action, route handler"]
    NX --> CORE["@loker/core"]
    CORE --> DB[("SQLite WAL")]
    BOOT["instrumentation.ts<br/>saat proses start"] --> RT["PLC runtime<br/>loop 200 ms"]
    RT --> CORE
    RT --> PLC["PLC Siemens"]
```

Hal yang perlu diketahui:
- **Custom server.** `server.mjs` menimpa header `X-Forwarded-For` dengan alamat koneksi TCP sebelum Next.js membacanya, supaya klien tidak bisa memalsukan IP yang dipakai rate limit. Dengan `TRUST_PROXY=true`, header Cloudflare (`CF-Connecting-IP`) hanya dipercaya dari koneksi loopback (cloudflared di mesin yang sama). Logikanya di `server-ip.mjs`.
- **PLC runtime ikut di proses yang sama.** `instrumentation.ts` memanggil `startPlcRuntimeOnce()` saat proses start (tidak saat `next build`). Runtime dijaga satu per proses lewat slot di `globalThis`, jadi reload modul saat dev tidak membuat dua koneksi S7.
- **Server Actions dan route handler.** Form web (login, daftar, akun, admin, pengaturan PLC, Bantuan HMI) memakai Server Actions di `lib/actions/`. API untuk klien non-web memakai route handler di `app/api/`: `/api/hmi/{scan,lockers,help}`, `/api/events` (SSE), `/api/lockers/[id]/unlock`, `/api/commands/[id]`, `/api/system/io`, `/api/system/feedback`.
- **Paket server diload dari `node_modules`.** `next.config.ts` menandai `@loker/core`, `@loker/mailer`, `@loker/plc-runtime` sebagai `serverExternalPackages`, karena memakai `node:sqlite`, nodemailer, dan nodes7.
- **Header keamanan** (frame-ancestors, nosniff, no-referrer, Permissions-Policy) dipasang untuk semua path di `next.config.ts`.
- **Build.** Tidak ada mode standalone. `pnpm nx run @loker/web:build` menjalankan `next build`, lalu proses dijalankan dengan `node server.mjs`. Tiap rilis deploy adalah satu folder lengkap (kode, `node_modules`, `.next`).

### Kenapa hanya satu instance

- SQLite memakai file tunggal (`node:sqlite`, `journal_mode = WAL`, `busy_timeout` 5 detik, `foreign_keys = ON`). WAL membuat pembaca tidak terblokir saat PLC loop menulis, tetapi tetap satu penulis pada satu waktu.
- Hanya satu koneksi S7 yang boleh ada ke PLC. Karena itu satu database hanya boleh punya satu PLC loop: barisnya di `plc_status` (kolom `owner`) bertindak sebagai **lease**. Proses kedua standby sampai pemilik berhenti dengan rapi (`owner = released`) atau heartbeat-nya lebih tua dari 5 detik.
- pm2 dijalankan dengan `instances: 1` dan mode `fork`. Mode cluster tidak boleh dipakai.

### Sesi, auth, dan rate limit

- Password di-hash dengan scrypt (N = 2^15). Sesi disimpan di tabel `sessions` (token di cookie `loker_session`, `httpOnly`, `sameSite=lax`, `Secure` bila `PUBLIC_BASE_URL` berawalan `https://`, masa berlaku 7 hari).
- `proxy.ts` (middleware Next.js) hanya penjaga optimis: path `/app/*` tanpa cookie dialihkan ke `/login`. Validasi sesi yang sebenarnya dilakukan ke database oleh layout dan tiap Server Action atau route handler (`requireAdmin`, `getReadyUser`).
- Pengguna dengan password sementara dari admin harus menggantinya dulu sebelum melakukan hal lain.
- Rate limit disimpan di tabel `rate_limits` (SQLite), jadi bertahan setelah restart. Login: 10 per 15 menit per email dan IP, 30 per IP. Daftar dan ganti password punya batas sendiri. Scan HMI dan baca HMI dibatasi hanya untuk IP publik (akses lewat tunnel). Jaringan lokal dan kiosk bebas batas, begitu juga perintah admin loker.

## 3. Realtime: SSE, bukan WebSocket

Tidak ada WebSocket di kode ini. Yang dipakai:

| Jalur | Mekanisme | Dipakai oleh |
|---|---|---|
| Halaman web (dashboard, Status, Kelola, Sistem) | **Server-Sent Events** di `GET /api/events`, klien `EventSource` (`components/live-channel.tsx`) | Browser pengguna dan admin yang sudah login |
| HMI web `/hmi` | **Polling** `GET /api/hmi/lockers` tiap 1 detik, `GET /api/hmi/help` tiap 30 detik | Layar HMI (tanpa login) |
| HMI VB | **Polling** yang sama, timer 250 ms mengecek jadwal poll | `LokerHmi.exe` |

Stream SSE mengirim event `snapshot` (bila data berubah), event `door` (satu per baris tabel `events`), dan `: ping` tiap 15 detik. Klien yang putus tersambung lagi sendiri (`retry: 3000`) dan melanjutkan dari `Last-Event-ID`. Non-admin tidak mendapat payload event. Batas stream: 4 per klien dan 100 total.

```mermaid
sequenceDiagram
    participant P as PLC
    participant R as PLC runtime
    participant D as SQLite
    participant B as change bus (notifyChange)
    participant S as Stream SSE
    participant W as Browser
    R->>P: baca MB20 dan MB21 (tiap 200 ms)
    R->>D: applyDoorStates, tulis event
    R->>B: notifyChange()
    B->>S: bangunkan stream
    S->>D: baca ulang snapshot dan event baru
    S-->>W: event snapshot dan door
    Note over S: cadangan: poll database tiap 500 ms
```

`notifyChange` tidak membawa data. Pendengar selalu membaca ulang database, jadi sinyal yang terlewat atau ganda tidak bisa menampilkan keadaan salah. Poll 500 ms tetap berjalan sebagai cadangan.

## 4. HMI

Dua versi dengan aturan yang sama. Scanner USB bekerja sebagai **keyboard wedge**: mengetik kode barcode lalu Enter, tanpa driver. Server yang memutuskan semua aturan. HMI hanya menampilkan hasil.

**HMI web (`/hmi`).** Halaman Next.js publik (tanpa login), dibuka di browser mode kiosk (Edge atau Chrome `--kiosk`). Menampilkan 6 sel loker, tombol Simpan, Ambil, Bantuan, dan memanggil `POST /api/hmi/scan`. Ada badge Offline bila server tidak terjangkau.

**HMI VB (`apps/hmi-vb`).** WinForms di atas .NET Framework 4.8, dibangun dengan `vbc.exe` bawaan Windows lewat `build.cmd` (tanpa Visual Studio atau NuGet). Alur layarnya adalah state machine murni di `HmiFlow.vb` yang dites terpisah (`tests/FlowTests.vb` dengan `mock-server.mjs`). Mode `--kiosk` membuatnya selalu di depan tanpa taskbar.

```mermaid
stateDiagram-v2
    [*] --> Home
    Home --> Scan : Simpan atau Ambil
    Home --> AllUsed : Simpan, tidak ada loker Tersedia
    Scan --> Result : scan berhasil (8 detik)
    Scan --> Fault : scan ditolak
    Scan --> Home : Batal atau 15 detik tanpa scan
    AllUsed --> Home : Kembali atau 8 detik
    Result --> Home : Selesai atau 8 detik
    Fault --> Home : Kembali atau 8 detik
    Home --> DoorOpen : doorWarning tidak kosong
    Scan --> DoorOpen : doorWarning tidak kosong
    DoorOpen --> Home : semua pintu tertutup stabil
```

Kedua HMI memakai kontrak API yang sama (lihat [hmi.md](hmi.md)). Di PC kiosk, task Windows **Loker HMI** menjalankan `start-hmi.ps1`: menunggu server siap, membuka `LokerHmi.exe`, membukanya lagi 5 detik setelah tertutup atau crash, dan menarik jendela ke depan tiap 30 detik. File `maintenance.flag` mematikan pembukaan ulang itu.

## 5. Komunikasi PLC (S7)

- **Protokol.** loker-nx adalah S7 client aktif ke CPU Siemens S7-1200 (PUT/GET, TCP port 102, rack 0, slot 1) lewat library `nodes7` (JavaScript murni). PLC tidak punya instruksi komunikasi apa pun dan tidak ada data block.
- **Peta Merker** (satu bit per loker, loker n memakai bit n-1):

| Byte | Penulis | Isi |
|---|---|---|
| `MB10` | loker-nx | perintah simpan, pulsa |
| `MB11` | loker-nx | perintah ambil, pulsa |
| `MB20` | PLC | pintu, **0 = terbuka, 1 = tertutup** (dibuktikan pada PLC asli, setelan `S7_DOOR_OPEN_LEVEL`) |
| `MB21` | PLC | status terisi (hanya umpan balik, tidak dipakai memilih perintah) |

- **Poll.** Tiap `POLL_MS` (200 ms) satu request S7 membaca `MB20` dan `MB21` sekaligus.
- **Debounce pintu.** Perubahan pintu baru dihitung setelah dibaca sama selama `S7_DOOR_DEBOUNCE_MS` (500 ms). Bacaan pertama setelah sambung langsung diterima.
- **Pulsa perintah.** Bit ditulis 1, ditahan `S7_PULSE_MS` (500 ms), ditulis 0. Satu pulsa per loker pada satu waktu. PLC memicu solenoid dari tepi naik dan memulsa sendiri. Tidak ada ack, kecuali sinyal tambahan `done` dipasang.
- **Antrean perintah.** Web menulis baris `commands` (`pending`, berlaku 15 detik). PLC loop mengambil, menandai `sent`, menjalankan pulsa, lalu `done` atau `failed`. Perintah yang tidak diambil kedaluwarsa dan tidak dijalankan terlambat. Perintah `sent` yang tertinggal saat proses mati ditutup sebagai gagal di start berikutnya.
- **Reconnect.** Bila baca atau tulis gagal, link ditutup dan PLC dianggap offline. Sambung ulang dengan jeda 1, 2, 4, 8, lalu 10 detik tanpa batas percobaan. Saat tersambung, semua bit perintah ditulis 0. Server tetap naik walau PLC mati.
- **Satu klien.** Satu loop per database (lease, bagian 2) dan satu koneksi S7 per proses.
- **Alert email.** Bila PLC offline lebih dari `ALERT_AFTER_MS` (60 detik), semua admin diberi email, dan sekali lagi saat pulih. Kegagalan SMTP hanya dicatat di log.
- **Driver simulator** (`DRIVER=simulated`) menggantikan PLC untuk demo, tes, dan preview.

## 6. Bahasa, tooling, dan menjalankan lokal

- **Runtime.** Node.js 22.16 atau lebih baru (`engines`), server dijalankan dengan Node 26. pnpm 12 lewat `corepack`. Database memakai `node:sqlite` bawaan Node, tanpa modul native.
- **TypeScript.** 5.9, `strict`, ditambah `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, dan `verbatimModuleSyntax` (`tsconfig.base.json`). Web memakai Next.js 16, React 19, Tailwind v4, shadcn/ui.
- **Tes dan mutu.** Vitest (coverage minimal 80% di `packages/core`), ESLint, Prettier, dan Playwright untuk e2e. CI (`.github/workflows/ci.yml`) menjalankan format check, typecheck, lint, test, build, lalu e2e.

Perintah dari `package.json` root:

| Perintah | Fungsi |
|---|---|
| `pnpm install` | pasang dependency |
| `pnpm demo` | web dev dengan simulator dan data demo, `http://localhost:3000` |
| `pnpm dev` | web dev server, `DRIVER` dari `apps/web/.env` |
| `pnpm check` | typecheck, lint, dan build semua paket |
| `pnpm test` | semua tes unit dan integrasi |
| `pnpm e2e` | Playwright terhadap build production |
| `pnpm format:check` | cek format Prettier |
| `pnpm s7:probe -- --host <IP>` | baca Merker dari PLC (hanya baca) |

## 7. Data

SQLite satu file, default `data/loker.db` (override `LOKER_DB_PATH`, folder `data/` tidak masuk git). Migrasi bersifat append-only di `packages/core/src/migrations.ts`: indeks i menaikkan `PRAGMA user_version` dari i ke i+1, dijalankan otomatis saat `openDatabase`.

| Tabel | Isi |
|---|---|
| `users`, `sessions`, `password_resets` | akun, sesi login, tautan lupa password |
| `lockers` | enam loker: status, status pintu (`door`, `last_door`), waktu buka dan tutup, slot PLC |
| `assignments` | siapa memegang loker mana, tahap (`depositing`, `stored`, `retrieving`), status aktif atau dilepas |
| `commands` | antrean perintah buka ke PLC dan hasilnya |
| `events`, `audit_log` | kejadian pintu dan catatan audit |
| `rate_limits` | penghitung batas laju |
| `plc_status` | heartbeat, pemilik lease, info koneksi PLC |
| `plc_settings`, `app_settings` | pengaturan PLC dan kontak Bantuan HMI |
| `io_requests`, `alert_state`, `plc_clients` | permintaan alat uji, status alert, riwayat lama (`plc_clients` tidak dipakai lagi) |

**Backup.** PLC runtime menyalin database (`VACUUM INTO` lewat `backupTo`) tiap hari pukul 02:00 ke `BACKUP_DIR` (`loker-YYYYMMDD-HHmm.db`, simpan `BACKUP_KEEP` = 14). Deploy juga membuat snapshot `pre-deploy-*.db`.

**Konfigurasi.** Urutan prioritas untuk pengaturan PLC (`DRIVER`, `S7_*`, `POLL_MS`, dan seterusnya) dan batas peringatan pintu (`DOOR_OPEN_WARN_S`, `DOOR_CLEAR_HOLD_S`): nilai di tabel `plc_settings` (diubah dari halaman Sistem), lalu variabel lingkungan (`apps/web/.env`, contoh di `.env.example`), lalu nilai bawaan. Nilai di luar rentang dianggap kosong. Rahasia (`ADMIN_PASSWORD`, `SMTP_*`) hanya lewat environment. Di production, web menolak start bila `ADMIN_PASSWORD` masih berisi contoh.

## 8. Deploy dan operasi

Detail dan diagram ada di [flowchart.md](flowchart.md) bagian 8 dan 9, serta dokumen `deploy-*.md`.

- **pm2 (jalur utama di Windows).** Proses `loker-web` dikelola pm2 dari `deploy/pm2/ecosystem.config.cjs` (satu instance, restart otomatis dengan backoff, `max_memory_restart` 700 MB). Aplikasi selalu berjalan dari junction `C:\loker-app\current`.
- **Deploy.** `deploy-remote.ps1` (dari PC dev lewat SSH) atau `deploy-here.cmd` menjalankan `deploy.ps1` lewat task `Loker Deploy`: git fetch, build rilis baru di folder sendiri, snapshot database, pindah `current`, `pm2 startOrReload`, health check `/login` dan `/api/hmi/lockers`. Bila gagal, rilis sebelumnya dipulihkan otomatis. Tiga rilis disimpan. `rollback.ps1` kembali ke rilis lain dan opsional memulihkan snapshot.
- **Boot dan pemulihan.** Task **Loker Server** (saat startup, tanpa login) menjalankan `keep-server-alive.ps1`, yang memeriksa health dan menyalakan pm2 bila perlu. Task **Loker HMI** menjaga layar HMI. Service `Cloudflared` diatur Automatic (Delayed) dengan restart otomatis, ditambah task **Loker Cloudflared Guard** tiap 2 menit.
- **Cloudflare Tunnel.** Domain publik `simas-loker.web.id` mengarah ke `http://localhost:3000` lewat cloudflared. Di belakang tunnel diset `PUBLIC_BASE_URL=https://...` dan `TRUST_PROXY=true`.
- **Rute Linux.** `deploy/linux` (`first-run.sh`, `deploy.sh`, `rollback.sh`) memakai pm2 dan struktur rilis yang sama dengan symlink `current`. Lihat [deploy-pm2.md](deploy-pm2.md).
- **Alternatif Windows.** Service WinSW (`deploy/windows/install.ps1`) masih ada di repo, tetapi server saat ini memakai pm2.

## 9. Keamanan

- **Auth.** Password scrypt, cookie sesi `httpOnly`, validasi sesi ke database di tiap Server Action dan route handler. Peran `user` dan `admin`. Halaman Kelola dan Sistem serta perintah Buka dan Lepas hanya untuk admin. Admin terakhir tidak bisa diturunkan atau dinonaktifkan.
- **Validasi.** Input API divalidasi dengan zod. Body scan dibatasi 1 KB dan key tak dikenal ditolak. Query database memakai parameter.
- **API HMI publik.** `/hmi` dan `/api/hmi/*` sengaja tanpa login. Pengaman utamanya barcode itu sendiri, ditambah rate limit untuk IP publik dan jawaban umum "Barcode tidak dikenal". Respons tidak pernah memuat email, barcode, atau nama lengkap. Karena barcode statis bisa difoto, situs sebaiknya tidak dibuka ke internet bila tidak perlu.
- **Secret.** `.env` tidak masuk git (`.gitignore`), token Cloudflare tidak ada di repo, `ADMIN_PASSWORD` contoh ditolak di production.
- **PLC.** S7 PUT/GET tidak punya autentikasi. Jaringan PLC harus terpisah dan hanya PC loker-nx yang boleh menjangkau port 102.
- **Audit.** Aksi penting (scan, buka, lepas, ubah pengaturan, reset password) masuk tabel `audit_log`.

## 10. Batasan dan yang belum terbukti

- Program SCL di `docs/plc/` belum pernah dikompilasi di TIA Portal.
- Pada PLC asli baru pembacaan `MB20` dan `MB21` yang terbukti (hanya baca). Pulsa perintah dari loker-nx dan efeknya pada latch `M21.x` serta lampu belum terverifikasi.
- Hubungan `QB1` dengan lampu fisik belum dipahami. loker-nx hanya memakai `M21.x`.
- Tanpa sinyal heartbeat tambahan, CPU mode STOP tidak terbedakan dari RUN.
- Waktu boot di PC kiosk setelah perbaikan belum diukur lewat reboot sungguhan. Scanner USB, layar sentuh 7 inci, dan perilaku solenoid saat listrik padam belum diuji.
- Hanya satu instance dan satu PLC. Tidak ada rencana skala horizontal.
