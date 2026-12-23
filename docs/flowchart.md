# Flowchart sistem SIMAS LOKER

Dokumen ini menggambar cara kerja sistem dari ringkas ke rinci. Semua diagram dicocokkan dengan kode saat ini (`packages/core`, `packages/drivers`, `packages/plc-runtime`, `apps/web`, `apps/hmi-vb`, dan skrip di `deploy/`). Diagram memakai Mermaid, jadi tampil langsung di GitHub dan di editor yang mendukungnya.

Penjelasan dengan kata-kata ada di [cara-kerja.md](cara-kerja.md), detail kode di [cara-kerja-kode.md](cara-kerja-kode.md), kontrak PLC di [spesifikasi-s7-plc.md](spesifikasi-s7-plc.md).

Istilah singkat: **Simpan** dan **Ambil** adalah dua jenis scan di layar HMI. **M10** adalah byte Merker perintah simpan, **M11** perintah ambil, **MB20** status pintu, **MB21** status terisi. Satu loker adalah satu bit di tiap byte (loker n memakai bit n-1).

## 1. Gambaran besar

Satu PC di lokasi menjalankan satu proses `loker-web` yang berisi halaman web, API, dan PLC runtime. PLC runtime menyambung keluar ke PLC Siemens lewat S7. Data hidup di satu file SQLite. Layar HMI dan browser HP/admin hanya klien HTTP.

```mermaid
flowchart TB
    U["Pengguna<br/>barcode LK..."] --> SC["Scanner USB<br/>(mengetik kode)"]
    SC --> HMI["HMI<br/>web /hmi atau LokerHmi.exe VB"]
    BR["Browser HP / admin"] -->|"jaringan lokal"| PC
    BR -->|"internet"| CF["Cloudflare Tunnel<br/>cloudflared"]
    CF -->|"localhost:3000"| PC
    HMI -->|"HTTP JSON /api/hmi/*"| PC
    subgraph PC["PC lokasi: satu proses loker-web"]
        WEB["Web Next.js + API + SSE"]
        RT["PLC runtime<br/>(S7 client)"]
        DB[("SQLite<br/>data/loker.db")]
        WEB <--> DB
        RT <--> DB
    end
    PC -->|"S7 PUT/GET port 102, bit Merker"| PLC["PLC Siemens S7-1200"]
    PLC --> IO["6 loker:<br/>solenoid, sensor pintu, lampu"]
    PC -.->|"SMTP"| MAIL["Email:<br/>lupa password, alert PLC"]
```

Catatan:
- Web dan PLC runtime tidak saling memanggil. Mereka bertukar data lewat tabel SQLite (`commands`, `lockers`, `plc_status`).
- Email dipakai untuk tautan lupa password (dari web) dan alert PLC offline (dari PLC runtime). Tanpa `SMTP_HOST`, email mati dan sistem tetap jalan.
- Tanpa Cloudflare Tunnel, sistem tetap berfungsi penuh di jaringan lokal.

## 2. Alur Simpan

Pengguna memilih Simpan di HMI lalu scan barcode. Server memilih satu loker kosong secara acak, mencatatnya milik pengguna (tahap menyimpan), dan meminta PLC membuka pintunya. Setelah pintu terbuka lalu tertutup, loker menjadi tersimpan.

```mermaid
sequenceDiagram
    autonumber
    actor P as Pengguna
    participant H as HMI
    participant A as loker-web (API)
    participant D as SQLite
    participant R as PLC runtime
    participant L as PLC dan loker

    P->>H: tekan Simpan, scan barcode
    H->>A: POST /api/hmi/scan (code, intent store)
    A->>D: satu transaksi: cek barcode dan PLC online
    A->>D: pilih loker kosong acak, buat assignment menyimpan
    A->>D: antre command unlock (intent store)
    A-->>H: label loker, nama depan, instruksi
    H-->>P: Taruh barangmu, lalu tutup pintu
    R->>D: ambil command pending (tiap 200 ms)
    R->>L: pulse bit M10 selama 500 ms
    L-->>L: solenoid membuka pintu
    R->>L: baca MB20, pintu terbaca terbuka
    P->>L: menaruh barang, menutup pintu
    R->>L: baca MB20, pintu terbaca tertutup
    R->>D: applyDoorStates, event door_closed
    D-->>D: assignment menjadi tersimpan, loker tetap terpakai
```

Catatan:
- Kalau scan Simpan diulang saat tahap menyimpan (pintu macet), loker yang sama dibuka lagi (`reopen`).
- Pengguna tidak memilih loker. Kolom `lockerId` di API hanya diterima untuk klien lama.
- Perubahan sampai ke layar lewat polling HMI tiap 1 detik dan SSE untuk halaman web.

