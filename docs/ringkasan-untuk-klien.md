# Ringkasan Proyek SIMAS LOKER (untuk Klien)

Dokumen ini menjelaskan proyek secara singkat: apa yang dipasang, cara pengguna memakainya,
tugas admin, cara kerja sistem, keamanan, perawatan, dan status pengerjaan. Tidak perlu latar
belakang pemrograman.

Detail teknis ada di dokumen lanjutan di bagian "Tautan dokumen" paling bawah.

---

## 1. Apa sistem ini

**SIMAS LOKER** adalah sistem loker penyimpanan yang dibuka dengan **barcode**, dikendalikan
oleh **PLC Siemens**, dan dijalankan dari satu **PC lokal**. Pengguna tidak perlu aplikasi di
HP dan tidak ada pembayaran durasi. Sistem tetap berfungsi **tanpa internet** karena semuanya
berjalan di jaringan lokasi.

Satu lemari berisi **maksimal 6 loker**. Pengguna menitipkan barang (Simpan) dan mengambilnya
kapan saja (Ambil). Tidak ada batas waktu sewa, denda, atau pengingat.

**Cara pakai untuk pengguna:**

1. Daftar sekali lewat web (dari HP atau PC di jaringan lokasi). Pengguna mendapat **barcode
   pribadi tetap** yang bisa dicetak.
2. Di lokasi, pilih **Simpan** di **layar HMI** (layar sentuh dan scanner barcode), lalu scan
   barcode. Sistem memilih loker kosong secara acak dan pintunya terbuka.
3. Taruh barang, lalu **tutup pintu**. Loker terkunci atas nama pengguna.
4. Untuk mengambil, pilih **Ambil**, lalu scan barcode yang sama. Pintu terbuka. Setelah
   pintu ditutup lagi, loker tersedia untuk orang lain.

Pintu dibuka oleh **solenoid** yang diperintah PLC. Sensor pintu memberi tahu sistem kapan
pintu benar-benar terbuka dan tertutup, jadi status di layar selalu sesuai keadaan sebenarnya.

---

## 2. Perangkat di lokasi

| Perangkat | Fungsi |
|---|---|
| **Lemari loker (maks. 6 pintu)** | Memiliki solenoid (kunci listrik), sensor pintu (limit switch), dan LED penanda per loker |
| **PLC Siemens (S7-1200/1500)** | Menggerakkan solenoid, membaca sensor pintu, menyalakan LED. Program PLC sudah disediakan (file SCL untuk TIA Portal) |
| **PC lokasi (Windows)** | Menjalankan web, database, dan komunikasi ke PLC. Cukup satu PC biasa tanpa internet |
| **Layar HMI ±7 inci** | Layar publik untuk memilih Simpan/Ambil. Menjalankan halaman `/hmi` di browser mode kiosk (layar penuh tanpa address bar), atau aplikasi Windows **Loker HMI** (VB.NET, `LokerHmi.exe`) yang fungsinya sama dan hanya meneruskan scan ke server |
| **Scanner barcode USB** | Dicolok seperti keyboard, tanpa driver. Membaca barcode lalu "mengetik" kodenya |
| **HP/PC pengguna dan admin** | Untuk mendaftar, melihat status, dan mengelola lewat browser |

Kabel data (LAN/Wi-Fi) menghubungkan PC lokasi ke PLC dan ke layar HMI.

**Sinyal umpan balik tambahan (opsional, nonaktif secara bawaan).** PLC boleh menyediakan
sinyal tambahan yang hanya **dibaca** sistem, tidak pernah ditulis. Pengaturannya lewat
`S7_EXTRA_SIGNALS` atau halaman Sistem. Ada empat jenis:

| Jenis | Fungsi |
|---|---|
| `info` | Hanya ditampilkan di halaman Sistem (nilai dan waktu perubahan terakhir) |
| `fault` | Ditampilkan sebagai alarm. Tiap perubahan dicatat sekali sebagai event. Belum ada email khusus untuk fault |
| `heartbeat` | Bit yang dibalik PLC terus-menerus. Bila berhenti berubah, PLC dianggap offline ("CPU not running") dan scan ditolak. Dengan ini CPU yang berhenti (mode STOP) ikut terdeteksi |
| `done` | Konfirmasi per loker bahwa perintah buka sudah dijalankan PLC. Tanpa konfirmasi, perintah dicatat gagal |

