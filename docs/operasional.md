# Panduan operasional loker-nx

Untuk operator di lokasi dan untuk serah terima. Semua perintah dijalankan dari root repo di PC lokasi kecuali disebut lain.

## Komponen yang berjalan

| Proses | Bentuk | Tugas |
|---|---|---|
| `loker-web` | Windows service (WinSW) | Satu proses: web di port 3000 (login, dashboard, API, SSE) dan PLC runtime di dalamnya (ambil perintah dari SQLite, kirim ke PLC lewat Modbus, baca sensor pintu, backup malam) |
| Kiosk | Aplikasi Flutter, auto-start saat login | Layar status loker dan QR |
| `data\loker.db` | File SQLite (WAL) | Satu-satunya database, juga jalur perintah antara web dan PLC loop |

PLC adalah satu-satunya perangkat luar. Cek status service: `Get-Service loker-web`. Log ada di `data\logs\loker-web*.log`. Saat start, log menulis baris `PLC runtime starting` berisi driver, endpoint, alamat listen (`none` bila tidak ada port yang dibuka), dan `pollMs`. Pengaturan PLC yang tidak valid dicatat di log, web tetap jalan, dan PLC tampil "status tidak terbaca".

## Deployment (sekali)

1. Pasang Node.js 24 LTS, lalu `corepack enable` (pnpm 12).
2. Salin repo ke PC, misalnya `C:\loker-nx`.
3. Isi `apps\web\.env` dari `apps\web\.env.example`. Semua pengaturan, termasuk PLC, ada di file ini:
   - `QR_SECRET` dan `KIOSK_TOKEN`: string acak minimal 32 karakter. Buat dengan `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
   - `PUBLIC_BASE_URL`: alamat PC di Wi-Fi lokasi, misalnya `http://192.168.1.10:3000`. Beri PC IP statis atau reservasi DHCP.
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD`: admin pertama.
   - PLC: `DRIVER=modbus` dan `MODBUS_*` sesuai PLC (loker-nx membaca PLC sebagai Modbus master, TCP atau RTU/RS485), atau `DRIVER=modbus-server` bila PLC yang menyambung ke PC (lihat Mode server Modbus). `DRIVER=simulated` untuk uji tanpa perangkat keras.
4. PowerShell sebagai Administrator: `.\deploy\windows\harden.ps1` (tambah `-ModbusServerPort 502 -PlcAddress <IP PLC>` bila `DRIVER=modbus-server`), lalu `.\deploy\windows\install.ps1`. `install.ps1` membangun web dengan `pnpm nx run @loker/web:build` dan mendaftarkan service `loker-web`.
5. Kiosk: salin hasil `flutter build windows --release` (`apps\kiosk\build\windows\x64\runner\Release\`) ke `C:\loker-kiosk`, isi `kiosk.json` di sebelah exe (`LOKER_API_BASE`, `KIOSK_TOKEN`), buat shortcut di `shell:startup`.
6. Auto-login akun kiosk (`netplwiz`). BIOS: nyala otomatis setelah listrik kembali.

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
- [ ] Kiosk menampilkan loker dan QR. Pindai QR dari HP, login, Pakai, Buka: pintu terbuka.
- [ ] Cabut kabel PLC: kiosk dan dashboard menampilkan "perangkat offline" dalam 5 detik. Colok lagi: pulih tanpa restart.
- [ ] Restart PC: semua hidup lagi tanpa disentuh, kiosk tampil layar penuh.
- [ ] `data\backups\` berisi file setelah jam 02:00, atau jalankan backup manual sekali.
- [ ] Tidak ada file `.env` di repo git (`git status` bersih).
- [ ] Wi-Fi loker memakai client isolation, atau web sudah HTTPS (lihat Keamanan jaringan).
- [ ] Timer solenoid dan pelepas darurat sudah diuji di sisi PLC.
- [ ] Bila `DRIVER=modbus-server`: port 502 hanya terbuka untuk IP PLC (lihat Keamanan port Modbus).

### Keamanan jaringan

- **HTTP polos bisa disadap.** Tanpa HTTPS, cookie sesi dan password lewat di Wi-Fi tanpa enkripsi. Siapa pun yang tersambung ke Wi-Fi yang sama (PSK bersama) bisa mencurinya dan memakai akun korban, termasuk akun admin. Minimal: nyalakan **client isolation** di access point dan pakai Wi-Fi khusus loker dengan password sendiri. Lebih baik: pasang HTTPS dan isi `PUBLIC_BASE_URL` dengan `https://...`; cookie otomatis jadi `Secure`.
- Web dijalankan lewat `apps\web\server.mjs`, bukan `next start`, supaya IP klien untuk rate limit diambil dari koneksi dan tidak bisa dipalsukan lewat header `X-Forwarded-For`. Kalau ada reverse proxy di mesin yang sama (misalnya nginx di belakang tunnel), isi `TRUST_PROXY=true`: `X-Forwarded-For` hanya dipercaya dari koneksi loopback, dan proxy wajib mengisinya dari header yang dipercaya (misalnya `CF-Connecting-IP`). Tanpa itu semua klien terlihat sebagai IP proxy.
- Web menolak start di production bila `QR_SECRET`, `KIOSK_TOKEN`, atau `ADMIN_PASSWORD` masih berisi contoh.
- Service berjalan sebagai LocalSystem (bawaan WinSW). Untuk lokasi yang menuntut lebih, buat akun lokal tanpa hak admin, beri hak tulis hanya ke `data\`, lalu isi `<serviceaccount>` di `deploy\windows\loker-web.xml`.
- `install.ps1` memeriksa SHA256 WinSW sebelum memakainya.
- Mode `DRIVER=modbus-server` membuka port Modbus TCP (default 502) di PC. Modbus tidak punya autentikasi: siapa pun yang bisa menjangkau port itu bisa membuka loker. Port harus tetap di LAN/VLAN PLC, tidak terjangkau dari Wi-Fi pengguna, dan dibatasi firewall. PLC runtime hanya menjawab IP yang disetujui admin di halaman Sistem (atau `MODBUS_SERVER_ALLOW` bila diisi), tetapi IP bisa dipalsukan di segmen yang sama; lihat Keamanan port Modbus dan Persetujuan client PLC. `DRIVER=simulated` dan `DRIVER=modbus` tidak membuka port apa pun.

## Pekerjaan rutin

### Restart

- Service: `Restart-Service loker-web`. Web dan PLC runtime restart bersama.
- Restart aman: perintah yang sedang dikirim ditutup sebagai gagal, lalu status pintu dibaca ulang dari PLC. Perintah yang menunggu lebih dari 15 detik kedaluwarsa dan tidak dieksekusi belakangan. Saat berhenti, PLC runtime melepas port Modbus.
- Restart PC: service dan kiosk hidup sendiri.

### Backup dan restore

- Otomatis jam 02:00 oleh PLC runtime ke `data\backups\loker-YYYYMMDD-HHmm.db` (`BACKUP_DIR`), 14 file terakhir disimpan (`BACKUP_KEEP`).
- Manual: `pnpm --filter @loker/plc-runtime backup` (membaca `apps\web\.env`).
- Salin folder `data\backups` ke flashdisk atau drive lain secara berkala.
- Restore: hentikan service `loker-web`, salin file backup menjadi `data\loker.db`, hapus `data\loker.db-wal` dan `data\loker.db-shm`, nyalakan lagi service.

### Halaman Sistem dan commissioning peta register

Menu **Sistem** (khusus admin, `/app/system`) berisi:
- **Koneksi PLC**: badge PLC online atau offline, driver, alamat koneksi (`tcp host:port`, `rtu COMx baud`, atau `listen host:port`), unit ID, error Modbus terakhir. Parameter koneksi tetap diatur di `apps\web\.env`, lalu `Restart-Service loker-web`.
- **Permintaan koneksi PLC** (mode `modbus-server`): setujui, tolak, atau cabut IP client PLC. Lihat Persetujuan client PLC.
- **Peta register**: coil dan input pintu tiap loker, dengan tombol Ubah alamat. PLC loop memuat peta baru dalam 5 detik.
- **Alat uji I/O**: baca input (FC02) dan pulse coil (FC05) di alamat mana pun, termasuk yang belum dipetakan. Ditolak selama PLC loop tidak berjalan.

Langkah commissioning di lokasi:
1. Pastikan Koneksi PLC menampilkan PLC online. Kalau offline, baca Error terakhir (timeout biasanya berarti IP, port, atau kabel; `illegal data address` berarti alamat di luar area PLC).
2. Di Baca input, isi rentang alamat dari programmer PLC, nyalakan Pantau tiap detik. Buka pintu satu per satu dengan kunci manual dan catat alamat yang jadi ON.
3. Di Pulse coil, kirim ON ke tiap alamat coil dan lihat pintu mana yang terbuka.
4. Isi hasilnya lewat Ubah alamat (loker yang sudah ada) atau Dashboard, tab Loker (loker baru). Untuk menukar alamat dua loker, pindahkan salah satunya ke alamat kosong dulu.
5. Uji tombol Buka dari HP untuk tiap loker.

Alamat di sini adalah alamat protokol Modbus (mulai dari 0). Kalau programmer PLC memberi alamat gaya 00001/10001, kurangi 1 dan buang digit awalnya.

### Email (SMTP)

Isi `SMTP_*` dan `MAIL_FROM` di `apps\web\.env`, lalu `Restart-Service loker-web`. Tanpa `SMTP_HOST`, email mati dan sistem tetap jalan.
- **Lupa password**: tombol di halaman masuk. Tautan berlaku 30 menit dan sekali pakai. Butuh `PUBLIC_BASE_URL`.
- **Alert PLC**: semua admin menerima email bila PLC offline lebih dari `ALERT_AFTER_MS` (default 1 menit), dan sekali lagi saat PLC kembali. Dikirim oleh PLC runtime. Kalau service atau PC mati (atau listrik padam), tidak ada email sama sekali.
- **Client PLC baru**: di mode `modbus-server`, admin menerima email saat IP baru menunggu persetujuan.
- **Pengingat masa pakai**: web mengirim satu email ke pengguna sekitar 24 jam sebelum masa pakai habis (rental 1 hari langsung dapat). Kalau pengiriman gagal, dicoba lagi tiap menit. Pengguna bisa menekan Perpanjang di dashboard, maksimal sisa waktu 30 hari; setelah diperpanjang, pengingat dikirim lagi mendekati waktu berakhir yang baru.
- Untuk uji di PC pengembang: jalankan Papercut SMTP, isi `SMTP_HOST=localhost` dan `SMTP_PORT=25`. Semua email tertangkap di Papercut, tidak ada yang keluar ke internet.
- Kalau email tidak sampai, cek log `loker-web` (`alert email failed` atau `[mail]`).

### Mengelola loker dan pengguna

Masuk sebagai admin. Loker baru ditambahkan di halaman Sistem; menetapkan, melepas, dan menonaktifkan loker serta mengelola pengguna ada di halaman Kelola.
- Tambah loker (halaman Sistem, di bawah peta register): isi ID, label, nomor coil, dan nomor input pintu sesuai peta register PLC. PLC loop memuat peta baru dalam 5 detik.
- Ganti loker rusak: Nonaktifkan (harus dilepas dulu bila sedang dipakai). Aktifkan lagi setelah diperbaiki.
- Tetapkan loker ke pengguna atau lepas paksa: tombol di tabel loker (halaman Kelola).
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
| `unlock_done`, `unlock_failed` | Hasil dari PLC loop |
| `unlock_expired` | PLC loop tidak mengambil perintah dalam 15 detik |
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

## Mode server Modbus (PLC/UWP sebagai client)

Dipakai bila PLC (misalnya Carlo Gavazzi UWP 4.0 atau Siemens S7-1200/1500) yang menyambung ke PC sebagai Modbus client, bukan loker-nx yang membaca PLC. PLC runtime di service `loker-web` menjadi Modbus TCP server dan PLC membaca serta menulis register di sana. Mode master (`DRIVER=modbus`) tetap ada dan tidak berubah. Hanya mode ini yang membuka port TCP.

Spesifikasi untuk programmer PLC Siemens (6 loker, MB_CLIENT, uji bangku) ada di [spesifikasi-plc-siemens.md](spesifikasi-plc-siemens.md). Ketentuannya ditetapkan dari sisi loker-nx: unit id 1, pulse solenoid 2 detik milik PLC, ack per loker dengan FC05, coil pintu 1 = terbuka, dan LED mati bila PLC tidak berhasil membaca selama 10 detik.

### Pengaturan

Di `apps\web\.env`, lalu `Restart-Service loker-web`:

| Variabel | Default | Arti |
|---|---|---|
| `DRIVER` | | Isi `modbus-server` |
| `MODBUS_SERVER_HOST` | `0.0.0.0` | Alamat listen. Isi IP PC di jaringan PLC (NIC yang menghadap PLC), bukan `0.0.0.0` |
| `MODBUS_SERVER_PORT` | `502` | Port TCP |
| `MODBUS_UNIT_ID` | `1` | Unit id yang dijawab PLC runtime, ditambah 255 (konvensi Modbus TCP untuk "tanpa unit id"). Request dengan unit id lain tidak dijawab. `0` atau `255` = jawab semua unit id |
| `MODBUS_SERVER_UNIT_ANY` | `false` | `true` = jawab semua unit id, misalnya bila PLC mengirim 0 |
| `MODBUS_SERVER_DOOR_OFFSET` | `1000` | PLC menulis status pintu input N ke coil offset + N |
| `MODBUS_SERVER_LED_OFFSET` | `2000` | PLC runtime menyediakan LED "terpakai" loker dengan coil N di coil offset + N. `0` = tanpa coil LED. Tidak boleh sama dengan offset pintu |
| `MODBUS_SERVER_ONLINE_MS` | `10000` | PLC dianggap online selama ada request valid dalam N ms |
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

### Peta register

Alamat adalah alamat protokol Modbus, mulai dari 0. N = nomor coil loker, D = nomor input pintu loker (keduanya dari tab Loker atau halaman Sistem).

| Alamat | Tipe | Siapa menulis | Function code | Arti |
|---|---|---|---|---|
| N | Coil | loker-nx | PLC membaca dengan FC01 | 1 = permintaan buka loker dengan coil N |
| N | Coil | PLC | FC05 per loker, nilai 0 (FC15 diterima, tetapi blok FC15 ikut meng-ack loker lain, jadi jangan dipakai untuk ack) | Ack: PLC sudah memproses permintaan, perintah ditandai selesai |
| 1000 + D | Coil | PLC | FC05 (atau FC15) | Status pintu: ON = terbuka, OFF = tertutup |
| 1000 + D | Discrete input, input register | Tidak bisa ditulis | FC02, FC04 | Nilai yang sama dengan coil 1000 + D, hanya untuk dibaca balik |
| 2000 + N | Coil | loker-nx | PLC membaca dengan FC01 | LED terpakai: 1 = loker sedang disewa, 0 = kosong atau nonaktif. Tulisan PLC ke sini diabaikan |
| Alamat lain | | | | Dibaca 0. Tulis diterima dan diabaikan, tanpa exception |

Perilaku:
- Saat ada perintah Buka, PLC runtime menaikkan coil N ke 1. PLC membaca coil itu, memicu solenoid (timer tetap di PLC), lalu menulis 0 ke coil N. Pada perubahan 1 ke 0 itu perintah ditandai selesai.
- Bila PLC tidak menulis 0 sebelum perintah kedaluwarsa (15 detik sejak dibuat), PLC runtime menghapus coil sendiri dan perintah gagal dengan `io_error`, sama seperti mode master. Pengecualian yang sama berlaku: bila PLC sudah melaporkan pintu terbuka, perintah dianggap berhasil.
- Saat PLC offline, Buka langsung gagal dengan kode `offline` dan coil tidak dinaikkan.
- PLC menulis 1 ke coil N diabaikan; hanya PLC runtime yang menaikkan permintaan buka.
- Coil LED 2000 + N dibaca ulang dari database tiap tick PLC loop (`POLL_MS`), jadi sewa baru, sewa dilepas, sewa kedaluwarsa, dan loker dinonaktifkan terlihat di LED dalam satu tick. PLC menyalin bit ini ke output LED loker.
- Saat service start atau restart, semua coil permintaan buka mulai dari 0. Tidak ada coil yang tertinggal di 1.
- Status pintu tampil "?" sampai PLC menulisnya, dan kembali "?" bila PLC hilang lebih lama dari `MODBUS_SERVER_ONLINE_MS`. Karena itu PLC sebaiknya menulis status pintu saat berubah dan juga berkala (misalnya tiap 5 detik), supaya status terisi lagi setelah service restart.
- PLC online selama ada request valid (unit id cocok) dalam `MODBUS_SERVER_ONLINE_MS`. Kalau tidak, event `plc_offline`, alert email, dan halaman Sistem bekerja seperti mode master.
- Halaman Sistem, Koneksi PLC: driver `Modbus server (PLC sebagai client)`, alamat `listen host:port`, unit id, Client PLC (IP client saat status terakhir ditulis), dan Error terakhir. Port yang sudah dipakai program lain (`EADDRINUSE`) atau ditolak (`EACCES`) muncul di Error terakhir dan di log `loker-web`; PLC runtime mencoba listen lagi tiap 10 detik tanpa restart.
- Alat uji I/O di mode ini: Pulse coil hanya menerima coil loker yang dipetakan dan menaikkan permintaan buka seperti tombol Buka (PLC tetap harus membaca dan ack). Baca input N menampilkan status pintu yang ditulis PLC di coil 1000 + N.

### Contoh konfigurasi UWP 4.0 IDE

Di UWP 4.0 IDE, buat koneksi Modbus TCP client (master) ke PC loker-nx:
- IP: IP statis PC loker-nx di jaringan PLC, misalnya `192.168.20.10`.
- Port: `502`.
- Unit id: `1`.

Lalu variabel per loker. Contoh untuk loker dengan coil 3 dan input pintu 3:

| Variabel | Function code | Alamat | Isi |
|---|---|---|---|
| `Unlock_L03` | Read coils (0x01) | 3 | Dibaca berkala. 1 = buka loker |
| `Ack_L03` | Write single coil (0x05) | 3 | Tulis 0 setelah solenoid dipicu |
| `Door_L03` | Write single coil (0x05) | 1003 | Tulis status sensor pintu, 1 = terbuka |

Logika di PLC: bila `Unlock_L03` = 1, picu solenoid dengan timer PLC, lalu tulis `Ack_L03` = 0. Tulis `Door_L03` saat sensor berubah dan berkala. Baca beberapa loker sekaligus boleh dengan satu Read coils dari alamat 0 sepanjang jumlah coil.

Alamat di atas alamat protokol mulai dari 0. Bila UWP IDE menampilkan alamat gaya 00001, coil 3 menjadi 00004. Cara UWP mengatur interval polling dan penulisan saat nilai berubah ("write on change") berbeda per versi firmware dan IDE; cocokkan dengan manual UWP 4.0. Nama menu di sini sengaja generik. Konfigurasi ini belum diuji pada UWP sungguhan.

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
| Service `loker-web` mati | Pengguna tidak bisa login atau membuka, pintu tidak dipantau. Perintah lama kedaluwarsa. Tidak ada email. | Service restart otomatis. Cek `data\logs\loker-web*.log`. |
| PLC loop berhenti, web masih jalan | Web menolak Buka dan alat uji I/O dengan "perangkat offline" (heartbeat lebih dari 5 detik). | Cek log `loker-web`, lalu `Restart-Service loker-web`. |
| Dua proses memakai database yang sama (misalnya dev server yang lupa dimatikan) | Proses kedua tidak menjalankan PLC loop dan menulis log `another PLC runtime is active on this database, standing by` sampai proses pertama berhenti atau diam 5 detik. | Matikan proses yang tidak dipakai. |
| PLC tercabut atau mati | Event `plc_offline`, semua pintu tampil "?", Buka ditolak. Admin menerima email setelah `ALERT_AFTER_MS` bila SMTP aktif. | Colok lagi, PLC runtime menyambung ulang sendiri. |
| Kiosk tertutup | Loker tetap bisa dipakai oleh yang presence-nya masih berlaku (10 menit). | Jalankan ulang dari shortcut atau login ulang akun kiosk. |
| Disk penuh | SQLite gagal menulis, web menjawab error. | Hapus backup lama dan log di `data\`. |
| SMTP mati | Lupa password menampilkan "Email gagal dikirim", alert PLC hanya tercatat di log. Fungsi loker tidak terpengaruh. | Cek server SMTP dan isian `SMTP_*`. |
| Jam PC salah | Token QR dan sesi kedaluwarsa terlalu cepat atau lambat. | Cek `w32tm /query /status`. |

## Mode demo tanpa perangkat keras

Di laptop pengembang: `pnpm install`, lalu `pnpm demo`. Satu proses jalan: web di `http://localhost:3000` dengan PLC runtime memakai simulator: pintu terbuka saat Buka ditekan dan tertutup sendiri setelah 5 detik. Admin demo `admin@loker.local` / `admin12345`. Jalankan kiosk dengan `pnpm nx run kiosk:run -- --dart-define=KIOSK_TOKEN=dev-only-kiosk-token-not-for-production-01` (token default development dari web).