## 3. Alur Ambil

Pengguna memilih Ambil lalu scan barcode yang sama. Loker miliknya dibuka dengan bit ambil (M11). Setelah pintu terbuka lalu tertutup, loker dilepas dan kembali tersedia.

```mermaid
sequenceDiagram
    autonumber
    actor P as Pengguna
    participant H as HMI
    participant A as loker-web (API)
    participant D as SQLite
    participant R as PLC runtime
    participant L as PLC dan loker

    P->>H: tekan Ambil, scan barcode
    H->>A: POST /api/hmi/scan (code, intent retrieve)
    A->>D: cek barcode, PLC online, cari assignment aktif
    A->>D: tahap menjadi mengambil
    A->>D: antre command unlock (intent take)
    A-->>H: label loker, nama depan, instruksi
    H-->>P: Ambil barangmu, lalu tutup pintu
    R->>L: pulse bit M11 selama 500 ms
    L-->>L: solenoid membuka pintu, lampu mati
    R->>L: baca MB20, terbuka lalu tertutup
    R->>D: applyDoorStates, event door_closed
    D-->>D: assignment dilepas, loker menjadi tersedia
```

Catatan:
- Ambil diterima saat tahap menyimpan, tersimpan, atau mengambil. Scan Ambil saat menyimpan dianggap membatalkan Simpan.
- Tanpa loker aktif, Ambil ditolak: "Kamu belum menyimpan barang. Pilih Simpan."

## 4. Alur admin: Buka pintu dan Lepas loker

Dua tombol di tabel loker halaman Kelola punya efek berbeda. **Buka pintu** hanya menggerakkan solenoid dan tidak mengubah pemakai, tahap, atau status. **Lepas loker** mengakhiri pemakaian dan kembali Tersedia.

```mermaid
flowchart TD
    A["Admin di halaman Kelola"] --> B{"Tombol?"}
    B -->|"Buka pintu"| C["requestAdminUnlock<br/>PLC loop harus berjalan"]
    C --> D["Antre command intent open<br/>pulse M10, status tidak berubah"]
    D --> E{"Loker ada pemakai?"}
    E -->|"ya"| F["Selesai<br/>tahap tetap"]
    E -->|"tidak"| G["Pintu tertutup lagi<br/>PLC runtime pulse M11 sekali<br/>(lampu mati)"]
    B -->|"Lepas loker"| H["releaseLockerByAdmin"]
    H --> I["Assignment dilepas, loker Tersedia<br/>command lama dibatalkan"]
    I --> J["Antre command intent take<br/>pulse M11, bersihkan latch dan lampu"]
```

Catatan:
- Buka pintu ditolak bila bukan admin, loker nonaktif, atau PLC loop tidak berjalan.
- Pada loker kosong, PLC mengunci status terisi saat pintu dibuka. Karena itu setelah pintu tertutup stabil, aplikasi mengirim satu pulse M11 (`latch-release.ts`). Pintu bisa terbuka sebentar lagi. Bila pintu tidak pernah tertutup, pelepasan menyerah setelah 10 menit.
- Daftar bit yang dipakai tiap aksi ada di [spesifikasi-s7-plc.md](spesifikasi-s7-plc.md).

## 5. Mesin status

### 5.1 Loker dan assignment

Status loker di database ada tiga: `available`, `assigned` (ditampilkan Terpakai), dan `disabled`. Selama terpakai, assignment punya tiga tahap.

```mermaid
stateDiagram-v2
    [*] --> Tersedia
    Tersedia --> Menyimpan : scan Simpan (loker dipilih acak)
    Menyimpan --> Menyimpan : scan Simpan lagi (pintu dibuka ulang)
    Menyimpan --> Tersimpan : pintu terbuka lalu tertutup
    Menyimpan --> Mengambil : scan Ambil
    Tersimpan --> Mengambil : scan Ambil
    Mengambil --> Mengambil : scan Ambil lagi (pintu dibuka ulang)
    Mengambil --> Tersedia : pintu terbuka lalu tertutup
    Menyimpan --> Tersedia : admin Lepas loker
    Tersimpan --> Tersedia : admin Lepas loker
    Mengambil --> Tersedia : admin Lepas loker
    Tersedia --> Nonaktif : admin Nonaktifkan
    Nonaktif --> Tersedia : admin Aktifkan
```

