# Panduan operasional loker-nx

Untuk operator di lokasi dan untuk serah terima. Semua perintah dijalankan dari root repo di PC lokasi kecuali disebut lain.

## Komponen yang berjalan

| Proses | Bentuk | Tugas |
|---|---|---|
| `loker-web` | Windows service (WinSW) | Satu proses: web di port 3000 (login, dashboard, API, SSE) dan PLC runtime di dalamnya (ambil perintah dari SQLite, kirim ke PLC lewat Modbus, baca sensor pintu, backup malam) |
| `data\loker.db` | File SQLite (WAL) | Satu-satunya database, juga jalur perintah antara web dan PLC loop |

PLC adalah satu-satunya perangkat yang dikendalikan. Di lokasi ada juga layar HMI dengan scanner barcode USB (lihat Alur pemakaian). Cek status service: `Get-Service loker-web`. Log ada di `data\logs\loker-web*.log`. Saat start, log menulis baris `PLC runtime starting` berisi driver, endpoint, alamat listen (`none` bila tidak ada port yang dibuka), dan `pollMs`. Pengaturan PLC yang tidak valid dicatat di log, web tetap jalan, dan PLC tampil "status tidak terbaca".

## Alur pemakaian

Tidak ada pemesanan dan tidak ada batas waktu. Setiap pengguna punya satu barcode tetap, dan pintu loker hanya dibuka lewat scan di layar HMI di lokasi.

1. **Daftar.** Pengguna mendaftar di web (`/login`, Daftar) dan langsung masuk ke halaman **Status**. Di sana ada barcode Code 128 miliknya (`LK` + 10 karakter, tanpa huruf O/I dan angka 0/1 supaya tidak tertukar) dengan kode tertulis di bawahnya, tombol **Cetak**, dan status lokernya. Barcode yang sama ada di halaman Akun. Barcode tidak berubah kecuali admin membuatkan yang baru.
2. **Simpan.** Di layar HMI pengguna memilih Simpan, memilih loker yang kosong, lalu menscan barcode dengan scanner USB. Sistem menetapkan loker itu (tahap `depositing`, "Taruh barangmu dan tutup pintu") dan membuka pintunya lewat PLC. Saat sensor pintu melaporkan terbuka lalu tertutup, barang dianggap tersimpan (tahap `stored`).
3. **Ambil.** Pengguna memilih Ambil di HMI dan menscan barcode yang sama. Loker yang sama terbuka (tahap `retrieving`, "Ambil barangmu dan tutup pintu"). Saat pintu tertutup lagi, loker dilepas dan kembali Tersedia.

Halaman Status di web mengikuti tahap ini sendiri (SSE), jadi pengguna bisa melihatnya di HP. Cara kerja layar HMI, scanner, dan alamatnya dijelaskan di [hmi.md](hmi.md).

Hal yang perlu diketahui operator:

- **Pintu tidak pernah tertutup.** Tahap hanya berpindah saat sensor melaporkan pintu terbuka lalu tertutup. Selama pintu terbuka, loker muncul di **Perlu perhatian** pada monitor ("Pintu terbuka, menunggu barang disimpan" atau "... diambil"). Tutup pintunya di lokasi; tahap berpindah sendiri. Kalau pintu macet sebelum barang masuk, pengguna boleh scan Simpan lagi (pintu dibuka ulang) atau scan Ambil untuk membatalkan. Sensor yang rusak atau PLC yang offline membuat tahap tertahan sampai pintu terbaca lagi.
- **Lepas paksa.** Pengguna pergi tanpa scan Ambil, barcode hilang, atau sensor rusak: admin membuka Kelola, tab Loker, tombol **Lepas**. Loker langsung Tersedia; barang yang masih di dalam menjadi urusan admin. Tombol **Buka** di tabel yang sama membuka pintu tanpa mengubah pemakaian.
- **Maksimal 6 loker.** Satu lemari, enam loker (`A01` sampai `A06`). Halaman Sistem menyembunyikan form tambah loker setelah ada enam. Database lama yang sudah punya lebih dari enam loker tidak diubah, tetapi HMI hanya menampilkan enam yang pertama.
- **Tidak ada lagi** masa sewa, perpanjangan, pengingat email masa pakai, tombol Buka dan Lepas untuk pengguna, maupun bukti kehadiran (Network/GPS). Semua itu sudah dihapus.

## Deployment (sekali)

