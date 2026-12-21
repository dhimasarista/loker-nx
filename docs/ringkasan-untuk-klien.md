# Ringkasan Proyek SIMAS Loker (loker-nx) — Untuk Klien

Dokumen ini menjelaskan seluruh proyek secara singkat: apa yang dibeli dan dipasang, bagaimana
penggunanya memakai sistem, apa yang bisa dilakukan admin, bagaimana sistem bekerja di balik
layar, keamanannya, perawatannya, dan status pengerjaannya saat ini. Tidak perlu latar
belakang pemrograman untuk memahaminya.

Untuk detail teknis yang lebih dalam, lihat dokumen lanjutan di bagian "Tautan dokumen" paling bawah.

---

## 1. Apa sistem ini

**SIMAS Loker** adalah sistem loker penyimpanan yang dibuka dengan **barcode**, dikendalikan
oleh **PLC Siemens**, dan dioperasikan dari satu **PC lokal**. Tidak ada aplikasi di HP
pengguna, tidak ada pembayaran durasi, dan **sistem tetap berfungsi tanpa internet** —
semua berjalan di dalam jaringan lokasi.

Satu lemari berisi **maksimal 6 loker**. Pengguna menitipkan barang (Simpan), lalu mengambilnya
kapan saja (Ambil). Tidak ada batas waktu sewa, tidak ada denda, tidak ada pengingat.

**Cara kerja singkat untuk pengguna akhir:**

1. Daftar sekali lewat web (di HP atau PC mana pun di jaringan lokasi) → mendapat **barcode pribadi tetap** yang bisa dicetak.
2. Di lokasi, pada **layar HMI** (layar sentuh + scanner barcode), pilih **Simpan** lalu scan barcode → sistem memilihkan loker kosong secara acak dan pintunya terbuka.
3. Taruh barang, **tutup pintu** → loker terkunci atas nama pengguna. Selesai, pengguna bisa pergi.
4. Kapan pun untuk mengambil: pilih **Ambil** di layar HMI, scan barcode yang sama → pintu terbuka. Setelah pintu ditutup lagi, loker kembali tersedia untuk orang lain.

Yang membuka pintu secara fisik adalah **solenoid** yang diperintahkan PLC. Sensor pintu
memberi tahu sistem kapan pintu benar-benar terbuka dan tertutup, sehingga status di layar
selalu mengikuti keadaan sebenarnya.

---

## 2. Perangkat yang dipasang di lokasi

| Perangkat | Fungsi |
|---|---|
| **Lemari loker (maks. 6 pintu)** | Dilengkapi solenoid (kunci listrik), sensor pintu (limit switch), dan LED penanda per loker |
| **PLC Siemens (S7-1200/1500)** | "Otot" perangkat keras: menggerakkan solenoid, membaca sensor pintu, menyalakan LED. Program PLC sudah disediakan (file SCL untuk TIA Portal) |
| **PC lokasi (Windows)** | Menjalankan seluruh software: web, database, dan komunikasi ke PLC. Cukup satu PC biasa, tidak butuh internet |
| **Layar HMI ±7 inci** | Layar publik tempat pengguna memilih Simpan/Ambil. Menjalankan halaman `/hmi` di browser mode kiosk (layar penuh tanpa address bar), atau aplikasi Windows **Loker HMI** (VB.NET, `LokerHmi.exe`) yang fungsinya sama dan hanya meneruskan scan ke server |
| **Scanner barcode USB** | Colok ke USB seperti keyboard biasa, tanpa driver. Membaca barcode lalu "mengetik" kodenya |
| **HP/PC pengguna & admin** | Untuk mendaftar, melihat status, dan mengelola — lewat browser |

Kabel data (LAN/Wi-Fi) menghubungkan PC lokasi ke PLC dan ke layar HMI.

**Sinyal umpan balik tambahan (opsional, nonaktif secara bawaan).** Selain bit pintu dan
terisi, PLC boleh menyediakan sinyal tambahan yang hanya **dibaca** sistem (tidak pernah
ditulis). Pengaturannya lewat `S7_EXTRA_SIGNALS` atau halaman Sistem. Ada empat jenis:

| Jenis | Fungsi |
|---|---|
| `info` | Hanya ditampilkan di halaman Sistem (nilai dan waktu perubahan terakhir) |
| `fault` | Ditampilkan sebagai alarm; tiap perubahan dicatat sekali sebagai event. Belum ada email khusus untuk fault |
| `heartbeat` | Bit yang dibalik PLC terus-menerus. Bila berhenti berubah, PLC dianggap offline ("CPU not running"), jadi CPU yang berhenti (mode STOP) ikut terdeteksi, dan scan ditolak |
| `done` | Konfirmasi per loker bahwa perintah buka sudah dijalankan PLC; tanpa konfirmasi, perintah dicatat gagal |

