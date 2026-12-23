# Cara Kerja Kode: Logika dan Alur (SIMAS LOKER)

Dokumen untuk developer. Isinya cara aplikasi Node.js ini bekerja dari sisi kode: boot proses,
alur request, state machine, loop PLC, dan realtime UI. Rujukan memakai nama berkas dan fungsi,
bukan nomor baris. Penjelasan non-teknis ada di [ringkasan-untuk-klien.md](ringkasan-untuk-klien.md),
teori sistem di [cara-kerja.md](cara-kerja.md).

Status protokol: S7 (bit Merker, PUT/GET).

---

## 1. Peta modul & arah dependensi

```
packages/contracts   zod schemas + tipe (user ↔ PLC ↔ web)        tanpa dependensi internal
packages/mailer      pengiriman email (nodemailer)                tanpa dependensi internal
packages/core        SEMUA logika domain + SQLite (node:sqlite)   bergantung: contracts
packages/drivers     interface LockerDriver + S7Driver + SimulatedDriver
                                                                  bergantung: contracts saja
packages/plc-runtime loop PLC, driver manager, alerts, backup     ── nodes7 (S7 PUT/GET)
                                                                  bergantung: contracts, core, drivers, mailer
apps/web             Next.js: halaman, API routes, SSE;          bergantung: contracts, core, mailer, plc-runtime
                     custom server server.mjs (IP klien utk rate limit),
                     memulai plc-runtime IN-PROCESS
```

Bukan satu rantai: `drivers` tidak tahu `core`, dan web tidak mengimpor `drivers` langsung.
Aplikasi `apps/hmi-vb` (VB.NET) bukan paket Node.js; ia hanya klien HTTP ke `/api/hmi/*`.

Aturan arsitekturnya:

- **`@loker/core` tidak tahu soal PLC, HTTP, atau email.** Fungsi domain
  (`scanBarcode`, `applyDoorStates`, `requestAdminUnlock`, ...) hanya menerima
  `Database` dan `now: Date`, jadi bisa diuji tanpa perangkat keras atau server.
- **Web dan PLC runtime berkomunikasi lewat database, bukan RPC.** Web menulis baris
  `commands` (status `pending`); loop PLC mem-poll database, mengeksekusi, lalu
  memperbarui statusnya. Antrean database ini disengaja: proses bisa di-restart tanpa
  kehilangan perintah, dan jelas perintah mana yang tidak sempat dijalankan.
- **Hasil selalu `Result<T>`** (`ok(...)` atau `fail(code, message)`, di `core/result.ts`),
  bukan exception. Penolakan (barcode salah, loker penuh, PLC offline) jadi eksplisit dan
  bentuknya sama di core, API, dan HMI.

Satu proses Node.js menjalankan semuanya: halaman web, API, SSE, dan PLC loop.
`pnpm demo` = proses yang sama dengan driver `simulated`.

---

## 2. Boot sequence (apa yang terjadi saat proses start)

```
node server.mjs / next dev
  └─ Next.js panggil instrumentation.ts → register()          (apps/web/instrumentation.ts)
       ├─ guard: hanya runtime nodejs, lewati `next build`
       ├─ stopPlcRuntimeOnSignal()   → SIGINT/SIGTERM: stop runtime maks 5s, lalu exit
       └─ startPlcRuntimeOnce()      → singleton di globalThis (lib/server/plc-runtime.ts)
            └─ startPlcRuntime({ db, config, mailer })          (plc-runtime/runtime.ts)
                 1. baca config: .env ditimpa plc_settings dari DB (effectivePlcConfig)
                 2. buat driver (S7Driver untuk DRIVER=s7, SimulatedDriver untuk simulated)
                 3. S7: muat peta loker DULU, baru start polling (jendela loop melihat
                    kondisi PLC, bukan "belum ada exchange")
                 4. createPlcLoop(...) + loop.start() → resolve setelah tick pertama
                 5. startBackupScheduler (backup 02:00) + alerter email PLC offline
```

Detail yang penting:

