# Panduan operasional loker-nx

Untuk operator di lokasi dan untuk serah terima. Semua perintah dijalankan dari root repo di PC lokasi kecuali disebut lain.

## Komponen yang berjalan

| Proses | Bentuk | Tugas |
|---|---|---|
| `loker-web` | Proses pm2 (jalur yang dipakai di server Windows) atau service WinSW (jalur alternatif) | Satu proses: web di port 3000 (login, dashboard, API, SSE) dan PLC runtime di dalamnya (ambil perintah dari SQLite, kirim ke PLC Siemens lewat S7 PUT/GET, baca sensor pintu, backup malam) |
| `data\loker.db` | File SQLite (WAL) | Satu-satunya database, juga jalur perintah antara web dan PLC loop |

PLC adalah satu-satunya perangkat yang dikendalikan. Di lokasi ada juga layar HMI dengan scanner barcode USB (lihat Alur pemakaian). Cek status: `pm2 status` (jalur pm2, log di `C:\loker-app\logs\`) atau `Get-Service loker-web` (jalur WinSW, log di `data\logs\loker-web*.log`). Perintah `Restart-Service loker-web` di dokumen ini berlaku untuk jalur WinSW; di jalur pm2 pakai `pm2 restart loker-web --update-env`. Saat start, log menulis baris `PLC runtime starting` berisi driver, endpoint (`s7 <IP PLC>:102 rack 0 slot 1` atau `simulator`), dan `pollMs`. Pengaturan PLC yang tidak valid dicatat di log, web tetap jalan, dan PLC tampil "status tidak terbaca".

## Alur pemakaian

Tidak ada pemesanan dan tidak ada batas waktu. Setiap pengguna punya satu barcode tetap, dan pintu loker hanya dibuka lewat scan di layar HMI di lokasi.

1. **Daftar.** Pengguna mendaftar di web (`/login`, Daftar) dengan pilihan **Email** atau **NIM**, lalu langsung masuk ke halaman **Status**. Di sana ada barcode Code 128 miliknya (`LK` + 10 karakter, tanpa huruf O/I dan angka 0/1 supaya tidak tertukar) dengan kode tertulis di bawahnya, tombol **Cetak**, dan status lokernya. Barcode yang sama ada di halaman Akun. Barcode tidak berubah kecuali admin membuatkan yang baru.
2. **Simpan.** Di layar HMI pengguna memilih Simpan, lalu menscan barcode dengan scanner USB. Server memilih satu loker kosong secara acak, menetapkannya (tahap `depositing`, "Taruh barangmu, lalu tutup pintu") dan membuka pintunya lewat PLC. Saat sensor pintu melaporkan terbuka lalu tertutup, barang dianggap tersimpan (tahap `stored`).
3. **Ambil.** Pengguna memilih Ambil di HMI dan menscan barcode yang sama. Loker yang sama terbuka (tahap `retrieving`, "Ambil barangmu, lalu tutup pintu"). Saat pintu tertutup lagi, loker dilepas dan kembali Tersedia.

Halaman Status di web mengikuti tahap ini sendiri (SSE), jadi pengguna bisa melihatnya di HP. Cara kerja layar HMI, scanner, dan alamatnya dijelaskan di [hmi.md](hmi.md).

Hal yang perlu diketahui operator:

- **Pintu tidak pernah tertutup.** Tahap hanya berpindah saat sensor melaporkan pintu terbuka lalu tertutup. Selama pintu terbuka, loker muncul di **Perlu perhatian** pada monitor ("Pintu terbuka, menunggu barang disimpan" atau "... diambil"). Tutup pintunya di lokasi; tahap berpindah sendiri. Kalau pintu macet sebelum barang masuk, pengguna boleh scan Simpan lagi (pintu dibuka ulang) atau scan Ambil untuk membatalkan. Sensor yang rusak atau PLC yang offline membuat tahap tertahan sampai pintu terbaca lagi.
- **Lepas paksa.** Pengguna pergi tanpa scan Ambil, barcode hilang, atau sensor rusak: admin membuka Kelola, tab Loker, tombol **Lepas**. Loker langsung Tersedia; barang yang masih di dalam menjadi urusan admin. Tombol **Buka** di tabel yang sama membuka pintu tanpa mengubah pemakaian. Pada loker yang kosong, setelah pintu tertutup lagi aplikasi otomatis mengirim satu pulse ambil (take) ke PLC supaya lampu loker tidak menyala tanpa ada yang memakai; pintu bisa terbuka sebentar (sekitar 2 detik) sekali lagi saat itu. Pada loker yang berpenghuni tidak ada pulse tambahan.
- **Maksimal 6 loker.** Satu lemari, enam loker (label `LOKER-01` sampai `LOKER-06`, id `A01` sampai `A06`). Halaman Sistem menyembunyikan form tambah loker setelah ada enam. Database lama yang sudah punya lebih dari enam loker tidak diubah, tetapi HMI hanya menampilkan enam yang pertama.
- **Tidak ada lagi** masa sewa, perpanjangan, pengingat email masa pakai, tombol Buka dan Lepas untuk pengguna, maupun bukti kehadiran (Network/GPS). Semua itu sudah dihapus.

## Deployment (sekali)

Jalur yang dipakai di server saat ini adalah pm2: first run, redeploy, rollback, PC kiosk, deploy jarak jauh, dan Cloudflared dijelaskan di [deploy-windows-pm2.md](deploy-windows-pm2.md), [deploy-windows-kiosk.md](deploy-windows-kiosk.md), [deploy-windows-remote.md](deploy-windows-remote.md), dan [deploy-windows-cloudflared.md](deploy-windows-cloudflared.md). Di jalur itu `.env` ada di `C:\loker-app\shared\.env`. Langkah di bawah adalah jalur alternatif dengan service WinSW (`deploy\windows\install.ps1`).

1. Pasang Node.js 24 LTS, lalu `corepack enable` (pnpm 12).
2. Salin repo ke PC, misalnya `C:\loker-nx`.
3. Isi `apps\web\.env` dari `apps\web\.env.example`. Semua pengaturan, termasuk PLC, ada di file ini:
   - `PUBLIC_BASE_URL`: alamat PC di Wi-Fi lokasi (dipakai tautan lupa password), misalnya `http://192.168.1.10:3000`. Beri PC IP statis atau reservasi DHCP.
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`: admin pertama.
   - PLC: `DRIVER=s7` dan `S7_HOST=<IP PLC>` (loker-nx menyambung ke PLC Siemens S7-1200/1500 lewat S7 PUT/GET, port 102; lihat Mode S7). `DRIVER=simulated` untuk uji tanpa perangkat keras. Pengaturan PLC juga bisa diisi belakangan di halaman Sistem.
4. PowerShell sebagai Administrator: `.\deploy\windows\harden.ps1`, lalu `.\deploy\windows\install.ps1`. Tidak ada port masuk yang dibuka untuk PLC: loker-nx yang menyambung keluar ke PLC di port 102. `install.ps1` membangun web dengan `pnpm nx run @loker/web:build` dan mendaftarkan service `loker-web`.
5. BIOS: nyala otomatis setelah listrik kembali.

### Catatan versi lama

Database lama dimigrasi otomatis saat start: akun lama tetap memakai email dan mendapat kolom NIM kosong (tabel `users` dibangun ulang supaya email boleh kosong, `user_version` naik satu; buat salinan `loker.db` dulu), pengguna lama mendapat barcode, pemakaian yang masih berjalan menjadi tahap `stored`, dan tabel status lama diganti nama menjadi `plc_status`. Variabel lingkungan yang sudah tidak ada tidak dibaca dan boleh dihapus dari `.env` (`PRESENCE_SECRET`, `QR_SECRET`, `KIOSK_TOKEN`, `WIFI_NAME`, `S7_DB`, `S7_CMD_OFFSET`, `S7_FB_OFFSET`, dan variabel PLC dari transport lama). `DRIVER` selain `simulated` dan `s7` ditolak: PLC runtime tidak start dan log menyebut `DRIVER=s7`. Tabel `plc_clients` tetap ada sebagai riwayat dan tidak dipakai.

### Daftar periksa sebelum serah terima

- [ ] `pm2 status` menunjukkan `loker-web` online (jalur pm2), atau `Get-Service loker-web` Running dengan startup Automatic (jalur WinSW).
- [ ] HP di Wi-Fi lokasi bisa membuka `PUBLIC_BASE_URL`.
- [ ] Dari HP: daftar akun, halaman Status menampilkan barcode.
- [ ] Di HMI: Simpan, scan barcode itu, pintu terbuka, tutup pintu: Status di HP menjadi "Barangmu tersimpan di ...". Ambil, scan, tutup pintu: loker kembali Tersedia.
- [ ] Cabut kabel PLC: dashboard menampilkan "perangkat offline" dalam 5 detik. Colok lagi: pulih tanpa restart.
- [ ] Restart PC: server hidup lagi tanpa disentuh.
- [ ] `data\backups\` berisi file setelah jam 02:00, atau jalankan backup manual sekali.
- [ ] Tidak ada file `.env` di repo git (`git status` bersih).
- [ ] Wi-Fi loker memakai client isolation, atau web sudah HTTPS (lihat Keamanan jaringan).
- [ ] Timer solenoid dan pelepas darurat sudah diuji di sisi PLC.
- [ ] Bila `DRIVER=s7`: PLC di jaringan terpisah, hanya PC loker-nx yang bisa menjangkau port 102 PLC (lihat Keamanan S7).

### Keamanan jaringan

- **HTTP polos bisa disadap.** Tanpa HTTPS, cookie sesi dan password lewat di Wi-Fi tanpa enkripsi. Siapa pun yang tersambung ke Wi-Fi yang sama (PSK bersama) bisa mencurinya dan memakai akun korban, termasuk akun admin. Minimal: nyalakan **client isolation** di access point dan pakai Wi-Fi khusus loker dengan password sendiri. Lebih baik: pasang HTTPS dan isi `PUBLIC_BASE_URL` dengan `https://...`; cookie otomatis jadi `Secure`.
- Web dijalankan lewat `apps\web\server.mjs`, bukan `next start`, supaya IP klien untuk rate limit (hanya berlaku untuk IP publik; kiosk dan LAN bebas limit, perintah admin loker tidak dibatasi) diambil dari koneksi dan tidak bisa dipalsukan lewat header `X-Forwarded-For`. Kalau ada reverse proxy di mesin yang sama (misalnya nginx di belakang tunnel), isi `TRUST_PROXY=true`: `X-Forwarded-For` hanya dipercaya dari koneksi loopback, dan aplikasi memakai `CF-Connecting-IP` (diisi Cloudflare, tidak bisa dipilih pengunjung) lebih dulu, lalu `X-Forwarded-For` pertama dari proxy lokal. Dengan Cloudflare Tunnel, service URL boleh langsung `http://localhost:3000` tanpa nginx. Tanpa itu semua klien terlihat sebagai IP proxy.
- Web menolak start di production bila `ADMIN_PASSWORD` masih berisi contoh.
- Service berjalan sebagai LocalSystem (bawaan WinSW). Untuk lokasi yang menuntut lebih, buat akun lokal tanpa hak admin, beri hak tulis hanya ke `data\`, lalu isi `<serviceaccount>` di `deploy\windows\loker-web.xml`.
- `install.ps1` memeriksa SHA256 WinSW sebelum memakainya.
- PLC runtime tidak membuka port apa pun di PC. Di mode `DRIVER=s7` loker-nx menyambung keluar ke PLC di port 102. S7 PUT/GET tidak punya autentikasi dan tidak dienkripsi: siapa pun yang bisa menjangkau port 102 PLC bisa membuka loker. Lihat Keamanan S7.

## Pekerjaan rutin

### Restart

- Jalur pm2: `pm2 restart loker-web --update-env`. Jalur WinSW: `Restart-Service loker-web`. Web dan PLC runtime restart bersama.
- Restart aman: perintah yang sedang dikirim ditutup sebagai gagal, lalu status pintu dibaca ulang dari PLC. Perintah yang menunggu lebih dari 15 detik kedaluwarsa dan tidak dieksekusi belakangan. Saat berhenti, PLC runtime menulis `Cmd` sekali lagi tanpa permintaan buka, lalu menutup koneksi S7.
- Restart PC: server hidup sendiri (task Loker Server di jalur pm2, service di jalur WinSW).

### Backup dan restore

- Otomatis jam 02:00 oleh PLC runtime ke `data\backups\loker-YYYYMMDD-HHmm.db` (`BACKUP_DIR`), 14 file terakhir disimpan (`BACKUP_KEEP`).
- Manual: `pnpm --filter @loker/plc-runtime backup` (membaca `apps\web\.env`).
- Salin folder `data\backups` ke flashdisk atau drive lain secara berkala.
- Restore: hentikan service `loker-web`, salin file backup menjadi `data\loker.db`, hapus `data\loker.db-wal` dan `data\loker.db-shm`, nyalakan lagi service.

### Halaman Sistem dan commissioning peta register

Menu **Sistem** (khusus admin, `/app/system`) dibagi menjadi empat tab (tab aktif ada di URL, `?tab=`):
- **Koneksi PLC**: badge PLC online atau offline, driver, alamat koneksi (`s7 host:port rack r slot s` atau `simulator`), byte Merker (`Store MB10, Take MB11, Door MB20, Occupied MB21, pulse 500 ms`), pertukaran terakhir (diperbarui tiap beberapa detik), dan error terakhir. Parameter koneksi diubah di form kartu ini (**Simpan dan mulai ulang**) atau di `.env`.
- **Loker**: daftar loker dengan slot tiap loker (0 sampai 5) dan tombol **Ubah slot**. Slot s adalah bit s di keempat byte Merker (lihat Mode S7). PLC loop memuat peta baru dalam 5 detik.
- **Uji PLC**: per loker bacaan langsung pintu (MB20) dan lampu (MB21), tombol Buka pintu, Hidupkan lampu, Matikan lampu, dan **Uji semua**. Bagian **Uji per slot** (dilipat) berisi **Baca pintu** (bit pintu per slot dari `MB20`, opsi **Baca tiap detik**) dan **Buka pintu** (satu pulse perintah buka: bit simpan, niat `open`, tidak bergantung pada `MB21`) untuk slot yang punya loker. Di simulator alat yang sama bekerja pada pintu simulasi. Ditolak selama PLC loop tidak berjalan.
- **Bantuan HMI**: kontak yang tampil di layar Bantuan.

Langkah commissioning di lokasi (mode `s7`):
1. Pastikan tab Koneksi PLC menampilkan PLC online dan pertukaran terakhir maju. Kalau offline, baca error terakhir dan cocokkan dengan tabel di [spesifikasi-s7-plc.md](spesifikasi-s7-plc.md) bagian 12 (misalnya `bad quality` memuat kode S7 dan petunjuknya; jalankan `pnpm s7:probe` seperti di bagian 12.1; `command bit ... could NOT be cleared` berarti bit perintah mungkin tertinggal 1 di PLC).
2. Di tab Uji PLC, Uji per slot, Baca pintu: nyalakan Baca tiap detik. Buka pintu satu per satu dengan kunci manual dan catat slot yang berubah.
3. Di Buka pintu, kirim perintah ke tiap slot dan lihat pintu mana yang terbuka.
4. Bila ada loker yang tertukar, betulkan lewat Ubah slot di tab Loker. Untuk menukar slot dua loker, pindahkan salah satunya ke slot kosong dulu. Bila keenam slot terpakai, yang ditukar adalah kabel atau urutan loker di program PLC.
5. Uji tiap loker: Buka pintu dari tabel loker di Kelola, lalu satu putaran Simpan dan Ambil lewat scan di HMI.

### Email (SMTP)

Isi `SMTP_*` dan `MAIL_FROM` di `apps\web\.env`, lalu `Restart-Service loker-web`. Tanpa `SMTP_HOST`, email mati dan sistem tetap jalan.
- **Lupa password**: tombol di halaman masuk. Tautan berlaku 30 menit dan sekali pakai. Butuh `PUBLIC_BASE_URL`.
- **Alert PLC**: semua admin menerima email bila PLC offline lebih dari `ALERT_AFTER_MS` (default 1 menit), dan sekali lagi saat PLC kembali. Dikirim oleh PLC runtime. Kalau service atau PC mati (atau listrik padam), tidak ada email sama sekali.
- Untuk uji di PC pengembang: jalankan Papercut SMTP, isi `SMTP_HOST=localhost` dan `SMTP_PORT=25`. Semua email tertangkap di Papercut, tidak ada yang keluar ke internet.
- Kalau email tidak sampai, cek log `loker-web` (`alert email failed` atau `[mail]`).

### Mengelola loker dan pengguna

Masuk sebagai admin. Jumlah loker tetap 6 (tidak ada form tambah loker); melepas, membuka, dan menonaktifkan loker serta mengelola pengguna ada di halaman Kelola. Loker tidak bisa ditetapkan dari web: pemakaian selalu dimulai dengan scan Simpan di HMI.
- Tombol di tabel Kelola: **Buka pintu** hanya menggerakkan solenoid (tidak mengubah pemakai, tahap, atau status loker); **Lepas loker** mengakhiri pemakaian; **Nonaktifkan** mematikan loker.
- Tab **Uji PLC** (halaman Sistem): per loker, bacaan langsung pintu (M20) dan lampu (M21), tombol Buka pintu, Hidupkan lampu, Matikan lampu, dan **Uji semua** (loker kosong: buka, cek lampu menyala, matikan, cek lampu mati; loker yang sedang dipakai dilewati). Perintah uji tidak mengubah data loker. Di PLC, lampu hanya mengikuti perintah simpan (M10, sama dengan buka pintu) dan ambil (M11), dan keduanya ikut menggerakkan solenoid, jadi lampu tidak bisa dinyalakan atau dimatikan tanpa pintu terbuka sebentar.
- Ganti loker rusak: Nonaktifkan (harus dilepas dulu bila sedang dipakai). Aktifkan lagi setelah diperbaiki.
- Lepas paksa atau buka pintu: tombol Lepas dan Buka di tabel loker (halaman Kelola). Kolom Tahap menunjukkan Menyimpan, Tersimpan, atau Mengambil.
- Barcode hilang atau tersebar: tab Pengguna, **Barcode baru** (ada konfirmasi). Barcode lama langsung tidak berlaku, loker yang sedang dipakai tetap milik pengguna itu. Tabel pengguna bisa dicari dengan nama, NIM, email, atau barcode.
- Jadikan admin: tab Pengguna. Admin terakhir tidak bisa diturunkan.
- Pengguna lupa password dan email tidak aktif, atau akunnya hanya memakai NIM (tidak ada email untuk tautan): tab Pengguna, Reset password. Sistem menampilkan password sementara sekali saja; berikan ke pengguna. Pengguna dikeluarkan dari semua perangkat dan wajib membuat password baru saat masuk.
- Nonaktifkan akun: tab Pengguna, Nonaktifkan. Pengguna tidak bisa masuk dan semua sesinya diputus; riwayat dan audit tetap ada. Harus lepas lokernya dulu bila sedang dipakai. Akunmu sendiri dan admin aktif terakhir tidak bisa dinonaktifkan.
- Setiap pengguna bisa mengganti password sendiri di menu Akun. Perangkat lain yang masih masuk akan dikeluarkan.

### Membaca audit log

Tab Audit menampilkan 100 kejadian terakhir: siapa, aksi, loker, hasil. Aksi penting:

| Aksi | Arti |
|---|---|
| `login` denied | Password salah, atau NIM atau email tidak dikenal |
| `scan_assign` ok / denied | Scan Simpan: loker ditetapkan dan dibuka (denied = loker pilihan sudah dipakai atau semua penuh) |
| `scan_reopen` | Scan Simpan lagi sebelum pintu tertutup, pintu dibuka ulang |
| `scan_retrieve` | Scan Ambil, loker dibuka untuk mengambil barang |
| `scan_denied` | Barcode tidak dikenal atau milik akun nonaktif. Scan yang ditolak karena PLC offline atau batas laju tidak dicatat |
| `door_stored` | Pintu tertutup setelah Simpan, barang tersimpan |
| `door_released` | Pintu tertutup setelah Ambil, loker dilepas |
| `admin_release` | Admin melepas paksa loker |
| `barcode_regenerate` | Admin membuat barcode baru untuk pengguna (detail = email) |
| `unlock_request` ok / denied | Admin menekan Buka di tabel loker, ditolak bila bukan admin, loker nonaktif, atau perangkat offline |
| `unlock_done`, `unlock_failed` | Hasil dari PLC loop |
| `unlock_expired` | PLC loop tidak mengambil perintah dalam 15 detik |
| `locker_rewire` | Slot (coil) loker diubah |
| `io_write_coil` | Admin mengirim satu pulse perintah simpan/buka untuk satu slot dari halaman Sistem (nama aksi tetap dari versi pertama) |
| `io_pulse_take` | Admin mengirim satu pulse perintah ambil (matikan lampu) untuk satu slot dari tab Uji PLC |
| `password_reset_request` ok / denied | Permintaan tautan lupa password (denied = email tidak terdaftar) |
| `password_reset` | Password diganti lewat tautan, semua sesi pengguna itu keluar |
| `password_change` ok / denied | Pengguna mengganti password sendiri (denied = password lama salah) |
| `admin_password_reset` | Admin membuat password sementara untuk pengguna |
| `user_disable`, `user_enable` | Akun dinonaktifkan atau diaktifkan lagi |
| `login` denied, detail `disabled` | Akun nonaktif mencoba masuk dengan password benar |

Audit lengkap ada di tabel `audit_log` pada `data\loker.db`.

## Mode S7 (Siemens PUT/GET, bit Merker)

loker-nx menjadi S7 client yang aktif: PLC runtime di service `loker-web` menyambung ke CPU Siemens S7-1200/1500 di TCP port 102 (rack 0, slot 1), tiap `POLL_MS` membaca byte Merker pintu dan terisi, dan menulis bit Merker perintah saat ada perintah buka. PLC tidak memakai `MB_CLIENT` atau `TCON`, tidak perlu tahu alamat PC, dan **tidak ada data block** (jadi "Optimized block access" tidak berpengaruh).

Spesifikasi untuk programmer PLC (peta alamat, pulse perintah, pengaturan TIA Portal wajib, keamanan, uji bangku dengan Wireshark) ada di [spesifikasi-s7-plc.md](spesifikasi-s7-plc.md); program SCL (belum pernah dikompilasi di TIA Portal) di `docs/plc/`.

### Pengaturan

Di halaman Sistem (tab Koneksi PLC, Simpan dan mulai ulang) atau di `.env` lalu restart server. Nilai di halaman Sistem menimpa `.env`.

| Variabel | Default | Arti |
|---|---|---|
| `DRIVER` | `simulated` | Isi `s7` |
| `S7_HOST` | kosong | IP PLC. Wajib untuk `s7` |
| `S7_PORT` | `102` | Port S7 (ISO-on-TCP) |
| `S7_RACK`, `S7_SLOT` | `0`, `1` | Rack dan slot CPU (S7-1200/1500) |
| `S7_STORE_BYTE`, `S7_TAKE_BYTE` | `10`, `11` | Byte Merker perintah simpan dan ambil (loker-nx menulis) |
| `S7_DOOR_BYTE`, `S7_OCCUPIED_BYTE` | `20`, `21` | Byte Merker pintu (0 = terbuka, 1 = tertutup) dan terisi (PLC menulis) |
| `S7_DOOR_OPEN_LEVEL` | `0` | Nilai bit pintu yang berarti terbuka (0 atau 1). PLC asli: 0 |
| `S7_PULSE_MS` | `500` | Lama bit perintah ditahan 1 (50 sampai 10000) |
| `S7_DOOR_DEBOUNCE_MS` | `500` | Perubahan pintu dihitung setelah dibaca sama selama ini, supaya pantulan saklar tidak jadi event palsu (0 sampai 5000, 0 = mati) |
| `S7_TIMEOUT_MS` | `2000` | Batas waktu tiap connect, baca, dan tulis |
| `DOOR_OPEN_WARN_S` | `60` | Pintu terbuka selama ini membuat HMI menampilkan peringatan dan menolak scan (10 sampai 3600). Dibaca langsung, tanpa restart; tidak ada di halaman Sistem |
| `DOOR_CLEAR_HOLD_S` | `3` | Peringatan hilang setelah semua pintu tertutup selama ini (0 sampai 60) |
| `POLL_MS` | `200` | Interval satu pertukaran (baca `MB20` dan `MB21`) |

Keempat nomor byte harus berbeda (0 sampai 65534). Pengaturan lama `S7_DB`, `S7_CMD_OFFSET`, `S7_FB_OFFSET` (protokol data block) tidak dibaca lagi: baris yang tersimpan di halaman Sistem diabaikan dan dihapus saat Save berikutnya, variabel di `.env` boleh dihapus.

### Merker dan perilaku

| Byte | Alamat default | Ditulis oleh | Isi |
|---|---|---|---|
| perintah simpan | `MB10` | loker-nx | bit s = perintah simpan loker slot s |
| perintah ambil | `MB11` | loker-nx | bit s = perintah ambil loker slot s |
| pintu | `MB20` | PLC | bit s = 0 bila pintu slot s terbuka, 1 bila tertutup |
| terisi | `MB21` | PLC | bit s = 1 bila loker slot s terisi |

Slot s = kolom slot loker (0 sampai 5, loker n = s + 1).

- Tiap pertukaran membaca `MB20` dan `MB21` dalam satu request S7 dan memecahnya menjadi bit per loker.
- Bit perintah dipilih dari niat aplikasi, tidak pernah dari `MB21`: scan Simpan serta Buka dari admin dan alat uji memakai bit simpan (`MB10`), scan Ambil dan Lepas dari admin memakai bit ambil (`MB11`). Bit ditulis 1, ditahan `S7_PULSE_MS`, lalu ditulis 0 (satu bit per tulis, bit lain di byte yang sama tidak disentuh). Perintah selesai bila bit kembali 0. Tidak ada ack dari PLC.
- Pulse loker yang sama berjalan satu per satu; loker yang berbeda boleh bersamaan.
- Bit perintah yang tertinggal 1 adalah masalah keselamatan: menulis 0 diulang 3 kali, lalu error keras (`command bit M10.3 could NOT be cleared ...`) tampil di Error terakhir dan log, perintah baru untuk loker itu ditolak, dan menulis 0 dicoba lagi di tiap pertukaran. Semua 12 bit perintah ditulis 0 saat menyambung (ulang) dan saat service berhenti dengan rapi.
- Pintu yang berubah dibaca sama selama `S7_DOOR_DEBOUNCE_MS` baru dihitung (pantulan saklar tidak membuat event). Bacaan pertama setelah menyambung langsung dihitung. Saat PLC putus dan pulih, event pintu hanya ditulis bila keadaan pintu benar-benar berbeda dari yang terakhir diketahui. Detail dan bukti di [spesifikasi-s7-plc.md](spesifikasi-s7-plc.md) bagian 5.2.
- Perubahan pintu didorong langsung ke halaman yang terbuka (SSE) dalam sekitar 0,1 detik setelah filter; layar HMI memperbarui setiap 1 detik.
- Saat PLC offline, Buka langsung gagal dengan kode `offline`.
- PLC offline begitu satu baca atau tulis S7 gagal (Error terakhir berisi alasannya), lalu PLC runtime menyambung ulang setelah 1, 2, 4, 8, lalu tiap 10 detik. Event `plc_offline`, status pintu "?", dan alert email bekerja seperti biasa.
- Tanpa sinyal heartbeat tambahan, CPU di mode STOP tetap menjawab PUT/GET, jadi PLC tidak ditandai offline karena itu (sinyal tambahan: spesifikasi bagian 5.1).
- Loker dengan slot di luar 0 sampai 5 (data lama) membuat peta loker tidak dimuat; halaman Sistem menampilkan peringatan sampai slotnya dipindah.

### Memasang dan memeriksa di server Windows

1. Deploy lewat jalur pm2 ([deploy-windows-remote.md](deploy-windows-remote.md): `deploy-remote.ps1`). Di jalur WinSW: `git pull`, `pnpm install`, `pnpm nx run @loker/web:build`, lalu `Restart-Service loker-web`.
2. Di halaman Sistem, tab Koneksi PLC: Mode koneksi Siemens S7, alamat PLC, rack 0, slot 1, byte Merker 10/11/20/21, lama pulsa 500, Simpan dan mulai ulang.
3. Periksa dari PC yang satu jaringan dengan PLC (hanya membaca, tidak pernah menulis): `pnpm s7:probe -- --host <IP PLC>`. Harus ada empat baris `OK` (`MB10`, `MB11`, `MB20`, `MB21`) dan `result: OK`. Baris `FAIL` memuat petunjuk dari kode return S7 (bagian 12.1 spesifikasi).

### Keamanan S7

- S7 PUT/GET tidak punya login dan tidak dienkripsi. Siapa pun yang bisa menjangkau port 102 PLC bisa membaca dan menulis Merker, artinya bisa membuka loker.
- PLC harus di switch atau VLAN sendiri bersama PC loker-nx saja, tidak terjangkau dari Wi-Fi pengguna atau jaringan kantor. Bila switch mendukung ACL, izinkan TCP 102 ke PLC hanya dari IP PC loker-nx.
- Jangan pernah forward atau port-map port 102 PLC di router, dan jangan sambungkan jaringan PLC ke internet.
- PC loker-nx tidak membuka port masuk untuk PLC; `harden.ps1` tidak punya aturan PLC dan menghapus aturan firewall masuk lama untuk PLC bila ada.

## Skenario kegagalan

| Kejadian | Yang terjadi | Tindakan |
|---|---|---|
| Listrik mati | Pintu mengikuti perilaku solenoid (fail-secure atau fail-safe, keputusan pelanggan). Software tidak bisa membuka pintu. | Pelepas darurat manual. Setelah listrik kembali PC nyala sendiri (BIOS) dan server hidup sendiri. |
| Proses `loker-web` mati | Pengguna tidak bisa login, scan di HMI tidak berjalan, pintu tidak dipantau. Perintah lama kedaluwarsa. Tidak ada email. | pm2 (atau service WinSW) menghidupkannya lagi otomatis. Cek log di `C:\loker-app\logs\` atau `data\logs\`. |
| PLC loop berhenti, web masih jalan | Scan di HMI, Buka dari Kelola, dan alat uji I/O ditolak dengan "perangkat offline" (heartbeat lebih dari 5 detik). Tidak ada loker yang ditetapkan selama itu. | Cek log `loker-web`, lalu restart server. |
| Dua proses memakai database yang sama (misalnya dev server yang lupa dimatikan) | Proses kedua tidak menjalankan PLC loop dan menulis log `another PLC runtime is active on this database, standing by` sampai proses pertama berhenti atau diam 5 detik. | Matikan proses yang tidak dipakai. |
| PLC tercabut atau mati | Event `plc_offline`, semua pintu tampil "?". Scan di HMI ditolak dengan "perangkat offline" sebelum loker dipilih, jadi tidak ada loker yang ditetapkan; Buka dari admin gagal dengan kode `offline`. Admin menerima email setelah `ALERT_AFTER_MS` bila SMTP aktif. | Colok lagi, PLC runtime menyambung ulang sendiri. |
| Disk penuh | SQLite gagal menulis, web menjawab error. | Hapus backup lama dan log di `data\`. |
| SMTP mati | Lupa password menampilkan "Email gagal dikirim", alert PLC hanya tercatat di log. Fungsi loker tidak terpengaruh. | Cek server SMTP dan isian `SMTP_*`. |
| Pintu tidak pernah tertutup, atau sensor pintu rusak | Tahap tertahan di Menyimpan atau Mengambil; monitor menampilkan loker itu di Perlu perhatian. Tidak ada batas waktu yang melepasnya. | Tutup pintunya. Kalau sensor rusak atau pengguna sudah pergi: Lepas di Kelola, lalu Nonaktifkan sampai diperbaiki. |
| Pintu terbuka lebih dari `DOOR_OPEN_WARN_S` | Layar HMI (web dan VB) menampilkan "Ada pintu yang belum tertutup, mohon ditutup" dengan label loker, scan ditolak (423 `door_open`), dan tabel Kelola menandai "Pintu belum tertutup". Hilang sendiri setelah semua pintu tertutup stabil. | Tutup pintunya. Kalau sensor rusak: Nonaktifkan loker itu tidak menghilangkan peringatan, perbaiki sensornya atau atur ulang alamat pintu. |
| Barcode pengguna hilang atau dipakai orang lain | Siapa pun yang memegang barcode itu bisa scan Ambil. | Barcode baru di tab Pengguna; yang lama langsung mati. |
| Jam PC salah | Sesi habis terlalu cepat atau lambat, waktu di audit dan monitor salah. | Cek `w32tm /query /status`. |

## Mode demo tanpa perangkat keras

Di laptop pengembang: `pnpm install`, lalu `pnpm demo`. Satu proses jalan: web di `http://localhost:3000` dengan PLC runtime memakai simulator: pintu terbuka saat ada perintah buka dan tertutup sendiri setelah 5 detik. Admin demo `admin@loker.local` / `admin12345`.

Pada database kosong, demo menambahkan enam loker dan delapan pengguna `demo1` sampai `demo8@loker.local` (password `demo-12345`, atau `DEMO_PASSWORD`) lewat scan sungguhan dengan jam mundur: A01 dan A02 tersimpan, A03 sedang menyimpan, A04 sedang mengambil, A05 sudah dipakai dan dilepas, A06 belum pernah dipakai. Data demo hanya ditambahkan selama belum ada pengguna selain admin.