Menyimpan, Tersimpan, dan Mengambil adalah tahap `depositing`, `stored`, `retrieving`. Ketiganya berstatus loker Terpakai. Tidak ada batas waktu di antara tahap.

### 5.2 Status pintu

Tiga nilai: terbuka, tertutup, unknown. PLC mengirim bit 0 untuk terbuka dan bit 1 untuk tertutup (`S7_DOOR_OPEN_LEVEL=0`). Perubahan dihitung setelah dibaca sama selama `S7_DOOR_DEBOUNCE_MS` (500 ms), kecuali bacaan pertama setelah sambung yang langsung diterima.

```mermaid
stateDiagram-v2
    [*] --> Unknown
    Unknown --> Terbuka : bacaan pertama, bit 0
    Unknown --> Tertutup : bacaan pertama, bit 1
    Terbuka --> Tertutup : bit 1 stabil 500 ms (event door_closed, tahap berpindah)
    Tertutup --> Terbuka : bit 0 stabil 500 ms (event door_open)
    Terbuka --> Unknown : PLC offline
    Tertutup --> Unknown : PLC offline
```

Catatan:
- Hanya transisi nyata terbuka lalu tertutup yang memindahkan tahap. Unknown tidak mengubah apa pun.
- Setelah PLC pulih, bacaan dibandingkan dengan keadaan terakhir yang diketahui (`last_door`). Pintu yang tidak berubah tidak menulis event.

## 6. Penolakan dan peringatan

### 6.1 Urutan pemeriksaan sebuah scan

`scanBarcode` memeriksa berurutan di dalam satu transaksi. Penolakan karena PLC offline terjadi sebelum loker dipilih, jadi tidak ada assignment dan tidak ada command yang ditulis.

```mermaid
flowchart TD
    S["Scan masuk<br/>POST /api/hmi/scan"] --> A{"Ada pintu terbuka<br/>lebih dari 60 detik?"}
    A -->|"ya"| R1["423 door_open<br/>Ada pintu yang belum tertutup"]
    A -->|"tidak"| B{"Batas laju<br/>(hanya IP publik)"}
    B -->|"lewat batas"| R2["429 rate_limited"]
    B -->|"ok"| C{"Barcode dikenal<br/>dan akun aktif?"}
    C -->|"tidak"| R3["404 Barcode tidak dikenal<br/>(audit scan_denied)"]
    C -->|"ya"| D{"PLC online?"}
    D -->|"tidak"| R4["503 device_offline<br/>Perangkat loker sedang offline"]
    D -->|"ya"| E{"Intent dan<br/>tahap pengguna cocok?"}
    E -->|"tidak"| R5["409 atau 404<br/>sudah menyimpan, belum menyimpan,<br/>atau semua loker penuh"]
    E -->|"ya"| OK["Berhasil<br/>command buka diantre"]
```

"PLC online" berarti PLC loop berdetak (heartbeat kurang dari 5 detik) dan tautan S7 sedang sehat. Tepat setelah server start, sebelum koneksi pertama berhasil, statusnya belum diketahui dan scan juga ditolak. Simulator selalu online.

### 6.2 Pintu terbuka terlalu lama

Waktu buka dan tutup tiap pintu disimpan di `lockers.door_open_at` dan `door_closed_at`. Peringatan dihitung saat dibaca, jadi tidak ada timer. Selama peringatan, HMI web dan VB menampilkan layar "Ada pintu yang belum tertutup, mohon ditutup" dan scan ditolak.

```mermaid
stateDiagram-v2
    [*] --> Normal
    Normal --> Terbuka : pintu terbuka (waktu buka dicatat)
    Terbuka --> Normal : tertutup sebelum 60 detik
    Terbuka --> Peringatan : terbuka 60 detik (DOOR_OPEN_WARN_S)
    Peringatan --> Tahan : semua pintu tertutup
    Tahan --> Peringatan : pintu dibuka lagi
    Tahan --> Normal : 3 detik berlalu (DOOR_CLEAR_HOLD_S)
```

Catatan:
- Pintu unknown (PLC offline) tidak dihitung. HMI menampilkan badge Offline.
- Pintu yang ditutup lalu dibuka lagi dalam 60 detik, setelah terbuka minimal 10 detik, dihitung sebagai satu pembukaan yang sama.
- Pintu yang terbuka karena proses sah (Simpan, Ambil, Buka dari admin) ikut dihitung bila melewati batas.

## 7. Alur data PLC

### 7.1 Satu putaran PLC runtime

PLC runtime memutar satu loop tiap `POLL_MS` (200 ms). Urutannya tetap supaya pengguna nyata tidak tertunda oleh alat uji.