- **Singleton per proses**: slot `globalThis.__lokerPlcRuntime` bertahan terhadap
  re-evaluasi modul saat HMR `next dev`, jadi satu proses tidak pernah punya dua koneksi S7.
- **Pembukaan database** (`openDatabase` di `core/database.ts`) menjalankan tiga hal
  terpisah, berurutan, setiap kali proses start: `migrate` (migrasi skema bernomor di
  `core/migrations.ts`, termasuk penamaan ulang label menjadi LOKER-01..06),
  `backfillBarcodes` (memberi barcode ke pengguna lama yang belum punya, `core/barcode.ts`),
  lalu `trimLockersOverCap` (merapikan loker yang melebihi batas 6, `core/trim-lockers.ts`;
  bukan migrasi bernomor karena membuat salinan cadangan dan memeriksa ulang tiap start).
- Gagal start runtime tidak menggagalkan web: error dicatat, web tetap serve,
  PLC tampil "tidak terbaca" di halaman Sistem.
- Saat berhenti rapi: loop menulis ulang bit perintah ke 0 dan menutup koneksi S7
  (`runtime.ts` stop sequence: backups → loop.stop → drivers.close → s7.stop → drain).

---

## 3. Alur scan Simpan/Ambil

Ini jalur inti, dengan dua pintu masuk ke aturan yang sama. HMI web memakai server
action `hmiScanAction` (`lib/actions/hmi-actions.ts`). Klien VB memakai
`POST /api/hmi/scan` (`handleHmiScan` di `lib/server/hmi-routes.ts`). Keduanya memanggil
`hmiScan()` (`lib/server/hmi-scan.ts`) lalu **`scanBarcode()`** (`core/scan.ts`), semuanya
dalam **satu transaksi SQLite `BEGIN IMMEDIATE`**. Dua orang yang scan bersamaan tidak
mungkin dapat loker yang sama.

```
POST /api/hmi/scan { code, intent, lockerId? }        (app/api/hmi/scan/route.ts)
  │  rate limit per IP (30 scan/menit) di lapisan web, hanya untuk IP publik
  ▼
scanBarcode(db, code, intent, lockerId, now)          (core/scan.ts, transaction)
  ├─ 1. hitRateLimit key "scan-code:<barcode>" (10/menit per barcode)
  ├─ 2. findUserByBarcode → tidak ada / akun nonaktif
  │       → audit scan_denied + fail("not_found", "Barcode tidak dikenal")
  ├─ 3. getPlcStatus(db, now).online?  (heartbeat ≤ 5 detik DAN plc_online = 1)
  │       tidak → fail("device_offline"), tidak ada loker ditetapkan
  │       karena pintunya tidak bisa dibuka. Berlaku untuk store dan
  │       retrieve, sebelum loker dipilih. Tidak menulis audit
  │       (HMI yang polling tidak boleh membanjiri audit log)
  ├─ 4. active = getActiveAssignment(user)
  │
  ├─ intent = "store":
  │    ├─ belum punya loker → assignFreeLocker()
  │    │     SELECT loker bebas: status='available' AND door<>'open'
  │    │       AND tidak ada assignment active
  │    │     ├─ 0 loker → fail conflict "Semua loker sedang dipakai"
  │    │     └─ pilih acak (randomInt) / lockerId dicek ulang
  │    │         → assign(): INSERT assignments phase='depositing',
  │    │           UPDATE lockers='assigned', enqueueUnlock(), audit
  │    ├─ sudah 'depositing'  → openAgain('reopen'), scan ulang saat
  │    │     pintu macet membuka pintu lagi
  │    └─ 'stored'/'retrieving' → conflict "Kamu sudah menyimpan..."
  │
  └─ intent = "retrieve":
       ├─ tidak punya loker → fail "Kamu belum menyimpan barang"
       ├─ phase ≠ 'retrieving' → UPDATE phase='retrieving'
       │    (catatan: scan Ambil saat 'depositing' diperlakukan sebagai Ambil)
       └─ openAgain('retrieve'), loker yang sama dibuka
  ▼
200 { ok, action: assign|reopen|retrieve, lockerLabel, firstName, instruction }
```