Tanpa sinyal heartbeat, CPU yang berhenti tetap menjawab dan tidak bisa dibedakan dari CPU
yang jalan.

---

## 3. Halaman dan peran

Sistem punya tiga bagian.

### a. Layar HMI (publik, tanpa login)

Alamat `http://<IP-PC>:3000/hmi`. Isinya tombol **Simpan**, **Ambil**, **Bantuan**, dan status
6 loker (Tersedia / Terpakai / Nonaktif). Setelah scan, layar menunjukkan loker yang terbuka
beserta instruksi singkat, lalu kembali ke halaman utama sendiri. Layar **tidak pernah**
menampilkan email atau nama lengkap, hanya nama depan saat transaksi.

### b. Halaman pengguna (login)

- **Daftar / masuk**: sekali saja, untuk mendapat barcode pribadi.
- **Status**: barcode sendiri (bisa dicetak) dan posisi loker saat ini. Halaman ini
  diperbarui otomatis tanpa refresh, jadi bisa dipantau dari HP selama masih di jaringan lokasi.
- **Akun**: ganti password dan lihat barcode.

### c. Halaman admin

- **Dashboard**: status semua loker, jumlah terpakai dan kosong, pintu yang masih terbuka,
  dan aktivitas terbaru. Ada mode dinding (`?wall=1`) untuk layar besar.
- **Kelola**: pengaturan pengguna (jadikan admin, nonaktifkan, reset password, buat barcode
  baru), pengaturan loker (lepas paksa, buka pintu, nonaktifkan loker rusak), dan **audit log**
  (riwayat kejadian penting).
- **Sistem**: pengaturan koneksi PLC, daftar slot per loker, uji PLC (untuk memastikan
  tidak ada loker yang tertukar saat pemasangan), dan kontak Bantuan HMI.

---

## 4. Cara kerja sistem (ringkas)

```
 Scanner USB ──> Layar HMI ──(permintaan scan)──> PC lokasi ──(perintah S7)──> PLC Siemens
                                                     │                            │
                                                 Database                   Solenoid, sensor
                                                 (SQLite, lokal)            pintu, LED per loker
```

- **PC lokasi** adalah satu-satunya pengambil keputusan. Aturan siapa boleh membuka loker
  mana ada di sana, dan dicatat ke database lokal sebelum perintah dikirim ke PLC.
- **PLC** menerima perintah lewat jaringan Siemens (protokol S7, port 102), misalnya "buka
  loker 3 untuk Simpan". PLC memulse solenoid ±2 detik dan melaporkan posisi pintu.
- Barang dianggap "tersimpan" atau "diambil" hanya setelah sensor melaporkan pintu **terbuka
  lalu tertutup**, bukan saat perintah dikirim. Ini mencegah status salah karena pintu macet
  atau tidak ditutup.
- Bila **PLC tidak online**, scan Simpan dan Ambil ditolak dengan pesan "perangkat loker
  sedang offline". Penyebabnya bisa kabel tercabut, PLC mati, program di PC berhenti, atau
  server baru menyala dan belum tersambung. Pengecekan dilakukan sebelum loker dipilih, jadi
  tidak ada loker yang ditetapkan dan tidak ada perintah buka. Scan jalan lagi begitu PLC
  online. Sistem baru tahu PLC offline setelah satu kali baca atau tulis gagal. CPU yang
  berhenti baru terdeteksi bila sinyal heartbeat tambahan dipasang.
- Sistem berjalan **penuh tanpa internet**. Internet hanya opsional, untuk email lupa
  password dan notifikasi alarm.

---

## 5. Aturan yang disengaja

- **Tidak ada batas waktu.** Barang boleh disimpan berhari-hari. Loker dilepas hanya oleh
  scan Ambil dari pemiliknya, atau tombol Lepas dari admin.
- **Maksimal 6 loker**, berlabel LOKER-01 sampai LOKER-06.
- **Satu pengguna memegang maksimal satu loker.**
- **Pengguna tidak memilih loker.** Server memilihkan loker kosong secara acak, supaya lebih
  cepat dan tanpa rebutan di layar.
- Tidak ada pembayaran, reservasi, atau perpanjangan.

---

## 6. Keamanan

Sistem dirancang untuk jaringan tertutup di satu lokasi.

1. **Barcode adalah kuncinya.** Halaman HMI terbuka tanpa login, tetapi tanpa barcode valid
   tidak ada pintu yang terbuka. Barcode bisa disalahgunakan bila difoto. Pengguna diminta
   menjaga kartunya, dan admin bisa mematikan barcode kapan saja lewat tombol "Barcode baru".
