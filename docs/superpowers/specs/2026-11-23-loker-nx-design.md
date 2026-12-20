Note (2026-12-19): the booking flow was replaced by the barcode scan flow; see git history.

Note (2026-12-19): the kiosk and the QR presence check were removed; see git history.

# loker-nx: Desain Sistem Loker IoT

Status: DRAFT, belum disetujui. Tanggal: 2026-11-23.
Pemilik: Dhimas. Pelanggan: proyek mahasiswa (nama dan kontak tidak dicatat di repo).
Catatan: arsitektur sudah diperbarui. Koneksi PLC kini berjalan di dalam proses web (`packages/plc-runtime`), jadi hanya ada satu proses. Kontrak yang berlaku ada di `2026-12-05-runtime-contract.md`.

## 1. Intent dan alasan

Pelanggan ingin sistem loker yang dikunci dan dibuka secara elektronik. Pengguna mendaftar lewat web, memakai loker, dan membukanya tanpa kunci fisik. Pintu digerakkan oleh PLC dengan solenoid. Satu monitor kecil di lokasi menampilkan status loker.

Proyek ini berumur pendek, dikerjakan oleh satu orang, dan harus bisa didemokan. Karena itu desain memilih paling sedikit komponen yang masih aman untuk pintu fisik.

## 2. Tujuan, bukan-tujuan, anti-tujuan

Tujuan:
- Pengguna mendaftar, login, memilih atau menerima loker, dan membukanya lewat web di HP.
- Admin mengelola loker dan pengguna, dan melihat audit log.
- Monitor di lokasi menampilkan status seluruh loker secara langsung.
- Seluruh sistem berjalan di satu PC di lokasi, tetap berfungsi tanpa internet.
- Seluruh sistem bisa dikembangkan dan didemokan tanpa PLC asli.

Bukan-tujuan:
- Multi-lokasi, multi-tenant, atau skala besar.
- Pembayaran, penagihan, atau integrasi pihak ketiga.
- Aplikasi mobile native.
- Ketersediaan tinggi (redundansi server).

Anti-tujuan (dianggap gagal walau secara teknis jalan):
- Ada jalur apa pun yang membuka pintu tanpa melewati pemeriksaan dan audit di server.
- Pintu terbuka atau terkunci permanen karena PC hang atau mati.
- Sistem tidak bisa didemokan karena menunggu perangkat keras.

## 3. Batasan

- Satu PC Windows sekaligus server, penghubung PLC, dan penampil monitor.
- Satu monitor kecil, hanya sebagai papan status.
- PLC berkomunikasi lewat Modbus. Jenis (TCP atau RTU) dan merek belum diketahui.
- SQLite sebagai database (proyek jangka pendek, satu mesin).
- Monorepo Nx. Web berasal dari starter `archmage-blackcorp-next-starter` (Next 16, React 19, Tailwind v4, shadcn, pnpm).
- Cara membuka loker belum final. Asumsi: lewat web.

## 4. Arsitektur

```
 PC (satu mesin, Windows)
 ┌──────────────────────────────────────────────────────────┐
 │  Kiosk (Flutter Windows) ──SSE + QR──────┐               │
 │                                          ▼               │
 │  HP user ──(Wi-Fi lokasi)──────────► Next.js (fullstack) │
 │                                      UI + API + auth     │
 │                                      PLC runtime         │
 │                                        │         │       │
 │                                        ▼         │       │
 │                                  SQLite (WAL)    │       │
 │                                                  │ Modbus│
 └──────────────────────────────────────────────────┼───────┘
                                                    ▼
                                                PLC ──► solenoid + sensor pintu
```

### Prinsip

1. Next.js adalah satu-satunya otak. Otorisasi, validasi, dan audit hanya ada di sana.
2. PLC runtime adalah penerjemah. Ia tidak tahu user atau booking.
3. Kiosk hanya membaca status dan mengambil QR. Tidak ada endpoint yang mengubah data untuk kiosk.
4. PLC memegang logika pintu: durasi solenoid (timer di program PLC), interlock, dan status fisik.
5. Database adalah satu-satunya bus antara bagian web dan PLC runtime.

### Komponen

| Komponen | Teknologi | Tugas |
|---|---|---|
| `apps/web` | Next.js | UI pengguna dan admin, API, auth, SSE, dan menjalankan PLC runtime |
| `packages/plc-runtime` | Node, `modbus-serial` | Ambil `commands`, tulis ke PLC, baca status, tulis `events` |
| `apps/kiosk` | Flutter (target Windows) | Layar penuh di monitor lokasi: daftar loker tersedia dan QR dinamis |
| `packages/contracts` | zod | Skema API, tipe, definisi perintah dan event |
| `packages/drivers` | TypeScript | `LockerDriver`, `ModbusDriver`, `SimulatedDriver` |
| `packages/core` | TypeScript, `node:sqlite` | Skema, migrasi, dan seluruh logika domain yang dipakai web dan PLC runtime |