HMI menampilkan hasilnya, lalu kembali ke Home sendiri (15 detik tanpa scan, 8 detik di
layar hasil).

**Definisi "online" untuk scan.** `online` berarti baris `plc_status` segar (heartbeat
kurang dari 5 detik) dan `plc_online = 1`. Ini mencakup tautan S7 putus, sinyal heartbeat
tambahan yang berhenti (bila dipasang), dan loop yang mati. Scan juga ditolak tepat setelah
start sebelum koneksi PLC pertama berhasil, saat status belum ada, dan saat barisnya basi.
Driver simulator selalu online. Buka/Lepas dari admin dan alat uji I/O tidak memakai aturan
ini. Heartbeat tiap tick menulis status tick sebelumnya, jadi perubahan status PLC baru
terlihat oleh scan dalam satu tick (sekitar 200 ms).

---

## 4. Mesin status: assignment + sensor pintu

Ada dua state machine yang bekerja bersama.

### a. Phase assignment (`assignments.phase`)

```
        scan store               door open→closed            scan retrieve
 (none) ────────► depositing ────────────────────► stored ─────────────────► retrieving
                        ▲                              ▲                          │
                        │ scan store ulang (reopen)    │                          │ door open→closed
                        └──────────────────────────────┘                          ▼
                                                                    assignment status='released'
                                                                    lockers status='available'
```

Transisi **hanya** terjadi lewat kode, dua sumbernya:

| Pemicu | Fungsi | Efek |
|---|---|---|
| Scan (bagian 3) | `assign` / `openAgain` di `core/scan.ts` | masuk `depositing` / `retrieving` |
| Sensor pintu open→closed | `onDoorClosed` di `core/door-close.ts` | `depositing→stored` ATAU `retrieving→released` |

`onDoorClosed` sengaja konservatif:

- Dipanggil hanya dari `applyDoorStates` **dalam transaksi yang sama** dengan update baris
  pintu dan event, jadi status DB dan kejadian pintu selalu satu paket.
- Penutupan pada phase lain (mis. `stored`) atau pada loker bebas = **tidak ada efek**
  (`door-close.ts`).
- Pembanding adalah **keadaan stabil terakhir yang diketahui** (`lockers.last_door`),
  bukan kolom `door`, yang menjadi `'unknown'` saat PLC offline (`plc-status.ts`).
  Pintu yang kembali dari `'unknown'` dengan keadaan sama tidak menulis event; pintu
  yang berubah selama putus menulis satu event; terbuka sebelum putus dan tertutup
  sesudahnya menulis satu `door_closed` dan memindahkan tahap tepat sekali. Loker yang
  belum pernah terbaca tidak punya keadaan terakhir: event dicatat, tahap tidak pindah.
  Ini yang membuat reboot atau putus koneksi PLC tidak memicu event atau pelepasan palsu.
- Pantulan saklar disaring lebih awal, di driver S7 (`door-debounce.ts`, `S7_DOOR_DEBOUNCE_MS`,
  default 500 ms): `readState()` hanya mengembalikan keadaan yang sudah stabil. Bacaan
  pertama setelah menyambung langsung diterima.
- Saat `released`: `cancelPendingUnlocks` membatalkan perintah buka yang masih mengantre
  untuk loker itu (`door-close.ts`).

### b. Status command (`commands.status`)

```
enqueueUnlock (scan/admin)          PLC loop ambil            driver selesai
    'pending' ────────(TTL 15s)──────► 'sent' ────────► 'done' | 'failed'
        │                                    ▲
        └─ 'expired' bila loop tak mengambil  └─ markCommandSent = UPDATE guard:
           dalam COMMAND_TTL_MS (commands.ts)   pending→sent idempotent
```

