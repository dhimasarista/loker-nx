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
- [ ] Timer solenoid dan pelepas darurat sudah diuji di sisi PLC.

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

### Mengelola loker dan pengguna

Masuk sebagai admin, buka Dashboard, tab Loker atau Pengguna.
- Tambah loker: isi ID, label, nomor coil, dan nomor input pintu sesuai peta register PLC. Gateway memuat peta baru dalam 5 detik.
- Ganti loker rusak: Nonaktifkan (harus dilepas dulu bila sedang dipakai). Aktifkan lagi setelah diperbaiki.
- Tetapkan loker ke pengguna atau lepas paksa: tombol di tabel loker.
- Jadikan admin: tab Pengguna. Admin terakhir tidak bisa diturunkan.

### Membaca audit log

Tab Audit menampilkan 100 kejadian terakhir: siapa, aksi, loker, hasil. Aksi penting:

| Aksi | Arti |
|---|---|
| `login` denied | Password salah atau email tidak dikenal |
| `book`, `release`, `admin_assign`, `admin_release` | Perubahan pemakaian loker |
| `unlock_request` ok / denied | Permintaan buka, ditolak bila bukan pemilik, loker nonaktif, atau perangkat offline |
| `unlock_done`, `unlock_failed` | Hasil dari gateway |
| `unlock_expired` | Gateway tidak mengambil perintah dalam 15 detik |
| `assignment_expired` | Masa pakai habis, loker kembali tersedia |

Audit lengkap ada di tabel `audit_log` pada `data\loker.db`.

## Skenario kegagalan

| Kejadian | Yang terjadi | Tindakan |
|---|---|---|
| Listrik mati | Pintu mengikuti perilaku solenoid (fail-secure atau fail-safe, keputusan pelanggan). Software tidak bisa membuka pintu. | Pelepas darurat manual. Setelah listrik kembali PC nyala sendiri (BIOS) dan service hidup. |
| Gateway mati | Web menolak Buka dengan "perangkat offline" (heartbeat lebih dari 5 detik). Perintah lama kedaluwarsa. | Service restart otomatis. Cek `data\logs\loker-gateway*.log`. |
| Web mati | Pengguna tidak bisa login atau membuka. Gateway tetap memantau pintu. | Service restart otomatis. |
| PLC tercabut atau mati | Event `plc_offline`, semua pintu tampil "?", Buka ditolak. | Colok lagi, gateway menyambung ulang sendiri. |
| Kiosk tertutup | Loker tetap bisa dipakai oleh yang presence-nya masih berlaku (10 menit). | Jalankan ulang dari shortcut atau login ulang akun kiosk. |
| Disk penuh | SQLite gagal menulis, web menjawab error. | Hapus backup lama dan log di `data\`. |
| Jam PC salah | Token QR dan sesi kedaluwarsa terlalu cepat atau lambat. | Cek `w32tm /query /status`. |

## Mode demo tanpa perangkat keras

Di laptop pengembang: `pnpm install`, lalu `pnpm demo`. Web jalan di `http://localhost:3000` dan gateway memakai simulator: pintu terbuka saat Buka ditekan dan tertutup sendiri setelah 5 detik. Admin demo `admin@loker.local` / `admin12345`. Jalankan kiosk dengan `pnpm nx run kiosk:run -- --dart-define=KIOSK_TOKEN=dev-only-kiosk-token-not-for-production-01` (token default development dari web).