### Alur membuka loker

1. Pengguna memindai QR dinamis di layar kiosk, login bila belum, lalu menekan Buka di dashboard (lihat "Alur QR").
2. Next memeriksa: sesi valid, bukti kehadiran (cookie dari scan QR) masih berlaku, loker milik pengguna, masih dalam masa pakai, rate limit.
3. Next menulis baris `commands` (status `pending`, `id` unik) dan baris audit dalam satu transaksi.
4. PLC runtime mengambil perintah itu, menulis coil Modbus untuk loker tersebut, dan mengubah status menjadi `sent`.
5. PLC menyalakan solenoid selama waktu yang diatur di programnya.
6. PLC runtime membaca sensor pintu, menulis `events`, dan menutup perintah (`done` atau `failed`).
7. Next mendorong hasil lewat SSE ke HP pengguna dan ke kiosk.

### Alur QR

Diputuskan 2026-12-05: QR dinamis di layar kiosk, dipindai HP pengguna. Tanpa scanner atau kamera tambahan, satu QR untuk semua loker, dan foto QR lama tidak bisa dipakai.

1. Kiosk meminta `GET /api/kiosk/qr` (token kiosk dari environment) tiap 20 detik. Server menjawab URL `http://{host}/scan?t={token}`. Token berisi `kioskId` dan waktu kedaluwarsa 45 detik, ditandatangani HMAC-SHA256 dengan rahasia server.
2. Kiosk menampilkan QR itu bersama daftar loker tersedia (`GET /api/kiosk/lockers` + SSE) dan nama Wi-Fi lokasi.
3. HP memindai QR dan membuka `/scan`. Server memverifikasi tanda tangan dan masa berlaku, lalu memasang cookie `presence` (httpOnly, ditandatangani, berlaku 10 menit) dan mengalihkan ke `/app/dashboard`, atau ke `/login` dulu bila belum login.
4. Dashboard: bila belum punya loker, pengguna memilih loker tersedia dan menekan Pakai. Bila sudah punya, tombol Buka.
5. `POST /api/lockers/{id}/unlock` ditolak bila cookie `presence` tidak ada atau kedaluwarsa. Pengguna diminta memindai QR lagi.

Token QR bukan alat otorisasi. Ia hanya membuktikan pengguna berada di depan kiosk dalam beberapa menit terakhir. Otorisasi tetap dari sesi login dan kepemilikan loker.

### Komunikasi web dan PLC runtime

Lewat SQLite. PLC loop melakukan polling `commands` tiap sekitar 200 ms dan menulis `events`. Next membaca `events` baru untuk SSE. Latensi 200 sampai 400 ms dapat diterima untuk membuka pintu. Keuntungan: perintah yang sudah tercatat tidak hilang bila proses restart, dan hanya satu PLC loop per database yang boleh berjalan.

Pakai mode WAL dan `busy_timeout`. Transaksi pendek.

## 5. Model data (garis besar)

- `users`: id, email, password_hash, role (`user`, `admin`), created_at.
- `lockers`: id, label, plc_address (peta coil dan input), status.
- `assignments`: id, locker_id, user_id, starts_at, ends_at, status.
- `commands`: id, type (`unlock`), locker_id, requested_by, status (`pending`, `sent`, `done`, `failed`, `expired`), error, created_at, expires_at.
- `events`: id (autoincrement, dipakai sebagai kursor SSE), locker_id, kind (`door_open`, `door_closed`, `fault`, `plc_offline`), payload, created_at.
- `audit_log`: id, actor, action, locker_id, result, created_at.

## 6. Keamanan

- Web hanya dilayani di jaringan lokal (Wi-Fi lokasi). Kehadiran fisik terbukti dengan keberadaan di jaringan itu. Tidak ada tunnel pada versi pertama.
- QR kiosk hanya bukti kehadiran: berumur 45 detik, ditandatangani HMAC, dan rahasianya hanya ada di server. Otorisasi tetap berasal dari sesi login.
- Password di-hash (argon2 atau bcrypt), rate limit pada login, registrasi, dan buka.
- Endpoint admin hanya untuk role `admin`. Kiosk memakai token sendiri yang hanya bisa membaca status dan mengambil QR.
- PLC berada di jaringan atau NIC terpisah dan hanya dijangkau PC loker-nx.
- Setiap perintah dan hasilnya tercatat di `audit_log`.
- Tidak ada rahasia di repo. Konfigurasi lewat environment variable.