- `enqueueUnlock` **dedup**: kalau sudah ada perintah `pending|sent` untuk loker yang
  sama, perintah lama dipakai ulang (`created: false`). Ketukan ganda membuka pintu
  sekali saja (`commands.ts`).
- `takePendingCommands` expire yang basi dulu, baru kirim daftar terlama-dulu; perintah
  kedaluwarsa **tidak pernah dieksekusi telat** (`commands.ts`).
- Crash mid-flight: perintah yang tertinggal `'sent'` saat proses mati ditutup `failed`
  di start berikutnya (`failInterruptedCommands`, `commands.ts`). Hasilnya tidak
  diketahui, tapi pembacaan pintu setelahnya menunjukkan keadaan sebenarnya.

---

## 5. Tick loop PLC (satu putaran tiap `POLL_MS`, default 200 ms)

`createPlcLoop` (`plc-runtime/loop.ts`). Tick tidak pernah overlap: kalau tick lama masih
jalan, panggilan `tick()` ikut promise yang sedang berlangsung (`inFlight`, `loop.ts`).

```
runTick()                                                (loop.ts)
 ├─ claim(): recordHeartbeat(db, ..., owner)             (core/plc-status.ts)
 │    ├─ true  → kita pemilik satu-satunya loop untuk DB ini
 │    └─ false → runtime lain masih hidup di DB yang sama
 │               → STANDBY total: tidak menyentuh pintu/command/info (loop.ts)
 ├─ needsReconcile? (tick pertama setelah start)
 │    failInterruptedCommands + baca ulang pintu         (loop.ts)
 ├─ driver = getDriver()  (driver manager reload driver bila config/roster berubah)
 ├─ syncDoors(driver):                                   (loop.ts)
 │    ├─ driver.readState() OK  → applyDoorStates(...)   ← titik masuk sensor pintu
 │    │     └─ perubahan pintu → events door_open/door_closed + onDoorClosed (bagian 4a)
 │    └─ gagal → pertama kali: markPlcOffline (semua pintu 'unknown', event plc_offline;
 │               `last_door` tetap, jadi pulih tanpa event palsu)
 │               transisi online↔offline saja yang menulis info/log (debounce)
 ├─ onPlcState → alerter email (offline > ALERT_AFTER_MS kirim 1x, pulih kirim 1x)
 ├─ runCommands(driver):                                 (loop.ts)
 │    takePendingCommands → per command:
 │      markCommandSent (guard idempotent) → driver.unlock(lockerId) → finishCommand
 │      driver.waitsForAck (S7) → dijalankan runBeside: promise di samping loop,
 │      supaya pulse 500 ms tidak memblokir tick berikutnya; loker sama tetap serial
 └─ runIoRequests():                                      (loop.ts)
      permintaan diagnostik admin (baca bit pintu / pulse satu slot dari halaman
      Sistem) dilayani terakhir, supaya commissioning tidak mendahului perintah user
```

Di luar loop: `runIoRequests` juga me-prune permintaan I/O lama (>10 menit) tiap 60 s,
dan `writeInfo` menyimpan identitas koneksi (endpoint, byte Merker, lockersLoaded,
error terakhir) ke `plc_status.info` untuk kartu Koneksi PLC. Ditulis hemat, tidak tiap
tick (`loop.ts`).

### Kepemilikan loop: satu runtime per database

`plc_status` (baris id=1) = kursi. `recordHeartbeat` hanya menulis kalau barisnya
milik sendiri, berlabel `"released"`, atau heartbeat > 5 detik basi
(`HEARTBEAT_STALE_MS`, `plc-status.ts`). Kegunaannya: dev server yang lupa dimatikan
tidak akan balapan dengan service `loker-web` di file DB yang sama. Yang kedua hanya
berdiri sambil mencatat log `another PLC runtime is active on this database, standing by`,
dan mengambil alih otomatis 5 detik setelah yang pertama diam. `stop()` rapi menulis
`released` agar pengganti bisa langsung claim.

