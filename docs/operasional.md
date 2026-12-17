# Panduan operasional loker-nx

Untuk operator di lokasi dan untuk serah terima. Semua perintah dijalankan dari root repo di PC lokasi kecuali disebut lain.

## Komponen yang berjalan

| Proses | Bentuk | Tugas |
|---|---|---|
| `loker-web` | Windows service (WinSW) | Web di port 3000: login, dashboard, API, SSE |
| `loker-gateway` | Windows service (WinSW) | Ambil perintah dari SQLite, kirim ke PLC lewat Modbus, baca sensor pintu, backup malam |
| Kiosk | Aplikasi Flutter, auto-start saat login | Layar status loker dan QR |
| `data\loker.db` | File SQLite (WAL) | Satu-satunya database, juga jalur perintah antara web dan gateway |

Cek status service: `Get-Service loker-*`. Log ada di `data\logs\`.

## Deployment (sekali)

1. Pasang Node.js 24 LTS, lalu `corepack enable` (pnpm 12).
2. Salin repo ke PC, misalnya `C:\loker-nx`.
3. Isi `apps\web\.env` dan `apps\gateway\.env` dari `.env.example` masing-masing:
   - `QR_SECRET` dan `KIOSK_TOKEN`: string acak minimal 32 karakter. Buat dengan `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
   - `PUBLIC_BASE_URL`: alamat PC di Wi-Fi lokasi, misalnya `http://192.168.1.10:3000`. Beri PC IP statis atau reservasi DHCP.
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`: admin pertama.
   - Gateway: `DRIVER=modbus` dan `MODBUS_*` sesuai PLC.
4. PowerShell sebagai Administrator: `.\deploy\windows\harden.ps1`, lalu `.\deploy\windows\install.ps1`.
5. Kiosk: salin hasil `flutter build windows --release` (`apps\kiosk\build\windows\x64\runner\Release\`) ke `C:\loker-kiosk`, isi `kiosk.json` di sebelah exe (`LOKER_API_BASE`, `KIOSK_TOKEN`), buat shortcut di `shell:startup`.
6. Auto-login akun kiosk (`netplwiz`). BIOS: nyala otomatis setelah listrik kembali.

### Daftar periksa sebelum serah terima

- [ ] `Get-Service loker-*` keduanya Running, startup Automatic.
- [ ] HP di Wi-Fi lokasi bisa membuka `PUBLIC_BASE_URL`.
- [ ] Kiosk menampilkan loker dan QR. Pindai QR dari HP, login, Pakai, Buka: pintu terbuka.
- [ ] Cabut kabel PLC: kiosk dan dashboard menampilkan "perangkat offline" dalam 5 detik. Colok lagi: pulih tanpa restart.
- [ ] Restart PC: semua hidup lagi tanpa disentuh, kiosk tampil layar penuh.
- [ ] `data\backups\` berisi file setelah jam 02:00, atau jalankan backup manual sekali.
- [ ] Tidak ada file `.env` di repo git (`git status` bersih).
- [ ] Wi-Fi loker memakai client isolation, atau web sudah HTTPS (lihat Keamanan jaringan).
- [ ] Timer solenoid dan pelepas darurat sudah diuji di sisi PLC.

### Keamanan jaringan

- **HTTP polos bisa disadap.** Tanpa HTTPS, cookie sesi dan password lewat di Wi-Fi tanpa enkripsi. Siapa pun yang tersambung ke Wi-Fi yang sama (PSK bersama) bisa mencurinya dan memakai akun korban, termasuk akun admin. Minimal: nyalakan **client isolation** di access point dan pakai Wi-Fi khusus loker dengan password sendiri. Lebih baik: pasang HTTPS dan isi `PUBLIC_BASE_URL` dengan `https://...`; cookie otomatis jadi `Secure`.
- Web dijalankan lewat `apps\web\server.mjs`, bukan `next start`, supaya IP klien untuk rate limit diambil dari koneksi dan tidak bisa dipalsukan lewat header `X-Forwarded-For`. Kalau kelak ada reverse proxy di depan web, file ini perlu disesuaikan.
- Web menolak start di production bila `QR_SECRET`, `KIOSK_TOKEN`, atau `ADMIN_PASSWORD` masih berisi contoh.
- Kedua service berjalan sebagai LocalSystem (bawaan WinSW). Untuk lokasi yang menuntut lebih, buat akun lokal tanpa hak admin, beri hak tulis hanya ke `data\`, lalu isi `<serviceaccount>` di `deploy\windows\loker-*.xml`.
- `install.ps1` memeriksa SHA256 WinSW sebelum memakainya.

## Pekerjaan rutin

### Restart

- Satu service: `Restart-Service loker-web` atau `Restart-Service loker-gateway`.
- Restart gateway aman: perintah yang sedang dikirim ditutup sebagai gagal, lalu status pintu dibaca ulang dari PLC. Perintah yang menunggu lebih dari 15 detik kedaluwarsa dan tidak dieksekusi belakangan.
- Restart PC: service dan kiosk hidup sendiri.

### Backup dan restore

- Otomatis jam 02:00 ke `data\backups\loker-YYYYMMDD-HHmm.db`, 14 file terakhir disimpan.
- Manual: `pnpm --filter @loker/gateway backup`.
- Salin folder `data\backups` ke flashdisk atau drive lain secara berkala.
- Restore: hentikan kedua service, salin file backup menjadi `data\loker.db`, hapus `data\loker.db-wal` dan `data\loker.db-shm`, nyalakan lagi service.

### Halaman Sistem dan commissioning peta register

Menu **Sistem** (khusus admin, `/app/system`) berisi:
- **Koneksi PLC**: status gateway dan PLC, driver, alamat koneksi (`tcp host:port` atau `rtu COMx baud`), unit ID, error Modbus terakhir. Parameter koneksi tetap diatur di `apps\gateway\.env`, lalu `Restart-Service loker-gateway`.
- **Peta register**: coil dan input pintu tiap loker, dengan tombol Ubah alamat. Gateway memuat peta baru dalam 5 detik.
- **Alat uji I/O**: baca input (FC02) dan pulse coil (FC05) di alamat mana pun, termasuk yang belum dipetakan.

Langkah commissioning di lokasi:
1. Pastikan Koneksi PLC menampilkan PLC online. Kalau offline, baca Error terakhir (timeout biasanya berarti IP, port, atau kabel; `illegal data address` berarti alamat di luar area PLC).
2. Di Baca input, isi rentang alamat dari programmer PLC, nyalakan Pantau tiap detik. Buka pintu satu per satu dengan kunci manual dan catat alamat yang jadi ON.
3. Di Pulse coil, kirim ON ke tiap alamat coil dan lihat pintu mana yang terbuka.
4. Isi hasilnya lewat Ubah alamat (loker yang sudah ada) atau Dashboard, tab Loker (loker baru). Untuk menukar alamat dua loker, pindahkan salah satunya ke alamat kosong dulu.
5. Uji tombol Buka dari HP untuk tiap loker.

Alamat di sini adalah alamat protokol Modbus (mulai dari 0). Kalau programmer PLC memberi alamat gaya 00001/10001, kurangi 1 dan buang digit awalnya.

### Email (SMTP)

Isi `SMTP_*` dan `MAIL_FROM` dengan nilai yang sama di `apps\web\.env` dan `apps\gateway\.env`, lalu restart kedua service. Tanpa `SMTP_HOST`, email mati dan sistem tetap jalan.
- **Lupa password**: tombol di halaman masuk. Tautan berlaku 30 menit dan sekali pakai. Butuh `PUBLIC_BASE_URL`.
- **Alert PLC**: semua admin menerima email bila PLC offline lebih dari `ALERT_AFTER_MS` (default 1 menit), dan sekali lagi saat PLC kembali. Dikirim oleh gateway.
- **Alert gateway mati**: web memeriksa heartbeat gateway tiap 10 detik. Bila berhenti lebih dari `ALERT_AFTER_MS`, semua admin menerima email, dan sekali lagi saat gateway hidup. Kalau web juga mati (PC mati atau listrik padam), tidak ada email sama sekali.
- **Pengingat masa pakai**: web mengirim satu email ke pengguna sekitar 24 jam sebelum masa pakai habis (rental 1 hari langsung dapat). Kalau pengiriman gagal, dicoba lagi tiap menit. Pengguna bisa menekan Perpanjang di dashboard, maksimal sisa waktu 30 hari; setelah diperpanjang, pengingat dikirim lagi mendekati waktu berakhir yang baru.
- Untuk uji di PC pengembang: jalankan Papercut SMTP, isi `SMTP_HOST=localhost` dan `SMTP_PORT=25`. Semua email tertangkap di Papercut, tidak ada yang keluar ke internet.
- Kalau email tidak sampai, cek log `loker-gateway` (`alert email failed`) atau log `loker-web` (`[mail]`).

### Mengelola loker dan pengguna

Masuk sebagai admin, buka Dashboard, tab Loker atau Pengguna.
- Tambah loker: isi ID, label, nomor coil, dan nomor input pintu sesuai peta register PLC. Gateway memuat peta baru dalam 5 detik.
- Ganti loker rusak: Nonaktifkan (harus dilepas dulu bila sedang dipakai). Aktifkan lagi setelah diperbaiki.
- Tetapkan loker ke pengguna atau lepas paksa: tombol di tabel loker.
- Jadikan admin: tab Pengguna. Admin terakhir tidak bisa diturunkan.
- Pengguna lupa password dan email tidak aktif: tab Pengguna, Reset password. Sistem menampilkan password sementara sekali saja; berikan ke pengguna. Pengguna dikeluarkan dari semua perangkat dan wajib membuat password baru saat masuk.
- Nonaktifkan akun: tab Pengguna, Nonaktifkan. Pengguna tidak bisa masuk dan semua sesinya diputus; riwayat dan audit tetap ada. Harus lepas lokernya dulu bila sedang dipakai. Akunmu sendiri dan admin aktif terakhir tidak bisa dinonaktifkan.
- Setiap pengguna bisa mengganti password sendiri di menu Akun. Perangkat lain yang masih masuk akan dikeluarkan.

### Membaca audit log

Tab Audit menampilkan 100 kejadian terakhir: siapa, aksi, loker, hasil. Aksi penting:

| Aksi | Arti |
|---|---|
| `login` denied | Password salah atau email tidak dikenal |
| `book`, `release`, `extend`, `admin_assign`, `admin_release` | Perubahan pemakaian loker (`extend` = pengguna memperpanjang, detail `+N hari`) |
| `unlock_request` ok / denied | Permintaan buka, ditolak bila bukan pemilik, loker nonaktif, atau perangkat offline |
| `unlock_done`, `unlock_failed` | Hasil dari gateway |
| `unlock_expired` | Gateway tidak mengambil perintah dalam 15 detik |
| `assignment_expired` | Masa pakai habis, loker kembali tersedia |
| `locker_rewire` | Alamat coil atau input pintu loker diubah |
| `io_write_coil` | Admin mengirim pulse coil dari halaman Sistem |
| `password_reset_request` ok / denied | Permintaan tautan lupa password (denied = email tidak terdaftar) |
| `password_reset` | Password diganti lewat tautan, semua sesi pengguna itu keluar |
| `password_change` ok / denied | Pengguna mengganti password sendiri (denied = password lama salah) |
| `admin_password_reset` | Admin membuat password sementara untuk pengguna |
| `user_disable`, `user_enable` | Akun dinonaktifkan atau diaktifkan lagi |
| `login` denied, detail `disabled` | Akun nonaktif mencoba masuk dengan password benar |

Audit lengkap ada di tabel `audit_log` pada `data\loker.db`.

## Skenario kegagalan

| Kejadian | Yang terjadi | Tindakan |
|---|---|---|
| Listrik mati | Pintu mengikuti perilaku solenoid (fail-secure atau fail-safe, keputusan pelanggan). Software tidak bisa membuka pintu. | Pelepas darurat manual. Setelah listrik kembali PC nyala sendiri (BIOS) dan service hidup. |
| Gateway mati | Web menolak Buka dengan "perangkat offline" (heartbeat lebih dari 5 detik). Perintah lama kedaluwarsa. Admin menerima email setelah `ALERT_AFTER_MS` bila SMTP aktif. | Service restart otomatis. Cek `data\logs\loker-gateway*.log`. |
| Web mati | Pengguna tidak bisa login atau membuka. Gateway tetap memantau pintu. | Service restart otomatis. |
| PLC tercabut atau mati | Event `plc_offline`, semua pintu tampil "?", Buka ditolak. | Colok lagi, gateway menyambung ulang sendiri. |
| Kiosk tertutup | Loker tetap bisa dipakai oleh yang presence-nya masih berlaku (10 menit). | Jalankan ulang dari shortcut atau login ulang akun kiosk. |
| Disk penuh | SQLite gagal menulis, web menjawab error. | Hapus backup lama dan log di `data\`. |
| SMTP mati | Lupa password menampilkan "Email gagal dikirim", alert PLC hanya tercatat di log. Fungsi loker tidak terpengaruh. | Cek server SMTP dan isian `SMTP_*`. |
| Jam PC salah | Token QR dan sesi kedaluwarsa terlalu cepat atau lambat. | Cek `w32tm /query /status`. |

## Mode demo tanpa perangkat keras

Di laptop pengembang: `pnpm install`, lalu `pnpm demo`. Web jalan di `http://localhost:3000` dan gateway memakai simulator: pintu terbuka saat Buka ditekan dan tertutup sendiri setelah 5 detik. Admin demo `admin@loker.local` / `admin12345`. Jalankan kiosk dengan `pnpm nx run kiosk:run -- --dart-define=KIOSK_TOKEN=dev-only-kiosk-token-not-for-production-01` (token default development dari web).