## 7. Ketahanan dan keselamatan

- Timer solenoid ada di program PLC, bukan di software.
- Perintah punya `id` (idempoten) dan `expires_at`. Perintah kedaluwarsa tidak dieksekusi belakangan.
- Setelah reboot, PLC runtime membaca status fisik dari PLC dan menjadikannya sumber kebenaran.
- Bila PLC loop berhenti, perintah menumpuk lalu kedaluwarsa. Web menampilkan "perangkat offline".
- Proses berjalan sebagai Windows service dengan auto-restart (WinSW atau NSSM). Restart otomatis Windows Update dimatikan pada jam operasional. UPS disarankan. Jam sistem disinkronkan (NTP).
- Perilaku saat listrik atau PC mati ditentukan di sisi PLC dan perangkat keras: fail-secure atau fail-safe, dan pelepas darurat manual. Ini keputusan pelanggan, harus ditanyakan.
- Backup: salin SQLite lewat `.backup` setiap malam ke folder lain.

## 8. Pendekatan yang dipertimbangkan

1. **Next.js fullstack tanpa proses terpisah.** Paling sederhana. Koneksi PLC hidup di proses yang bisa restart dan hot reload. Awalnya ditolak karena risiko untuk pintu fisik; kini dipakai, dengan PLC runtime yang dijalankan sekali per proses (guard terhadap hot reload) dan satu PLC loop per database.
2. **Next.js + NestJS + MQTT + MCU.** Lebih "standar IoT", tapi menambah backend, broker, dan firmware tanpa kebutuhan jelas karena PLC sudah menggerakkan solenoid. Ditolak (YAGNI). MCU dan MQTT bisa ditambahkan nanti sebagai driver baru.
3. **Next.js + proses Node terpisah untuk PLC dengan SQLite sebagai bus.** Pilihan awal: satu codebase, satu database, dua proses. Diganti oleh pendekatan 1 supaya hanya ada satu proses dan satu service.

Pilihan kiosk:
- Flutter dengan target Windows: dipilih (keputusan Dhimas, 2026-12-05). Kiosk tidak bicara Modbus, jadi kelemahan library Modbus di Flutter tidak berpengaruh. Lingkupnya daftar loker dan QR.
- Browser fullscreen: cadangan bila build Windows bermasalah. API yang sama dipakai.

## 9. Keputusan yang saya ambil (bukan kesepakatan)

- `node:sqlite` bawaan Node dengan SQL tertulis di `packages/core`, bukan ORM. Diganti dari rencana awal Drizzle + better-sqlite3 pada 2026-12-05 karena better-sqlite3 tidak punya prebuilt untuk Node terbaru di Windows dan gagal dikompilasi; `node:sqlite` tidak butuh native build di PC lokasi.
- PLC runtime di Node, supaya satu bahasa dengan web dan memakai `modbus-serial`.
- Polling DB 200 ms sebagai bus, bukan HTTP atau antrean pesan.
- Pemesanan loker oleh pengguna dari daftar kosong, dengan override admin.
- Tanpa akses internet pada versi pertama.

## 10. Pertanyaan untuk pelanggan

1. Merek dan model PLC, jumlah I/O, dan Modbus TCP atau RTU (RS485)?
2. Jumlah loker dan jumlah unit kontrol?
3. Loker untuk titip harian, sewa berhari-hari, atau paket kurir? Siapa yang menetapkan loker?
4. Apakah registrasi harus bisa dari luar lokasi?
5. Apakah "desktop native" wajib, dan kenapa?
6. Perilaku solenoid saat listrik mati, dan apakah ada pelepas darurat?
7. OS dan spesifikasi PC, serta jaringan Wi-Fi lokasi yang akan dipakai pengguna?
8. Siapa yang memprogram PLC dan peta register (coil, input, register) disepakati bersama?

## 11. Diserahkan ke pembangun

- Peta register Modbus final setelah PLC diketahui.
- Detail UI web dan papan status (ikuti token dan konvensi starter).
- Library QR di kiosk. Hashing diputuskan: scrypt dari `node:crypto` (tanpa native addon, tanpa batas 72 byte bcrypt).
- Detail layanan Windows dan kiosk lockdown.

## 12. Struktur monorepo

```
apps/web        Next.js fullstack + SQLite, menjalankan PLC runtime
apps/kiosk      Flutter (Windows), daftar loker + QR
packages/contracts
packages/drivers
packages/plc-runtime
docs/superpowers/{specs,plans}
```