Baris yang sama juga membawa `plc_online` (status tautan PLC menurut tick terakhir).
`getPlcStatus` menurunkan `online` (segar DAN plc_online) dan `loopRunning` (hanya segar).
`scanBarcode` memakai `online` (bagian 3, langkah 3): scan ditolak ≤ 5 detik setelah loop
mati, dan langsung saat tautan PLC putus, tanpa perlu koneksi apa pun ke web.
`loopRunning` masih dipakai untuk jalur Buka admin dan alat uji I/O.

---

## 6. Driver layer: interface dan protokol S7

`LockerDriver` (`drivers/types.ts`): `readState() → Result<DoorState[]>`,
`unlock(lockerId)`, `waitsForAck`, `close()`. Dua implementasi:

### SimulatedDriver (`drivers/simulated-driver.ts`)
`SimulatedDriver` sendiri hanya membuka pintu saat unlock; pintu tertutup bila dipanggil
`closeDoor`. `unlock` resolve seketika (`waitsForAck: false`). Di runtime, driver ini dibungkus
`AutoCloseSimulator` (`plc-runtime/sim-driver.ts`) yang menutup pintu sendiri setelah
`SIM_AUTO_CLOSE_MS` (bawaan 5000 ms; 0 = tidak menutup sendiri), sehingga demo/e2e
menampilkan siklus buka lalu tutup. Simulator selalu online.

### S7Driver (`drivers/s7-driver.ts`): protokol bit Merker

Peta (default, 1 loker n = bit n-1, slot s = bit s):

| Byte | Ditulis oleh | Isi |
|---|---|---|
| MB10 | aplikasi | bit perintah **simpan** per loker |
| MB11 | aplikasi | bit perintah **ambil** per loker |
| MB20 | PLC | bit pintu (0 = terbuka, 1 = tertutup) |
| MB21 | PLC | bit terisi (umpan balik saja; tidak menentukan simpan vs ambil) |

Logika pulse (`unlock` → `pulse`, `s7-driver.ts`):

```
unlock(lockerId, deadline, intent):
  bit mana?  dari intent, bukan MB21: take → MB11, store dan open → MB10
             (intent dibawa baris commands.intent; baris lama = open)
  sudah ada pulse untuk loker sama? → kembalikan promise-nya (dedup per loker)
  pulse(bit):
    write 1 → hold pulseMs (500) → write 0
    ├─ satu bit per tulis; bit lain di byte yang sama tidak tersentuh
    ├─ write 0 gagal? retry 3x → masih gagal: ERROR KERAS
    │    "command bit M10.x could NOT be cleared", tercatat di lastError,
    │    perintah baru untuk loker itu ditolak, tulis 0 dicoba lagi tiap exchange
    └─ unlock() settle saat bit kembali 0 (tidak ada ack dari PLC)
```

- **Pulse per loker berjalan paralel, per-bit serial** lewat map `pulses`
  (`s7-driver.ts`). Loop tidak menunggu: itu sebabnya `waitsForAck` dan
  `runBeside` ada di loop.
- `readState()` membaca MB20+MB21 dalam **satu request S7** lalu memecah ke bit per
  loker; kegagalan apa pun = hasil `io_error` → loop tandai PLC offline, backoff
  reconnect 1→2→4→8→10 s (di s7 link / `s7-client.ts`).
- Aman saat restart: semua 12 bit perintah dipaksa 0 saat connect ulang dan saat
  `close()` (`s7-driver.ts`).
- `outcomeOf` di loop menangani kasus abu-abu `io_error`: tulis mungkin sampai ke PLC,
  jadi loop memanggil `readState()` ulang. Bila pintu terbuka, command dianggap berhasil
  (`loop.ts`).
- S7 tidak pernah membuka port masuk; aplikasi selalu client aktif (PUT/GET, port 102).
  Tidak ada heartbeat protokol: CPU mode STOP tetap menjawab PUT/GET, kecuali sinyal
  heartbeat tambahan dipasang (di bawah).

### Sinyal umpan balik tambahan (opsional)