2. **Login.** Kata sandi di-hash (scrypt), sesi lewat cookie berlaku 7 hari. Login dibatasi
   per kombinasi email dan IP, dan per IP. Operasi loker tidak dibatasi: perintah admin bebas,
   dan scan di HMI serta jaringan lokasi (kiosk, LAN) juga bebas. Hanya akses dari internet
   (lewat Cloudflare Tunnel) dibatasi, yaitu 10 per menit per barcode dan 30 per menit per IP.
   Ganti password mengeluarkan perangkat lain dari akun itu (sesi yang sedang dipakai tetap
   aktif). Reset password dan penonaktifan akun mengeluarkan semua sesi.
3. **Audit log** mencatat scan berhasil, buka pintu, lepas paksa, ganti pengaturan, dan reset
   password. Scan gagal hanya **sebagian** dicatat: barcode tidak dikenal atau akun nonaktif,
   loker pilihan sudah dipakai, dan semua loker penuh. Scan yang ditolak karena PLC offline,
   batas laju, atau salah pilih Simpan/Ambil tidak dicatat.
4. **Jaringan.** Situs **tidak boleh dibuka ke internet publik**, cukup dari Wi-Fi/LAN
   lokasi. Disarankan Wi-Fi khusus dengan client isolation, atau HTTPS. Jaringan PLC sebaiknya
   terpisah (VLAN atau switch sendiri), dan hanya PC loker yang boleh menyentuh PLC.

Keterbatasan yang perlu diketahui:

- Protokol S7 ke PLC tidak punya kata sandi, jadi keamanannya bergantung pada pemisahan
  jaringan.
- Situs berjalan lewat HTTP biasa tanpa HTTPS. Di Wi-Fi bersama, kata sandi yang diketik saat
  login bisa disadap. Pakai jaringan khusus, atau pasang HTTPS di depan situs.
- Barcode bersifat statis: siapa pun yang memegangnya bisa membuka loker pemiliknya.
- Dokumen ini tidak memuat SLA (jaminan waktu respons atau ketersediaan).

---

## 7. Kalau terjadi masalah

| Kejadian | Yang terjadi | Yang perlu dilakukan |
|---|---|---|
| Listrik padam | Semua berhenti. Pintu mengikuti sifat solenoid (terkunci atau terbuka saat padam, tergantung perangkat keras yang dipilih). PC bisa disetel menyala sendiri saat listrik kembali | Pakai pelepas darurat manual di loker. Sistem pulih sendiri |
| PLC mati / kabel tercabut | Scan Simpan dan Ambil ditolak (tidak ada loker yang ditetapkan). Status PLC "offline" di halaman Sistem. Admin dapat email alarm bila SMTP aktif | Cek kabel dan IP PLC. Sistem menyambung ulang sendiri |
| Pintu lupa ditutup | Loker tampil "Perlu perhatian" di dashboard. Status tidak berubah sampai pintu ditutup | Tutup pintunya, atau admin menekan Lepas bila pengguna sudah pergi |
| Barcode hilang atau dipakai orang lain | Pemegang barcode bisa Ambil | Admin membuat barcode baru. Yang lama langsung mati |
| Loker rusak | Tidak ada | Admin menonaktifkan loker di halaman Kelola. Loker itu tidak diberikan ke siapa pun |
| PC/server mati | Tidak ada scan dan login selama itu | pm2 menjalankan ulang proses otomatis. Task startup "Loker Server" menyalakannya lagi setelah PC hidup. Cek log bila berulang |

**Perawatan rutin.** Sistem mem-backup database otomatis tiap pukul 02:00 dan menyimpan 14
backup terakhir. Salin folder backup ke flashdisk sesekali. Untuk restore, ganti file database
dari backup lalu nyalakan ulang service.

---

## 8. Pemasangan (untuk tim pelaksana)

Yang perlu disiapkan di lokasi:

1. PC Windows sebagai server, dengan **IP statis** (Node.js 26 atau lebih baru untuk jalur pm2).
2. PLC Siemens S7-1200/1500 di jaringan yang sama dengan PC.
3. Layar dan scanner USB untuk HMI.
4. Instalasi lewat **pm2** (jalur yang dipakai). `first-run.ps1` menyiapkan rilis dan file
   konfigurasi (`shared\.env`: alamat PC, akun admin pertama, IP PLC). Lalu `install-kiosk.ps1`
   mendaftarkan dua task startup Windows: **Loker Server** (menyalakan server saat PC hidup)
   dan **Loker HMI** (membuka layar HMI saat login). Skrip lama berbasis WinSW (`harden.ps1`,
   `install.ps1`, `loker-web.xml`) masih ada di repositori, memakai Node.js 24 LTS, dan tidak
   dipakai untuk pemasangan ini.