### Koneksi PLC

Parameter koneksi (mode, alamat, port, unit ID, interval baca) diubah di halaman Sistem, kartu Koneksi PLC, dan disimpan di database. Menyimpan memulai ulang koneksi PLC di dalam service web; koneksi putus sebentar. Nilai yang tersimpan menimpa isian di `apps/web/.env`. Status koneksi PLC hanya tampil di halaman Sistem; dashboard, layar dinding, dan sisi pengguna tidak menampilkannya.

### Bukti kehadiran (syarat tombol Buka)

Halaman Sistem, kartu Bukti kehadiran. Tiga pemeriksaan, masing-masing bisa dinyalakan atau dimatikan; semua yang menyala harus terpenuhi. Kalau gagal, user tetap bisa memakai web, hanya tombol Buka yang ditolak.

- **Pindai QR di kiosk** (default menyala): QR di layar kiosk dipindai dengan kamera HP, berlaku 10 menit.
- **Satu jaringan dengan lokasi**: permintaan harus datang langsung dari subnet Wi-Fi lokasi (isi misalnya `192.168.1.0/24`). Lewat internet atau tunnel, alamatnya publik sehingga ditolak. Tidak bisa dipalsukan dari luar, tapi butuh `TRUST_PROXY` mati atau proxy yang mengisi `X-Forwarded-For` dengan benar.
- **Dekat dengan lokasi (GPS)**: HP melaporkan posisinya, server membandingkan dengan titik lokasi dan radius (default 100 m, 10 sampai 5000 m). Butuh HTTPS dan izin lokasi di browser; pembacaan yang kurang tepat dari radius ditolak. Posisi dikirim oleh HP, jadi aplikasi lokasi palsu bisa mengelabuinya: anggap ini penghalang, bukan bukti.
- Semua mati: siapa pun yang memegang loker bisa membukanya dari mana saja. Dicatat di audit setiap kali pengaturan disimpan.