Nonaktif secara bawaan. Diatur lewat `S7_EXTRA_SIGNALS` (daftar JSON) atau halaman Sistem;
dibaca dalam request baca yang sama dengan MB20/MB21, tidak pernah ditulis, maksimal 16
sinyal (`drivers/extra-feedback.ts`). Empat jenis:

- `info`: hanya ditampilkan di halaman Sistem.
- `fault`: tiap perubahan dicatat sekali sebagai event `fault` (`plc-runtime/fault-events.ts`).
- `heartbeat` (maksimal satu, scope global): tak berubah selama `S7_HEARTBEAT_TIMEOUT_S`
  (bawaan 5) → `readState` gagal dengan "CPU not running / no heartbeat", jadi PLC offline
  dan scan ditolak.
- `done` (scope locker): bila dipasang, `unlock` menunggu tepi naik sinyal itu paling lama
  `S7_DONE_TIMEOUT_MS` (bawaan 3000), lalu mengembalikan error bila tidak datang.

---

## 7. Realtime: events tabel + SSE

**Tabel `events` adalah sumber kebenarannya**; ada satu sinyal in-memory tanpa data
(`core/change-bus.ts`: `notifyChange()` / `onChange()`) hanya untuk mempercepat. PLC loop
memanggil `notifyChange()` setelah menulis perubahan pintu, hasil perintah, atau status
PLC; tiap stream SSE di proses yang sama langsung menjalankan tick (digabung per
`setImmediate`) tanpa menunggu poll 500 ms. Poll tetap berjalan sebagai cadangan (dan
satu-satunya jalur lintas proses). Karena tick selalu membaca ulang database dan
kursor/key snapshot dijaga, sinyal ganda atau terlewat tidak pernah menampilkan status
salah atau render ganda. Driver S7 juga menjalankan satu tick loop segera saat
keadaan pintu yang stabil berubah (`onDoorChange` di `runtime.ts`), jadi jalur
PLC → browser tidak menunggu timer loop. Terukur dengan server S7 tiruan (poll 200 ms,
tanpa filter): median sekitar 0,1 detik, maksimum sekitar 0,22 detik.

```
loop/SSE boundary          tulis                        baca (tiap 500 ms per stream)
applyDoorStates   →  INSERT events (door_open/door_closed/plc_offline)
                           │
createEventStream (lib/server/sse.ts)
  ├─ cursor mulai: latestEventId (user) atau Last-Event-ID (admin boleh replay)
  ├─ tick SSE: buildSnapshot(db) → bila key berubah → event "snapshot"
  ├─ listEventsAfter(cursor)     → per baris baru → event "door" (payload diredam utk non-admin)
  ├─ ": ping" tiap 15 s (jaga proxy), retry: 3000
  └─ error SQLITE_BUSY sesekali → dicatat, tick berikutnya coba lagi (loop sedang tulis)
```

- Snapshot = proyeksi seluruh status loker + agregat untuk dashboard/HMI/monitor
  (`lib/server/snapshot.ts`); dibandingkan via key stabil (tanpa `generatedAt`) supaya
  tidak spam.
- Kuota stream in-process: 4 stream/klien, 100 total (`sse.ts`). Tiap stream
  polling SQLite, jadi dibatasi eksplisit.
- HMI web juga polling `/api/hmi/lockers` tiap 1 detik (`POLL_MS` di `hmi-flow.ts`) sebagai jalur terpisah dari SSE.

---

## 8. Auth, sesi, dan rate limit

- **Login** (`/login`): satu kolom "NIM atau email" + password. Isian yang
  mengandung `@` dibaca sebagai email, selain itu sebagai NIM (`loginRequestSchema`
  di `contracts/api.ts`). Daftar memakai email, NIM, atau keduanya; satu akun wajib punya
  salah satunya (kolom `users.email` boleh kosong, `users.nim` boleh kosong, dengan CHECK
  salah satu terisi). NIM: hanya angka, 5 sampai 20 digit (`NIM_MIN_LENGTH`,
  `NIM_MAX_LENGTH`), disimpan sebagai teks sehingga angka nol di depan tetap. Hash **scrypt** (`core/password.ts`),
  dibandingkan constant-time. Sesi = baris `sessions` + cookie HttpOnly.
  Masa berlaku sesi 7 hari (`SESSION_TTL_MS`). Logout menghapus sesi itu; ganti password
  menghapus sesi **lain** milik user (sesi yang sedang dipakai tetap); reset password dan
  penonaktifan akun menghapus **semua** sesi user.