5. **Commissioning.** Dengan tab Uji PLC di halaman Sistem, pastikan tiap loker terhubung ke
   slot yang benar, lalu uji satu putaran Simpan dan Ambil per loker.

Deploy pm2 juga tersedia untuk Linux, dan ada skrip deploy jarak jauh ke server Windows.
Untuk preview jarak jauh tersedia Cloudflare Tunnel (dengan simulator, tanpa PLC).

---

## 9. Status pengerjaan

Per 23 Desember 2026.

**Selesai (sisi software, teruji otomatis):**

- Fase 0 sampai 9: database, login dan daftar, barcode, aturan Simpan/Ambil, layar HMI (web
  dan aplikasi Windows VB.NET), halaman admin (dashboard, kelola, sistem), audit log,
  komunikasi PLC lewat **Siemens S7 (bit Merker)**, alarm email, backup otomatis, dan mode
  demo tanpa perangkat keras.
- Mutu software: type checking, lint, unit test dengan coverage minimal 80%, dan pengujian
  end-to-end alur kritis di browser. Seluruh alur sudah berjalan penuh di atas **simulator
  PLC**. Simulator membuka pintu tiruan lalu menutupnya sendiri, jadi siklus Simpan dan Ambil
  bisa diuji tanpa perangkat keras.

**Menunggu dari klien dan lapangan:**

1. **Peta register PLC final.** Nomor byte Merker dan pemetaan I/O perlu dikonfirmasi dengan
   elektrikal. Default yang disiapkan: MB10 simpan, MB11 ambil, MB20 pintu, MB21 terisi.
2. **Uji bangku dengan PLC Siemens asli.** Program PLC (SCL) sudah ditulis, tetapi belum
   pernah dikompilasi di TIA Portal. Pembacaan status pintu sudah dicek pada CPU sungguhan, tetapi pulse perintah buka belum.
3. Uji scanner USB asli, layar sentuh 7 inci, dan perilaku solenoid saat listrik padam
   (fail-safe atau fail-secure).

Setelah tiga hal itu lolos daftar periksa serah terima, sistem bisa masuk uji coba di lokasi.
Dokumen ini tidak menyatakan sistem siap produksi. Pengujian dengan PLC sungguhan baru sebatas
pembacaan status, dan belum mencakup perintah buka maupun penolakan scan saat PLC offline.

---

## 10. Glosarium

| Istilah | Arti |
|---|---|
| **HMI** | Human-Machine Interface, layar publik di dekat loker tempat scan barcode |
| **PLC** | Programmable Logic Controller, komputer industri yang menggerakkan solenoid dan membaca sensor (di sini Siemens S7) |
| **S7 (PUT/GET)** | Protokol komunikasi PLC Siemens lewat jaringan. Sistem yang bertanya, PLC yang menjawab |
| **Merker** | "Memo" di dalam PLC untuk perintah dan status (satu bit per loker) |
| **Solenoid** | Kunci listrik yang menarik pintu setelah diperintah PLC |
| **Barcode statis** | Kode tetap milik satu pengguna (format `LK` + 10 karakter), dicetak sendiri |
| **pm2 / task startup** | pm2 menjaga server tetap hidup. Task Windows "Loker Server" dan "Loker HMI" menyalakannya saat PC menyala atau saat login |
| **Simulator** | Mode tanpa perangkat keras untuk demo dan latihan operator |

---

## Tautan dokumen

- Cara kerja teknis lengkap: [cara-kerja.md](cara-kerja.md)
- Panduan operasional dan serah terima: [operasional.md](operasional.md)
- Layar HMI dan scanner: [hmi.md](hmi.md)
- Spesifikasi PLC untuk programmer: [spesifikasi-s7-plc.md](spesifikasi-s7-plc.md) dan program [plc/](plc/)
- Panduan deploy: [deploy-pm2.md](deploy-pm2.md), [deploy-windows-pm2.md](deploy-windows-pm2.md)
- Kontrak runtime: [runtime-contract.md](runtime-contract.md)