1. Pasang Node.js 24 LTS, lalu `corepack enable` (pnpm 12).
2. Salin repo ke PC, misalnya `C:\loker-nx`.
3. Isi `apps\web\.env` dari `apps\web\.env.example`. Semua pengaturan, termasuk PLC, ada di file ini:
   - `PUBLIC_BASE_URL`: alamat PC di Wi-Fi lokasi (dipakai tautan lupa password), misalnya `http://192.168.1.10:3000`. Beri PC IP statis atau reservasi DHCP.
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`: admin pertama.
   - PLC: `DRIVER=modbus` dan `MODBUS_*` sesuai PLC (loker-nx membaca PLC sebagai Modbus master, TCP atau RTU/RS485), atau `DRIVER=modbus-server` bila PLC yang menyambung ke PC (lihat Mode server Modbus). `DRIVER=simulated` untuk uji tanpa perangkat keras.
4. PowerShell sebagai Administrator: `.\deploy\windows\harden.ps1` (tambah `-ModbusServerPort 502 -PlcAddress <IP PLC>` bila `DRIVER=modbus-server`), lalu `.\deploy\windows\install.ps1`. `install.ps1` membangun web dengan `pnpm nx run @loker/web:build` dan mendaftarkan service `loker-web`.
5. BIOS: nyala otomatis setelah listrik kembali.

### Upgrade ke alur barcode

Berlaku untuk lokasi yang masih memakai pemesanan dari web, kiosk, atau pemeriksaan QR. Sekali saja:

1. `git pull`, `pnpm install`, lalu `.\deploy\windows\install.ps1`.
2. Di `apps\web\.env`, hapus `PRESENCE_SECRET`, `QR_SECRET`, `KIOSK_TOKEN`, dan `WIFI_NAME`. Variabel itu tidak ada lagi dan tidak dibaca; web juga tidak butuh secret apa pun untuk start.
3. Hapus shortcut kiosk di `shell:startup`, folder `C:\loker-kiosk`, dan auto-login akun kiosk bila masih ada.
4. Pasang layar HMI dan scanner USB sesuai [hmi.md](hmi.md).

Saat service start, database dimigrasi otomatis: setiap pengguna lama mendapat barcode, pemakaian yang masih berjalan menjadi tahap `stored` (pemiliknya cukup scan Ambil), kolom masa pakai dan pengingat dihapus, dan pengaturan bukti kehadiran tidak dipakai lagi. Pengguna melihat barcode-nya di halaman Status setelah masuk.

### Upgrade lokasi lama yang masih memakai dua service

Lokasi yang dipasang sebelum perubahan ini masih punya service kedua `loker-gateway`. File `apps\gateway\.env` tidak dipakai lagi; nilainya dipindah apa adanya ke `apps\web\.env`, nama variabel tidak berubah. Langkahnya, sekali saja, di PowerShell sebagai Administrator dari root repo:

1. Hentikan dan hapus service lama: `Stop-Service loker-gateway; deploy\windows\loker-gateway.exe uninstall`. Kalau exe itu sudah tidak ada: `sc.exe delete loker-gateway`.
2. Hapus `deploy\windows\loker-gateway.exe` dan `deploy\windows\loker-gateway.xml` bila masih ada.
3. Pindahkan baris PLC (`DRIVER`, `POLL_MS`, `MODBUS_*`, `BACKUP_*`, `ALERT_AFTER_MS`, dan seterusnya) dari `apps\gateway\.env` ke `apps\web\.env`.
4. Hapus folder `apps\gateway` yang tersisa (isinya tinggal `dist` dan `node_modules` yang tidak dilacak git).
5. `git pull`, `pnpm install`, lalu `.\deploy\windows\install.ps1`.
6. Bila `DRIVER=modbus-server`, jalankan lagi `.\deploy\windows\harden.ps1 -ModbusServerPort 502 -PlcAddress <IP PLC>`.

Tabel status lama diganti nama menjadi `plc_status` otomatis saat service start, datanya tetap.

### Daftar periksa sebelum serah terima

- [ ] `Get-Service loker-web` Running, startup Automatic.
- [ ] HP di Wi-Fi lokasi bisa membuka `PUBLIC_BASE_URL`.
- [ ] Dari HP: daftar akun, halaman Status menampilkan barcode.
- [ ] Di HMI: Simpan, scan barcode itu, pintu terbuka, tutup pintu: Status di HP menjadi "Barangmu tersimpan di ...". Ambil, scan, tutup pintu: loker kembali Tersedia.
- [ ] Cabut kabel PLC: dashboard menampilkan "perangkat offline" dalam 5 detik. Colok lagi: pulih tanpa restart.
- [ ] Restart PC: service hidup lagi tanpa disentuh.
- [ ] `data\backups\` berisi file setelah jam 02:00, atau jalankan backup manual sekali.
- [ ] Tidak ada file `.env` di repo git (`git status` bersih).
- [ ] Wi-Fi loker memakai client isolation, atau web sudah HTTPS (lihat Keamanan jaringan).
- [ ] Timer solenoid dan pelepas darurat sudah diuji di sisi PLC.
- [ ] Bila `DRIVER=modbus-server`: port 502 hanya terbuka untuk IP PLC (lihat Keamanan port Modbus).

### Keamanan jaringan

- **HTTP polos bisa disadap.** Tanpa HTTPS, cookie sesi dan password lewat di Wi-Fi tanpa enkripsi. Siapa pun yang tersambung ke Wi-Fi yang sama (PSK bersama) bisa mencurinya dan memakai akun korban, termasuk akun admin. Minimal: nyalakan **client isolation** di access point dan pakai Wi-Fi khusus loker dengan password sendiri. Lebih baik: pasang HTTPS dan isi `PUBLIC_BASE_URL` dengan `https://...`; cookie otomatis jadi `Secure`.
- Web dijalankan lewat `apps\web\server.mjs`, bukan `next start`, supaya IP klien untuk rate limit diambil dari koneksi dan tidak bisa dipalsukan lewat header `X-Forwarded-For`. Kalau ada reverse proxy di mesin yang sama (misalnya nginx di belakang tunnel), isi `TRUST_PROXY=true`: `X-Forwarded-For` hanya dipercaya dari koneksi loopback, dan aplikasi memakai `CF-Connecting-IP` (diisi Cloudflare, tidak bisa dipilih pengunjung) lebih dulu, lalu `X-Forwarded-For` pertama dari proxy lokal. Dengan Cloudflare Tunnel, service URL boleh langsung `http://localhost:3000` tanpa nginx. Tanpa itu semua klien terlihat sebagai IP proxy.
- Web menolak start di production bila `ADMIN_PASSWORD` masih berisi contoh.
- Service berjalan sebagai LocalSystem (bawaan WinSW). Untuk lokasi yang menuntut lebih, buat akun lokal tanpa hak admin, beri hak tulis hanya ke `data\`, lalu isi `<serviceaccount>` di `deploy\windows\loker-web.xml`.
- `install.ps1` memeriksa SHA256 WinSW sebelum memakainya.
- Mode `DRIVER=modbus-server` membuka port Modbus TCP (default 502) di PC. Modbus tidak punya autentikasi: siapa pun yang bisa menjangkau port itu bisa membuka loker. Port harus tetap di LAN/VLAN PLC, tidak terjangkau dari Wi-Fi pengguna, dan dibatasi firewall. PLC runtime hanya menjawab IP yang disetujui admin di halaman Sistem (atau `MODBUS_SERVER_ALLOW` bila diisi), tetapi IP bisa dipalsukan di segmen yang sama; lihat Keamanan port Modbus dan Persetujuan client PLC. `DRIVER=simulated` dan `DRIVER=modbus` tidak membuka port apa pun.

## Pekerjaan rutin

### Restart

- Service: `Restart-Service loker-web`. Web dan PLC runtime restart bersama.
- Restart aman: perintah yang sedang dikirim ditutup sebagai gagal, lalu status pintu dibaca ulang dari PLC. Perintah yang menunggu lebih dari 15 detik kedaluwarsa dan tidak dieksekusi belakangan. Saat berhenti, PLC runtime melepas port Modbus.
- Restart PC: service hidup sendiri.

### Backup dan restore

- Otomatis jam 02:00 oleh PLC runtime ke `data\backups\loker-YYYYMMDD-HHmm.db` (`BACKUP_DIR`), 14 file terakhir disimpan (`BACKUP_KEEP`).
- Manual: `pnpm --filter @loker/plc-runtime backup` (membaca `apps\web\.env`).
- Salin folder `data\backups` ke flashdisk atau drive lain secara berkala.
- Restore: hentikan service `loker-web`, salin file backup menjadi `data\loker.db`, hapus `data\loker.db-wal` dan `data\loker.db-shm`, nyalakan lagi service.

### Halaman Sistem dan commissioning peta register

Menu **Sistem** (khusus admin, `/app/system`) berisi:
- **Koneksi PLC**: badge PLC online atau offline, driver, alamat koneksi (`tcp host:port`, `rtu COMx baud`, atau `listen host:port`), unit ID, error Modbus terakhir. Parameter koneksi tetap diatur di `apps\web\.env`, lalu `Restart-Service loker-web`.
- **Permintaan koneksi PLC** (mode `modbus-server`): setujui, tolak, atau cabut IP client PLC. Lihat Persetujuan client PLC.
- **Peta register**: slot tiap loker (0 sampai 5), dengan tombol Change slot. Di mode `modbus-server` slot menentukan bit loker di register `CMD` dan `FB` (lihat Mode server Modbus). Di mode master (`DRIVER=modbus`) slot adalah alamat coil buka, dan input pintu tetap memakai nilai yang tersimpan (tidak tampil lagi di form). PLC loop memuat peta baru dalam 5 detik.
- **Alat uji I/O**: di mode master dan simulator, baca input (FC02) dan pulse coil (FC05) di alamat mana pun. Di mode `modbus-server`, baca bit `DOOR_OPEN` per slot dari `FB` terakhir dan kirim `OPEN_REQ` untuk satu slot (hanya slot yang punya loker). Ditolak selama PLC loop tidak berjalan.

Langkah commissioning di lokasi (mode `modbus-server`):
1. Pastikan Koneksi PLC menampilkan PLC online. Kalau offline, baca Error terakhir (`no Modbus client request` berarti PLC belum mengirim request atau IP belum disetujui; `PLC not responding` berarti request masuk tetapi `PLC_HB` tidak berganti).
2. Di Read door bits, nyalakan Watch every second. Buka pintu satu per satu dengan kunci manual dan catat slot yang jadi ON.
3. Di Request open, kirim `OPEN_REQ` ke tiap slot dan lihat pintu mana yang terbuka.
4. Bila ada loker yang tertukar, betulkan lewat Change slot di peta register. Untuk menukar slot dua loker, pindahkan salah satunya ke slot kosong dulu. Bila keenam slot terpakai, yang ditukar adalah kabel atau urutan loker di program PLC.
5. Uji tiap loker: Buka dari tabel loker di Kelola, lalu satu putaran Simpan dan Ambil lewat scan di HMI.

Di mode master alurnya sama dengan Baca input dan Pulse coil. Alamat di sana adalah alamat protokol Modbus (mulai dari 0). Kalau programmer PLC memberi alamat gaya 00001/10001, kurangi 1 dan buang digit awalnya.

### Email (SMTP)

Isi `SMTP_*` dan `MAIL_FROM` di `apps\web\.env`, lalu `Restart-Service loker-web`. Tanpa `SMTP_HOST`, email mati dan sistem tetap jalan.
- **Lupa password**: tombol di halaman masuk. Tautan berlaku 30 menit dan sekali pakai. Butuh `PUBLIC_BASE_URL`.
- **Alert PLC**: semua admin menerima email bila PLC offline lebih dari `ALERT_AFTER_MS` (default 1 menit), dan sekali lagi saat PLC kembali. Dikirim oleh PLC runtime. Kalau service atau PC mati (atau listrik padam), tidak ada email sama sekali.
- **Client PLC baru**: di mode `modbus-server`, admin menerima email saat IP baru menunggu persetujuan.
- Untuk uji di PC pengembang: jalankan Papercut SMTP, isi `SMTP_HOST=localhost` dan `SMTP_PORT=25`. Semua email tertangkap di Papercut, tidak ada yang keluar ke internet.
- Kalau email tidak sampai, cek log `loker-web` (`alert email failed` atau `[mail]`).

### Mengelola loker dan pengguna

Masuk sebagai admin. Loker baru ditambahkan di halaman Sistem; melepas, membuka, dan menonaktifkan loker serta mengelola pengguna ada di halaman Kelola. Loker tidak bisa ditetapkan dari web: pemakaian selalu dimulai dengan scan Simpan di HMI.
- Tambah loker (halaman Sistem, di bawah peta register): isi ID, label, dan slot (0 sampai 5) sesuai peta register PLC. PLC loop memuat peta baru dalam 5 detik. Maksimal 6 loker; setelah itu form diganti tulisan "Maksimal 6 loker".
- Ganti loker rusak: Nonaktifkan (harus dilepas dulu bila sedang dipakai). Aktifkan lagi setelah diperbaiki.
- Lepas paksa atau buka pintu: tombol Lepas dan Buka di tabel loker (halaman Kelola). Kolom Tahap menunjukkan Menyimpan, Tersimpan, atau Mengambil.
- Barcode hilang atau tersebar: tab Pengguna, **Barcode baru** (ada konfirmasi). Barcode lama langsung tidak berlaku, loker yang sedang dipakai tetap milik pengguna itu. Tabel pengguna bisa dicari dengan nama, email, atau barcode.
- Jadikan admin: tab Pengguna. Admin terakhir tidak bisa diturunkan.
- Pengguna lupa password dan email tidak aktif: tab Pengguna, Reset password. Sistem menampilkan password sementara sekali saja; berikan ke pengguna. Pengguna dikeluarkan dari semua perangkat dan wajib membuat password baru saat masuk.
- Nonaktifkan akun: tab Pengguna, Nonaktifkan. Pengguna tidak bisa masuk dan semua sesinya diputus; riwayat dan audit tetap ada. Harus lepas lokernya dulu bila sedang dipakai. Akunmu sendiri dan admin aktif terakhir tidak bisa dinonaktifkan.
- Setiap pengguna bisa mengganti password sendiri di menu Akun. Perangkat lain yang masih masuk akan dikeluarkan.

### Membaca audit log

Tab Audit menampilkan 100 kejadian terakhir: siapa, aksi, loker, hasil. Aksi penting:

| Aksi | Arti |
|---|---|
| `login` denied | Password salah atau email tidak dikenal |
| `scan_assign` ok / denied | Scan Simpan: loker ditetapkan dan dibuka (denied = loker pilihan sudah dipakai atau semua penuh) |
| `scan_reopen` | Scan Simpan lagi sebelum pintu tertutup, pintu dibuka ulang |
| `scan_retrieve` | Scan Ambil, loker dibuka untuk mengambil barang |
| `scan_denied` | Barcode tidak dikenal atau milik akun nonaktif |
| `door_stored` | Pintu tertutup setelah Simpan, barang tersimpan |
| `door_released` | Pintu tertutup setelah Ambil, loker dilepas |
| `admin_release` | Admin melepas paksa loker |
| `barcode_regenerate` | Admin membuat barcode baru untuk pengguna (detail = email) |
| `unlock_request` ok / denied | Admin menekan Buka di tabel loker, ditolak bila bukan admin, loker nonaktif, atau perangkat offline |
| `unlock_done`, `unlock_failed` | Hasil dari PLC loop |
| `unlock_expired` | PLC loop tidak mengambil perintah dalam 15 detik |
| `locker_rewire` | Slot (coil) loker diubah |
| `io_write_coil` | Admin mengirim pulse coil (mode master) atau `OPEN_REQ` (mode `modbus-server`) dari halaman Sistem |
| `password_reset_request` ok / denied | Permintaan tautan lupa password (denied = email tidak terdaftar) |
| `password_reset` | Password diganti lewat tautan, semua sesi pengguna itu keluar |
| `password_change` ok / denied | Pengguna mengganti password sendiri (denied = password lama salah) |
| `admin_password_reset` | Admin membuat password sementara untuk pengguna |
| `user_disable`, `user_enable` | Akun dinonaktifkan atau diaktifkan lagi |
| `login` denied, detail `disabled` | Akun nonaktif mencoba masuk dengan password benar |

Audit lengkap ada di tabel `audit_log` pada `data\loker.db`.

## Mode server Modbus (PLC/UWP sebagai client)

Dipakai bila PLC (misalnya Carlo Gavazzi UWP 4.0 atau Siemens S7-1200/1500) yang menyambung ke PC sebagai Modbus client, bukan loker-nx yang membaca PLC. PLC runtime di service `loker-web` menjadi Modbus TCP server dan PLC membaca serta menulis register di sana. Mode master (`DRIVER=modbus`) tetap ada dan tidak berubah. Hanya mode ini yang membuka port TCP.

Spesifikasi untuk programmer PLC (6 loker, Siemens MB_CLIENT, uji bangku) ada di [spesifikasi-register-plc.md](spesifikasi-register-plc.md), peta register v2. Ketentuannya ditetapkan dari sisi loker-nx: unit id 1, dua holding register (`CMD` di alamat 0, `FB` di alamat 1), pulse solenoid 2 detik milik PLC, handshake `OPEN_REQ`/`OPEN_ACK`, `DOOR_OPEN` 1 = terbuka, dan heartbeat dua arah. Peta coil v1 di [spesifikasi-plc-siemens.md](spesifikasi-plc-siemens.md) sudah tidak berlaku sejak 2026-12-20.

### Pengaturan

Di `apps\web\.env`, lalu `Restart-Service loker-web`:

| Variabel | Default | Arti |
|---|---|---|
| `DRIVER` | | Isi `modbus-server` |
| `MODBUS_SERVER_HOST` | `0.0.0.0` | Alamat listen. Isi IP PC di jaringan PLC (NIC yang menghadap PLC), bukan `0.0.0.0` |
| `MODBUS_SERVER_PORT` | `502` | Port TCP |
| `MODBUS_UNIT_ID` | `1` | Unit id yang dijawab PLC runtime, ditambah 255 (konvensi Modbus TCP untuk "tanpa unit id"). Request dengan unit id lain tidak dijawab. `0` atau `255` = jawab semua unit id |
| `MODBUS_SERVER_UNIT_ANY` | `false` | `true` = jawab semua unit id, misalnya bila PLC mengirim 0 |
| `MODBUS_SERVER_ONLINE_MS` | `10000` | PLC dianggap online selama ada request valid dalam N ms. Terpisah dari itu, `PLC_HB` harus berganti dalam 10 detik (tetap, tidak bisa diatur) |
| `MODBUS_SERVER_ALLOW` | kosong | Override statis: IP client yang boleh menyambung, dipisah koma. Kalau diisi, hanya IP ini yang dijawab, koneksi lain langsung diputus, dan persetujuan di halaman Sistem tidak dipakai. Kosong = pakai persetujuan admin (lihat Persetujuan client PLC) |

### Persetujuan client PLC

Modbus TCP tidak punya login, jadi satu-satunya kontrol adalah IP client. Dengan `MODBUS_SERVER_ALLOW` kosong, PLC runtime hanya menjawab IP yang disetujui admin:

1. PLC (atau perangkat lain) menyambung dan mengirim request. PLC runtime tidak menjawab dan tidak menyentuh register apa pun. Alamat IP dan unit id yang terlihat dicatat satu baris per IP di tabel `plc_clients` (paling banyak satu tulisan per IP tiap 10 detik, paling banyak 200 baris; baris pending atau ditolak yang paling lama dibuang).
2. Halaman Sistem, kartu **Permintaan koneksi PLC**, menampilkan IP itu di **Menunggu persetujuan** dengan unit id, waktu pertama dan terakhir terlihat, dan jumlah percobaan. Admin juga dapat email saat ada IP baru (kalau SMTP aktif).
3. Admin menekan **Setujui** (ada dialog konfirmasi) atau **Tolak**. IP yang disetujui pindah ke **Diizinkan**; IP yang ditolak masuk daftar Ditolak yang bisa dibuka lagi dan disetujui belakangan.
4. PLC runtime membaca ulang daftar tiap 3 detik, jadi tanpa restart. Setelah disetujui, client yang masih mencoba langsung dilayani pada request berikutnya.
5. **Cabut** (dengan konfirmasi) memutus client itu pada request berikutnya dan memindahkannya ke Ditolak. Semua keputusan masuk audit log (`plc_client_approve`, `plc_client_reject`, `plc_client_revoke`).

Aturan lain: request dengan unit id selain `MODBUS_UNIT_ID` dan 255 tetap diabaikan walau IP-nya disetujui (kecuali `MODBUS_SERVER_UNIT_ANY=true`). Unit id yang dikirim client yang menunggu persetujuan tetap dicatat, apa pun nilainya. Status PLC online dan Client PLC di halaman Sistem hanya menghitung client yang disetujui.

Batas yang jujur: ini kontrol berdasarkan IP, bukan identitas. Perangkat lain di segmen jaringan yang sama bisa memalsukan IP PLC yang sudah disetujui. Karena itu PLC tetap harus di switch atau VLAN sendiri, dan aturan firewall `harden.ps1 -PlcAddress` tetap dipasang. Persetujuan mencegah perangkat asing yang tidak sengaja atau iseng terhubung, bukan penyerang yang ada di dalam segmen PLC.

### Peta register (v2)

Kontrak lengkapnya di [spesifikasi-register-plc.md](spesifikasi-register-plc.md). Ringkasnya, alamat protokol Modbus mulai dari 0, slot s = kolom slot loker (0 sampai 5, loker n = s + 1):

| Alamat | Nama | Siapa menulis | Function code | Isi |
|---|---|---|---|---|
| Holding register 0 | `CMD` | loker-nx | PLC membaca dengan FC03. Tulisan PLC ke sini diabaikan | bit 2s = `OPEN_REQ`, bit 2s+1 = `IN_USE`, bit 15 = `SYS_HB` (berganti tiap 1 detik) |
| Holding register 1 | `FB` | PLC | FC06 (atau FC16), selalu seluruh 16 bit | bit 2s = `OPEN_ACK`, bit 2s+1 = `DOOR_OPEN` (1 = terbuka), bit 15 = `PLC_HB` |
| Alamat lain, coil, discrete input, input register | | | | Dibaca 0. Tulis diterima dan diabaikan, tanpa exception |

Perilaku:
- Saat ada perintah Buka, PLC runtime mengatur `OPEN_REQ` slot itu ke 1. PLC memberi pulse solenoid lalu mengatur `OPEN_ACK` = 1. Begitu PLC runtime melihat ack, `OPEN_REQ` kembali 0 dan perintah ditandai selesai. PLC mengembalikan `OPEN_ACK` ke 0 setelah melihat `OPEN_REQ` = 0.
- Bila ack tidak datang sebelum perintah kedaluwarsa (15 detik sejak dibuat), `OPEN_REQ` dikembalikan ke 0 dan perintah gagal dengan `io_error`, sama seperti mode master. Pengecualian yang sama berlaku: bila PLC sudah melaporkan pintu terbuka, perintah dianggap berhasil.
- Permintaan baru untuk loker yang `OPEN_ACK`-nya masih 1 (ack lama belum turun) baru dikirim setelah PLC menurunkan ack itu, supaya ack lama tidak dianggap jawaban permintaan baru.
- Saat PLC offline atau tidak merespons, Buka langsung gagal dengan kode `offline` dan `OPEN_REQ` tidak dinaikkan.
- `IN_USE` = 1 untuk loker yang sedang dipakai (tahap apa pun), dibaca ulang dari database tiap tick PLC loop (`POLL_MS`) dan sekali sebelum server mulai listen. PLC menyalakan LED loker dari bit ini.
- Saat service start atau restart, semua `OPEN_REQ` mulai dari 0.
- Status pintu tampil "?" sampai PLC menulis `FB`, dan kembali "?" bila PLC hilang lebih lama dari `MODBUS_SERVER_ONLINE_MS`. Perubahan `DOOR_OPEN` dari 1 ke 0 (pintu dibuka lalu ditutup) yang menyimpan atau melepas pemakaian, sama seperti mode lain.
- PLC online selama ada request valid (unit id cocok, IP disetujui) dalam `MODBUS_SERVER_ONLINE_MS` **dan** `PLC_HB` berganti dalam 10 detik. Bila request masih masuk tetapi `PLC_HB` diam 10 detik (program PLC macet), PLC ditandai offline dengan Error terakhir `PLC not responding: PLC_HB (FB bit 15) has not changed for 10000 ms`, dan pulih sendiri saat bit itu berganti lagi. Event `plc_offline`, alert email, dan halaman Sistem bekerja seperti mode master.
- Halaman Sistem, Koneksi PLC: driver `Modbus server (PLC sebagai client)`, alamat `listen host:port`, unit id, Client PLC (IP client saat status terakhir ditulis), dan Error terakhir. Port yang sudah dipakai program lain (`EADDRINUSE`) atau ditolak (`EACCES`) muncul di Error terakhir dan di log `loker-web`; PLC runtime mencoba listen lagi tiap 10 detik tanpa restart.
- Loker dengan slot di luar 0 sampai 5 (data lama) membuat peta loker tidak dimuat; halaman Sistem menampilkan peringatan sampai slotnya dipindah.

### Contoh konfigurasi client Modbus umum (misalnya UWP 4.0 IDE)

Untuk PLC selain Siemens yang menjadi Modbus TCP client ke PC loker-nx (IP statis PC di jaringan PLC, port `502`, unit id `1`), buat dua job yang bergantian, satu putaran paling lama 500 ms:

| Job | Function code | Alamat | Isi |
|---|---|---|---|
| Baca `CMD` | Read holding registers (0x03) | 0, jumlah 1 | Ambil `OPEN_REQ`, `IN_USE`, `SYS_HB` |
| Tulis `FB` | Write single register (0x06) | 1 | Seluruh kata `FB`: `OPEN_ACK`, `DOOR_OPEN`, `PLC_HB` |

Logika per loker dan heartbeat mengikuti [spesifikasi-register-plc.md](spesifikasi-register-plc.md) bagian 5 sampai 9. Bila IDE menampilkan alamat gaya 40001, `CMD` = 40001 dan `FB` = 40002. Konfigurasi ini belum diuji pada UWP sungguhan.

### Keamanan port Modbus

- Port 502 (`MODBUS_SERVER_PORT`) hanya boleh terjangkau dari IP PLC. Modbus tidak punya autentikasi: siapa pun yang bisa menjangkau port ini bisa membuka loker.
- Firewall Windows: `.\deploy\windows\harden.ps1 -ModbusServerPort 502 -PlcAddress 192.168.20.5` membuat aturan inbound TCP 502 bernama "Loker Web Modbus 502" hanya dari IP PLC, profil Private. `-PlcAddress` wajib; tidak ada aturan untuk satu subnet atau semua alamat. Skrip ini juga menghapus aturan versi lama yang lebih lebar dan mematikan aturan izin per program untuk `node.exe`, jadi yang berlaku hanya aturan port.
- Idealnya PLC di NIC atau VLAN sendiri, terpisah dari Wi-Fi pengguna. Isi `MODBUS_SERVER_HOST` dengan IP PC di jaringan PLC, bukan `0.0.0.0`.
- Jangan pernah forward atau port-map port ini di router.
- Persetujuan client di halaman Sistem (atau `MODBUS_SERVER_ALLOW`) adalah lapis kedua, bukan pengganti firewall.
- Di mode simulator (`DRIVER=simulated`) dan mode master (`DRIVER=modbus`) tidak ada port yang dibuka.

## Skenario kegagalan

| Kejadian | Yang terjadi | Tindakan |
|---|---|---|
| Listrik mati | Pintu mengikuti perilaku solenoid (fail-secure atau fail-safe, keputusan pelanggan). Software tidak bisa membuka pintu. | Pelepas darurat manual. Setelah listrik kembali PC nyala sendiri (BIOS) dan service hidup. |
| Service `loker-web` mati | Pengguna tidak bisa login, scan di HMI tidak berjalan, pintu tidak dipantau. Perintah lama kedaluwarsa. Tidak ada email. | Service restart otomatis. Cek `data\logs\loker-web*.log`. |
| PLC loop berhenti, web masih jalan | Scan di HMI, Buka dari Kelola, dan alat uji I/O ditolak dengan "perangkat offline" (heartbeat lebih dari 5 detik). Tidak ada loker yang ditetapkan selama itu. | Cek log `loker-web`, lalu `Restart-Service loker-web`. |
| Dua proses memakai database yang sama (misalnya dev server yang lupa dimatikan) | Proses kedua tidak menjalankan PLC loop dan menulis log `another PLC runtime is active on this database, standing by` sampai proses pertama berhenti atau diam 5 detik. | Matikan proses yang tidak dipakai. |
| PLC tercabut atau mati | Event `plc_offline`, semua pintu tampil "?", scan dan Buka ditolak. Admin menerima email setelah `ALERT_AFTER_MS` bila SMTP aktif. | Colok lagi, PLC runtime menyambung ulang sendiri. |
| Disk penuh | SQLite gagal menulis, web menjawab error. | Hapus backup lama dan log di `data\`. |
| SMTP mati | Lupa password menampilkan "Email gagal dikirim", alert PLC hanya tercatat di log. Fungsi loker tidak terpengaruh. | Cek server SMTP dan isian `SMTP_*`. |
| Pintu tidak pernah tertutup, atau sensor pintu rusak | Tahap tertahan di Menyimpan atau Mengambil; monitor menampilkan loker itu di Perlu perhatian. Tidak ada batas waktu yang melepasnya. | Tutup pintunya. Kalau sensor rusak atau pengguna sudah pergi: Lepas di Kelola, lalu Nonaktifkan sampai diperbaiki. |
| Barcode pengguna hilang atau dipakai orang lain | Siapa pun yang memegang barcode itu bisa scan Ambil. | Barcode baru di tab Pengguna; yang lama langsung mati. |
| Jam PC salah | Sesi habis terlalu cepat atau lambat, waktu di audit dan monitor salah. | Cek `w32tm /query /status`. |

## Mode demo tanpa perangkat keras

Di laptop pengembang: `pnpm install`, lalu `pnpm demo`. Satu proses jalan: web di `http://localhost:3000` dengan PLC runtime memakai simulator: pintu terbuka saat ada perintah buka dan tertutup sendiri setelah 5 detik. Admin demo `admin@loker.local` / `admin12345`.

Pada database kosong, demo menambahkan enam loker dan delapan pengguna `demo1` sampai `demo8@loker.local` (password `demo-12345`, atau `DEMO_PASSWORD`) lewat scan sungguhan dengan jam mundur: A01 dan A02 tersimpan, A03 sedang menyimpan, A04 sedang mengambil, A05 sudah dipakai dan dilepas, A06 belum pernah dipakai. Data demo hanya ditambahkan selama belum ada pengguna selain admin.

### Koneksi PLC

Parameter koneksi (mode, alamat, port, unit ID, interval baca) diubah di halaman Sistem, kartu Koneksi PLC, dan disimpan di database. Menyimpan memulai ulang koneksi PLC di dalam service web; koneksi putus sebentar. Nilai yang tersimpan menimpa isian di `apps/web/.env`. Status koneksi PLC hanya tampil di halaman Sistem; dashboard, layar dinding, dan sisi pengguna tidak menampilkannya.