- **Rate limit berbasis DB** (`core/rate-limit.ts`, tabel `rate_limits`): login per
  NIM atau email + IP (10 per 15 menit) dan per IP (30 per 15 menit); Operasi loker
  tidak dibatasi sama sekali. Perintah admin (Buka, Lepas, uji I/O) tanpa limit. Scan HMI per
  IP (30/menit, dicek web sebelum `scanBarcode`), per barcode (10/menit, di dalam
  `scanBarcode`, lewat opsi `skipRateLimit`) dan baca status HMI per IP (120/menit) hanya
  berlaku untuk IP klien publik (lewat Cloudflare Tunnel). IP loopback, LAN privat
  (10/8, 172.16/12, 192.168/16, fc00::/7) dan link-local bebas limit (`isLocalClientIp`).
  Yang dinilai adalah IP klien hasil `server.mjs`, bukan koneksi ke proses: request
  tunnel datang dari cloudflared di 127.0.0.1 tetapi membawa `CF-Connecting-IP` publik,
  jadi tetap dibatasi. Berbasis DB, jadi persist terhadap restart dan konsisten di
  semua jalur.
- **IP klien anti-spoof**: server produksi = `apps/web/server.mjs` (bukan `next start`),
  IP diambil dari socket. `X-Forwarded-For` hanya dipercaya dari loopback saat
  `TRUST_PROXY=true` (behind nginx/Cloudflare Tunnel), `CF-Connecting-IP` didahulukan.
- **Alur lupa password**: token sekali-pakai 30 menit (`core/password-resets.ts`) →
  email via `@loker/mailer` (nodemailer; mati anggun tanpa `SMTP_HOST`). Formulir ini
  hanya untuk email. Akun yang hanya punya NIM tidak punya alamat tujuan, jadi tidak ada
  yang dikirim (pesan balasan tetap netral); pengguna itu menghubungi admin. Admin bisa
  membuat password sementara yang tampil sekali saja, dan itu berlaku untuk akun NIM.
- **HMI publik by design**: `/hmi` + `/api/hmi/*` tanpa login/CSRF. Kuncinya
  barcode, rate limit, dan aturan jangan expose ke internet.

---

## 9. Data & konkurensi

Satu file SQLite (`data/loker.db`, mode WAL) dipakai web + loop + SSE:

- **Penulis**: request HTTP (scan, admin, auth) dan PLC loop (heartbeat, pintu,
  command, info). Pembaca berat: stream SSE.
- Transaksi: helper `transaction()` (`core/database.ts`) dengan `BEGIN IMMEDIATE` untuk
  jalur yang menulis/memilih resource bersama (scan, door states, take commands).
  Penulis berjalan satu per satu, tanpa lock aplikasi.
- Guard idempotensi dengan `UPDATE ... WHERE status=...` (`markCommandSent`,
  `finishCommand`): dua eksekusi paralel atas perintah yang sama tidak bisa keduanya
  berhasil.
- Setiap fungsi domain menerima jam dari pemanggil (`now`), jadi hasilnya deterministik di
  test dan tidak ada `new Date()` tersembunyi.
- Backup: `backupTo` (`core/database.ts`) membuat salinan konsisten dengan
  `VACUUM INTO`; `plc-runtime/backup.ts` menjadwalkannya tiap 02:00 ke `BACKUP_DIR` dan
  menyimpan `BACKUP_KEEP` terakhir (bawaan 14).

---

## 10. Diagram urutan end-to-end (Simpan, hardware asli)