```mermaid
flowchart TD
    T["Tick tiap 200 ms"] --> C{"Memegang lease<br/>database ini?"}
    C -->|"tidak"| W["Standby, tidak menyentuh apa pun"]
    C -->|"ya"| H["Tulis heartbeat<br/>(paling sering 1 kali per detik)"]
    H --> RD["Baca MB20 dan MB21<br/>satu request S7"]
    RD -->|"gagal"| OFF["markPlcOffline<br/>pintu unknown, event plc_offline"]
    RD -->|"berhasil"| AP["applyDoorStates<br/>(debounce 500 ms)"]
    AP --> CMD["Ambil command pending<br/>kedaluwarsa bila lebih dari 15 detik"]
    CMD --> PU["Tandai sent, pulse bit perintah<br/>lalu done atau failed"]
    PU --> LT["Pelepasan latch (M11 sekali)<br/>untuk Buka admin pada loker kosong"]
    LT --> IO["Permintaan alat uji I/O<br/>halaman Sistem"]
```

Catatan:
- Perubahan pintu memanggil `notifyChange`, sehingga SSE ke halaman web terkirim sekitar 0,1 detik setelah filter.
- Perintah yang dikirim saat proses mati ditutup sebagai gagal di start berikutnya (`failInterruptedCommands`), lalu pintu dibaca ulang.

### 7.2 Command queue dan pulse 500 ms

Web menulis command ke tabel `commands`. PLC runtime mengeksekusinya. Satu loker hanya punya satu command yang sedang berjalan: scan kedua atau klik ganda tidak membuka pintu dua kali.

```mermaid
stateDiagram-v2
    [*] --> pending : web antre command (berlaku 15 detik)
    pending --> sent : PLC runtime mengambil
    pending --> expired : tidak diambil dalam 15 detik
    sent --> done : bit kembali 0, pulse selesai
    sent --> failed : tulis S7 gagal, atau runtime mati
    done --> [*]
    failed --> [*]
    expired --> [*]
```

```mermaid
sequenceDiagram
    participant R as PLC runtime
    participant L as PLC
    R->>L: tulis bit M10.n (atau M11.n) = 1
    Note over R,L: ditahan S7_PULSE_MS, default 500 ms
    L-->>L: tepi naik memicu solenoid (PLC memulse sendiri)
    R->>L: tulis bit = 0
    Note over R: command done. Tidak ada ack dari PLC
```

Catatan:
- Bit dipilih dari niat aplikasi, bukan dari MB21: Simpan, dan Buka admin memakai bit simpan (M10). Ambil dan Lepas admin memakai bit ambil (M11).
- Bit perintah yang gagal diturunkan dicatat sebagai error keras dan dicoba lagi tiap putaran. Semua bit perintah dipaksa 0 saat menyambung dan saat berhenti.

### 7.3 PLC putus dan pulih

```mermaid
flowchart TD
    F["Baca atau tulis S7 gagal"] --> O["Link ditutup<br/>PLC dianggap offline"]
    O --> E["Pintu unknown, event plc_offline<br/>scan HMI ditolak"]
    O --> B["Sambung ulang: jeda 1, 2, 4, 8,<br/>lalu tiap 10 detik"]
    B --> OK["Tersambung<br/>semua bit perintah ditulis 0"]
    OK --> RD["Baca pintu, bandingkan<br/>dengan keadaan terakhir"]
    RD --> ON["PLC online lagi<br/>scan diterima"]
    O -.->|"offline lebih dari ALERT_AFTER_MS (60 detik)"| M1["Email ke semua admin"]
    ON -.->|"setelah pulih"| M2["Email pulih ke admin"]
```

### 7.4 Lease runtime

Satu database hanya boleh punya satu PLC loop. Barisnya ada di `plc_status` (kolom `owner`). Proses kedua, misalnya dev server yang lupa dimatikan, menunggu.

```mermaid
flowchart LR
    S["Runtime start"] --> Q{"Baris plc_status:<br/>milik saya, released,<br/>atau heartbeat lebih tua dari 5 detik?"}
    Q -->|"ya"| G["Klaim lease<br/>jalankan loop"]
    Q -->|"tidak"| SB["Standby<br/>log: another PLC runtime is active"]
    G --> X["Berhenti normal:<br/>owner = released"]
    SB -->|"pemilik berhenti atau diam 5 detik"| Q
```

## 8. Startup dan pemulihan

### 8.1 Server setelah PC menyala

Skrip `keep-server-alive.ps1` dijalankan oleh scheduled task **Loker Server** saat Windows start, tanpa login. Skrip tidak pernah berhenti.