Tanpa sinyal heartbeat, CPU yang berhenti tetap menjawab dan tidak bisa dibedakan dari CPU yang jalan.

---

## 3. Halaman & peran

Sistem punya tiga "wajah":

### a. Layar HMI (publik, tanpa login)
Alamat `http://<IP-PC>:3000/hmi`. Tombol **Simpan**, **Ambil**, **Bantuan**, dan status 6 loker
(Tersedia / Terpakai / Nonaktif). Setelah scan, layar menampilkan loker mana yang terbuka dan
instruksi singkat, lalu kembali ke halaman utama sendiri. Layar **tidak pernah** menampilkan
email atau nama lengkap pengguna — hanya nama depan saat transaksi.

### b. Halaman pengguna (login)
- **Daftar / masuk** — sekali saja, untuk mendapat barcode pribadi.
- **Status** — melihat barcode sendiri (bisa dicetak) dan posisi loker saat ini. Halaman ini
  diperbarui otomatis (tanpa refresh), jadi pengguna bisa memantau dari HP selama masih di
  jaringan lokasi.
- **Akun** — ganti password, lihat barcode.

### c. Halaman admin
- **Dashboard** — status seluruh loker, jumlah terpakai/kosong, pintu yang masih terbuka,
  aktivitas terbaru. Ada mode dinding (`?wall=1`) untuk ditampilkan di layar besar.
- **Kelola** — pengaturan pengguna (jadikan admin, nonaktifkan, reset password, buat barcode
  baru), loker (lepas paksa, buka pintu, nonaktifkan loker rusak), dan **audit log**
  (riwayat semua kejadian penting).
- **Sistem** — pengaturan koneksi PLC, peta slot register per loker, alat uji I/O (untuk
  memastikan tidak ada loker yang tertukar saat pemasangan), dan kontak Bantuan HMI.

---

## 4. Bagaimana sistem bekerja (versi ringkas)

```
 Scanner USB ──> Layar HMI ──(permintaan scan)──> PC lokasi ──(perintah S7)──> PLC Siemens
                                                     │                            │
                                                 Database                   Solenoid, sensor
                                                 (SQLite, lokal)            pintu, LED per loker
```

- **PC lokasi** adalah satu-satunya "otak software". Semua keputusan (siapa boleh membuka
  loker mana) dibuat di sana, dan dicatat ke database lokal sebelum perintah dikirim ke PLC.
- **PLC** menerima perintah lewat jaringan Siemens (protokol S7, port 102): "buka loker 3
  untuk Simpan". PLC memulse solenoid ±2 detik dan melaporkan balik posisi pintu.
- Sistem hanya menganggap barang "tersimpan" atau "diambil" setelah sensor pintu benar-benar
  melaporkan **terbuka lalu tertutup** — bukan sekadar perintah yang dikirim. Ini mencegah
  status salah karena pintu macet atau tidak ditutup.
- Jika **PLC tidak online** (kabel tercabut, PLC mati, program sistem di PC berhenti, atau
  server baru menyala dan belum tersambung ke PLC), scan Simpan maupun Ambil ditolak dengan
  pesan "perangkat loker sedang offline". Pengecekan ini dilakukan sebelum loker dipilih, jadi
  tidak ada loker yang "ditetapkan" dan tidak ada perintah buka yang dikirim. Scan berjalan
  lagi begitu PLC kembali online. Catatan: sistem baru tahu PLC offline setelah satu kali
  baca atau tulis ke PLC gagal, dan CPU yang berhenti baru terdeteksi bila sinyal heartbeat
  tambahan dipasang.
- Sistem tetap berjalan **penuh tanpa internet**; internet hanya opsional (untuk email lupa
  password dan notifikasi alarm, lihat bagian 6).

---

## 5. Batasan aturan yang disengaja (desain produk)

- **Tidak ada batas waktu.** Barang boleh disimpan berhari-hari. Yang melepas loker hanya
  scan Ambil oleh pemiliknya, atau tombol Lepas oleh admin.
- **Maksimal 6 loker**, label LOKER-01 s.d. LOKER-06.
- **Satu pengguna memegang maksimal satu loker.**
- **Pengguna tidak memilih loker** — server memilihkan loker kosong secara acak (lebih cepat,
  tanpa rebutan di layar).
- Tidak ada pembayaran, reservasi, atau perpanjangan. Ini sistem loker, bukan rental.

---

## 6. Keamanan

Sistem dirancang untuk jaringan tertutup di satu lokasi:

1. **Barcode adalah kuncinya.** Halaman HMI memang terbuka tanpa login; tanpa barcode yang
   valid, tidak ada pintu yang terbuka. Karena itu **barcode bisa disalahgunakan bila
   difoto** — pengguna diminta menjaga kartunya, dan admin bisa mematikan barcode kapan saja
   lewat tombol "Barcode baru".
2. **Login**: kata sandi di-hash (scrypt), sesi lewat cookie dengan masa berlaku 7 hari.
   Login dibatasi per kombinasi email + IP dan per IP; operasi loker tidak pernah dibatasi: perintah admin tanpa
   limit, dan scan di HMI serta jaringan lokasi (kiosk, LAN) bebas limit. Hanya akses dari internet
   (lewat Cloudflare Tunnel) dibatasi per barcode (10 per menit) dan per IP (30 per menit),
   sehingga tebakan barcode dan banjir request dari luar dibatasi. Ganti
   password mengeluarkan perangkat lain dari akun itu (sesi yang sedang dipakai tetap
   aktif); reset password dan penonaktifan akun mengeluarkan semua sesi.
3. **Audit log** mencatat hal penting: scan yang berhasil, buka pintu, lepas paksa, ganti
   pengaturan, reset password. Scan yang gagal hanya **sebagian** dicatat: barcode tidak
   dikenal atau akun nonaktif, loker pilihan sudah dipakai, dan semua loker penuh. Scan yang
   ditolak karena PLC offline, batas laju, atau salah pilih Simpan/Ambil tidak dicatat.
4. **Jaringan**: situs **tidak boleh dibuka ke internet publik** — cukup dari Wi-Fi/LAN
   lokasi. Disarankan Wi-Fi khusus dengan client isolation, atau HTTPS. Jaringan PLC
   sebaiknya terpisah (VLAN/switch sendiri), hanya PC loker yang boleh menyentuh PLC.

Keterbatasan yang perlu diketahui klien:

- Protokol S7 ke PLC tidak punya kata sandi, jadi keamanannya bergantung pada pemisahan
  jaringan.
- Situs berjalan lewat HTTP biasa, tanpa HTTPS. Di Wi-Fi yang dipakai bersama, kata sandi
  yang diketik saat login bisa disadap orang lain di jaringan itu. Pakai jaringan khusus,
  atau pasang HTTPS di depan situs sebelum dipakai di jaringan bersama.
- Barcode bersifat statis: siapa pun yang memegang barcode bisa membuka loker pemiliknya.
- Dokumen ini tidak memuat SLA (jaminan waktu respons atau ketersediaan).

---

## 7. Kalau terjadi masalah

| Kejadian | Yang terjadi | Yang perlu dilakukan |
|---|---|---|
| Listrik padam | Semua berhenti; pintu mengikuti perilaku solenoid (terkunci atau terbuka saat padam — keputusan pilihan perangkat keras). PC bisa disetel nyala sendiri setelah listrik kembali | Pelepas darurat manual di loker; sistem pulih sendiri |
| PLC mati / kabel tercabut | Scan Simpan dan Ambil ditolak (tidak ada loker yang ditetapkan), status PLC "offline" di halaman Sistem; admin dapat email alarm (jika SMTP aktif) | Cek kabel/IP PLC, sistem menyambung ulang sendiri |
| Pintu lupa tidak ditutup | Loker tampil "Perlu perhatian" di dashboard; status tidak berubah sampai pintu ditutup | Tutup pintunya, atau admin menekan Lepas bila pengguna sudah pergi |
| Barcode hilang / dipakai orang | Pemegang barcode bisa Ambil | Admin membuatkan barcode baru; yang lama langsung mati |
| Loker rusak | — | Admin menonaktifkan loker lewat halaman Kelola; tidak diberikan ke siapa pun |
| PC/server mati | Tidak ada scan & login selama itu | pm2 menjalankan ulang proses otomatis, dan task startup "Loker Server" menyalakannya lagi setelah PC hidup; cek log bila berulang |

**Perawatan rutin minimal**: sistem mem-backup database otomatis tiap jam 02:00 (14 backup
terakhir disimpan). Disarankan sesekali menyalin folder backup ke flashdisk. Restore-nya
sederhana: ganti file database dari backup dan nyalakan ulang service.

---

## 8. Pemasangan (untuk tim pelaksana)

Yang perlu disiapkan di lokasi:

1. PC Windows (Node.js 26 atau lebih baru untuk jalur pm2) yang akan menjadi server — diberi **IP statis**.
2. PLC Siemens S7-1200/1500 satu jaringan dengan PC.
3. Layar + scanner USB untuk HMI.
4. Instalasi lewat **pm2** (jalur yang dipakai): `first-run.ps1` menyiapkan rilis dan file
   konfigurasi (`shared\.env`: alamat PC, akun admin pertama, IP PLC), lalu `install-kiosk.ps1`
   mendaftarkan dua task startup Windows, **Loker Server** (menyalakan server saat PC hidup)
   dan **Loker HMI** (membuka layar HMI saat login). Skrip lama berbasis WinSW
   (`harden.ps1`, `install.ps1`, `loker-web.xml`) masih ada di repositori; jalur itu
   memakai Node.js 24 LTS dan tidak dipakai untuk pemasangan ini.
5. **Commissioning**: dengan alat uji I/O di halaman Sistem, pastikan tiap loker terhubung ke
   slot yang benar (tidak tertukar), lalu uji satu putaran Simpan–Ambil per loker.

Deploy pm2 juga tersedia untuk Linux, dan ada skrip deploy jarak jauh ke server Windows. Untuk
preview jarak jauh tersedia Cloudflare Tunnel (dengan simulator, tanpa PLC).

---

## 9. Status pengerjaan proyek

Per 21 Desember 2026:

**Selesai (semua level software, teruji otomatis):**
- Fase 0–9 tuntas: database, login & daftar, barcode, aturan Simpan/Ambil, layar HMI (web
  dan aplikasi Windows/VB.NET), halaman admin (dashboard, kelola, sistem), audit log,
  komunikasi PLC via **Siemens S7 (bit Merker)**, alarm email, backup otomatis, mode demo
  tanpa perangkat keras.
- Transport Modbus **sudah diganti total** ke S7; dokumentasi lama berlabel *superseded*.
- Mutu software: type checking, lint, unit test dengan coverage minimal 80%, dan pengujian
  end-to-end alur kritis di browser. Seluruh alur sudah berjalan penuh di atas **simulator
  PLC** (simulator membuka pintu tiruan lalu menutupnya sendiri, sehingga siklus
  simpan→ambil bisa diuji tanpa perangkat keras).

**Menunggu di sisi klien / lapangan:**
1. **Peta register PLC final** — konfirmasi akhir nomor byte Merker & pemetaan I/O dengan
   elektrikal (default yang disiapkan: MB10 simpan, MB11 ambil, MB20 pintu, MB21 terisi).
2. **Uji bangku dengan PLC Siemens asli** — program PLC (SCL) sudah ditulis tetapi belum
   pernah dikompilasi di TIA Portal dan belum dicoba ke CPU sungguhan.
3. Uji scanner USB asli, layar sentuh 7 inci, dan perilaku solenoid saat listrik padam
   (pilihan fail-safe atau fail-secure).

Setelah tiga hal di atas lolos daftar periksa serah terima, sistem dapat masuk uji coba di
lokasi. Dokumen ini tidak menyatakan sistem siap produksi: belum ada pengujian dengan PLC
sungguhan, termasuk penolakan scan saat PLC offline.

---

## 10. Glosarium cepat

| Istilah | Arti |
|---|---|
| **HMI** | Human-Machine Interface — layar publik di dekat loker tempat scan barcode |
| **PLC** | Programmable Logic Controller — komputer industri yang menggerakkan solenoid & membaca sensor (di sini: Siemens S7) |
| **S7 (PUT/GET)** | Bahasa komunikasi PLC Siemens lewat kabel jaringan; sistem kita yang bertanya, PLC yang menjawab |
| **Merker** | "Memo" di dalam PLC yang dipakai sebagai tempat perintah/status (bit per loker) |
| **Solenoid** | Kunci listrik yang menarik pintu setelah diperintah PLC |
| **Barcode statis** | Kode tetap milik satu pengguna (format `LK` + 10 karakter), dicetak sendiri |
| **pm2 / task startup** | pm2 menjaga server tetap hidup; task Windows "Loker Server" dan "Loker HMI" menyalakannya saat PC menyala atau saat login |
| **Simulator** | Mode tanpa perangkat keras untuk demo dan latihan operator |

---

## Tautan dokumen

- Cara kerja teknis lengkap: [cara-kerja.md](cara-kerja.md)
- Panduan operasional & serah terima: [operasional.md](operasional.md)
- Layar HMI & scanner: [hmi.md](hmi.md)
- Spesifikasi PLC untuk programmer: [spesifikasi-s7-plc.md](spesifikasi-s7-plc.md) + program [plc/](plc/)
- Panduan deploy: [deploy-pm2.md](deploy-pm2.md), [deploy-windows-pm2.md](deploy-windows-pm2.md)
- Desain & kontrak runtime: [superpowers/specs/](superpowers/specs/)