```
HMI            web/API            core (DB)              PLC loop         S7Driver          PLC
 │ scan LK...   │                    │                      │                │               │
 ├──POST /api/hmi/scan─►│            │                      │                │               │
 │              │─scanBarcode(tx)──►│ rate limit, user,     │                │               │
 │              │                    │ PLC online? (HB≤5s)  │                │               │
 │              │                    │ INSERT assignments   │                │               │
 │              │                    │   phase=depositing   │                │               │
 │              │                    │ INSERT commands      │                │               │
 │              │                    │   status=pending     │                │               │
 │◄──200 {LOKER-02, "Taruh barangmu"}│                      │                │               │
 │              │                    │◄──tick: takePending──┤                │               │
 │              │                    │──markSent────────────┤──unlock(A02)──►│ read MB21:    │
 │              │                    │                      │                │  kosong→MB10  │
 │              │                    │                      │                │──write 1─────►│
 │              │                    │                      │                │  (hold 500ms) │ solenoid 2s
 │              │                    │                      │                │──write 0─────►│ pintu OPEN
 │              │                    │◄──finishCommand ok───┤◄─pulse done────│               │
 │              │                    │                      │ read MB20 → door 'open'        │◄─sensor
 │              │                    │◄──applyDoorStates────┤ (events door_open)              │
 │  (user menutup pintu)             │                      │ read MB20 → 'closed'           │◄─sensor
 │              │                    │◄──onDoorClosed───────┤ phase→'stored', audit door_stored
 │ SSE "door"/"snapshot" ───────────►│ HP Status: "tersimpan di LOKER-02"   │                │
```

Ambil sama, hanya intent-nya `retrieve` → `retrieving`, bit MB11, penutupan pintu berikutnya →
`released` + `available` + `cancelPendingUnlocks`.

---

## 11. Test & verifikasi

- **Unit** (`*.test.ts` berdampingan, vitest, coverage ≥ 80% via `nx run-many -t test`):
  seluruh core diuji dengan DB in-memory/fake + jam eksplisit; loop diuji dengan driver
  palsu dan `fake-s7-plc.test.ts` (server S7 tiruan) sampai `s7-integration.test.ts`.
- **E2E** (`apps/web-e2e`, Playwright Chromium): build web, jalankan alur kritis nyata
  (daftar → scan Simpan → pintu → Ambil) di atas simulator.
- **Probe read-only** untuk lapangan: `pnpm s7:probe -- --host <IP>` membaca keempat byte
  Merker tanpa pernah menulis, dengan petunjuk error per kode return S7.

## 12. Keputusan desain yang perlu dipahami sebelum mengubah kode

1. **Jangan memindahkan logika domain ke route handler.** Aturan scan hidup di
   `core/scan.ts`; route hanya HTTP ↔ `Result`. Menambah klien HMI baru tidak boleh
   mengulang aturan ini.
2. **Jangan await driver yang waitsForAck di dalam jalur tick.** Pulse 500 ms
   akan menunda poll pintu. Pakai pola `runBeside`.
3. **Transisi pintu hanya lewat `applyDoorStates`.** Menulis `lockers.door` langsung
   dari tempat lain akan merusak invariant "terbuka lalu tertutup = pindah tahap".
4. **`now` selalu parameter.** Menyelipkan `new Date()` di core merusak determinisme
   test.
5. **Perintah tidak pernah dieksekusi setelah kedaluwarsa.** Kalau TTL atau heartbeat
   diubah, pikirkan kasus restart service saat ada perintah antre.
6. Loop hanya boleh menulis status PLC saat **transisi** (online↔offline, error baru).
   Menulis tiap tick akan membanjiri SSE snapshot dan log.

---

## Tautan dokumen lanjutan

- Kontrak runtime formal: [runtime-contract.md](runtime-contract.md)
- Register PLC untuk programmer: [spesifikasi-s7-plc.md](spesifikasi-s7-plc.md), program [plc/](plc/)
- Operasional & commissioning: [operasional.md](operasional.md) · HMI & scanner: [hmi.md](hmi.md)