```mermaid
flowchart TD
    B["Listrik kembali<br/>BIOS menyalakan PC"] --> W["Windows start"]
    W --> T["Task Loker Server<br/>saat startup, tanpa login"]
    T --> K["keep-server-alive.ps1<br/>cek /api/hmi/lockers<br/>5 detik, lalu 30 detik"]
    K --> Q{"Menjawab 200?"}
    Q -->|"ya"| K
    Q -->|"tidak"| G{"pm2 online dan<br/>baru start (kurang dari 180 detik)?"}
    G -->|"ya"| K
    G -->|"tidak"| S["pm2 startOrReload<br/>rilis current<br/>(resurrect hanya cadangan)"]
    S --> N["loker-web: node server.mjs<br/>pm2 restart otomatis dengan backoff"]
    N --> P["PLC runtime start di dalam proses<br/>sambung ke PLC, retry tanpa batas"]
```

### 8.2 HMI dan Cloudflared

HMI VB dijaga oleh task **Loker HMI** yang berjalan saat login akun kiosk. Cloudflared dijaga oleh pengaturan service Windows dan task guard.

```mermaid
flowchart TD
    AL["Auto-login akun kiosk"] --> H["Task Loker HMI<br/>start-hmi.ps1"]
    H --> WT["Tunggu /api/hmi/lockers 200<br/>maksimal 180 detik"]
    WT --> EX["LokerHmi.exe --kiosk"]
    EX --> WD{"HMI tertutup atau crash?"}
    WD -->|"ya, tanpa maintenance.flag"| RL["Buka lagi setelah 5 detik"]
    RL --> EX
    EX -.->|"tiap 30 detik"| BF["bring-to-front.ps1"]
    CS["Service Cloudflared<br/>Automatic (Delayed)<br/>restart 20, 60, 120 detik"] --> G["Task Loker Cloudflared Guard<br/>tiap 2 menit: cek /ready"]
    G -->|"tidak sehat"| RS["Start atau restart service"]
```

Catatan:
- Bila file `C:\loker-app\hmi\maintenance.flag` ada, HMI yang ditutup tidak dibuka lagi.
- Kalau PLC mati, server dan HMI tetap jalan dan badge menunjukkan offline. Sistem pulih sendiri saat PLC kembali.

## 9. Deploy

Deploy Windows memakai satu skrip (`deploy/windows/pm2/deploy.ps1`) lewat tiga cara: dari PC dev lewat SSH (`deploy-remote.ps1`), langsung di server (`deploy-here.cmd`), atau manual. Aplikasi yang sedang jalan tidak disentuh sampai build rilis baru selesai.

```mermaid
flowchart TD
    D["deploy-remote.ps1 (SSH)<br/>atau deploy-here.cmd"] --> TK["Task Loker Deploy di server<br/>(tidak mati bila SSH putus)"]
    TK --> F["git fetch, pilih ref<br/>(sudah berjalan: selesai)"]
    F --> BL["Build rilis baru di releases/waktu-sha<br/>pnpm install --frozen-lockfile, nx build"]
    BL --> BK["Backup DB: VACUUM INTO<br/>pre-deploy-*.db (simpan 10)"]
    BK --> SW["Pindah junction current<br/>pm2 startOrReload"]
    SW --> HC{"Health check<br/>/login dan /api/hmi/lockers"}
    HC -->|"sehat"| PR["Hapus rilis lama<br/>(simpan 3 rilis jadi)"]
    HC -->|"gagal"| RB["Pulihkan rilis sebelumnya<br/>rilis gagal jadi *.failed, kode keluar 1"]
```

Rollback manual memakai `rollback.ps1`: pilih rilis (default yang sebelumnya), opsional pulihkan snapshot database dengan `-RestoreDb -Yes` (database aktif disalin dulu ke `before-restore-*.db`), lalu pindahkan `current` dan restart pm2.

```mermaid
flowchart LR
    R["rollback.ps1"] --> L{"Pilihan"}
    L -->|"-List"| LS["Daftar rilis dan snapshot"]
    L -->|"default atau -Target"| DB{"-RestoreDb -Yes?"}
    DB -->|"ya"| RE["Salin DB aktif ke before-restore<br/>lalu pulihkan snapshot"]
    DB -->|"tidak"| SW
    RE --> SW["Pindah current<br/>pm2 startOrReload"]
```

Rute Linux (`deploy/linux`, dokumen [deploy-pm2.md](deploy-pm2.md)) memakai langkah yang sama dengan symlink `current`.
