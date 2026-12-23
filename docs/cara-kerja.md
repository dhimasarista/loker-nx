# Cara kerja loker-nx

Dokumen ini menjelaskan bagaimana sistem bekerja dari awal sampai akhir: komponen, alur pengguna, apa yang terjadi di dalam, dan batasannya. Struktur teknis (monorepo, satu proses, SSE, data, deploy, keamanan) ada di [arsitektur.md](arsitektur.md). Untuk pemasangan dan pengoperasian lihat [operasional.md](operasional.md), untuk layar HMI lihat [hmi.md](hmi.md), untuk programmer PLC lihat [spesifikasi-s7-plc.md](spesifikasi-s7-plc.md) dan folder [plc/](plc/).

Status per 2026-12-23: komunikasi dengan PLC memakai protokol Siemens S7 (bit Merker, PUT/GET). Pembacaan pintu dan status terisi sudah dicek pada PLC sungguhan (hanya baca, 2026-12-22). Pulse perintah dan program SCL belum diuji pada PLC sungguhan. Diagram alur ada di [flowchart.md](flowchart.md).

## 1. Gambaran

loker-nx adalah sistem loker yang dibuka dengan barcode. Server web memutuskan siapa boleh membuka loker mana. PLC menggerakkan solenoid, membaca sensor pintu, dan menyalakan lampu tiap loker. Pengguna tidak memilih durasi dan tidak ada tombol buka di HP.

```
 Scanner USB ──ketik kode──> HMI (web /hmi atau aplikasi VB)
                                   │  HTTP JSON (/api/hmi/scan)
                                   ▼
              ┌──────────── satu proses: loker-web ────────────┐
 HP / admin ─>│  Web (Next.js)  +  PLC runtime  +  SQLite      │
  (browser)   └───────────────────────┬────────────────────────┘
                                      │ Siemens S7 (bit Merker)
                                      ▼
                       PLC Siemens: solenoid, sensor pintu, lampu
```

## 2. Komponen

| Komponen | Peran |
|---|---|
| `loker-web` | Satu proses Node.js berisi halaman web, API, dan PLC runtime. Database SQLite (`node:sqlite`) |
| HMI | Layar di lokasi dengan tombol Simpan, Ambil, Bantuan, dan status 6 loker. Dua versi dengan aturan yang sama: halaman web `/hmi` dan aplikasi Windows `apps/hmi-vb` (VB.NET) |
| Scanner USB | Bekerja seperti keyboard: mengetik kode barcode lalu Enter. Tidak butuh driver |
| PLC Siemens | Memulse solenoid 2 detik, membaca limit switch pintu, menyalakan LED terpakai |
| Simulator | Pengganti PLC untuk demo dan preview. Membuka pintu tiruan lalu menutupnya sendiri setelah 5 detik |

## 3. Alur pengguna

1. **Daftar** di web, dengan email atau NIM. Sistem membuat **barcode statis** unik per pengguna (`LK` + 10 karakter), tampil di halaman Status dan Akun dan bisa dicetak.
2. **Simpan** di HMI: pilih Simpan, lalu scan barcode. Server memilih satu loker kosong **secara acak**, mencatatnya milik pengguna (tahap *menyimpan*), dan meminta PLC membukanya.
3. Pengguna menaruh barang dan menutup pintu. Sensor pintu mendeteksi **terbuka lalu tertutup**: loker menjadi *tersimpan* dan tetap terkunci.
4. **Ambil**: scan barcode lagi. Loker milik pengguna dibuka (tahap *mengambil*).
5. Pintu terbuka lalu tertutup lagi: loker **dilepas** dan kembali **Tersedia**.

Aturannya:
- Satu pengguna memegang paling banyak satu loker.
- **Tidak ada batas waktu** antara Simpan dan Ambil. Tidak ada perpanjangan, kedaluwarsa, maupun pengingat.
- Maksimal **6 loker** (label LOKER-01 sampai LOKER-06, id A01 sampai A06).
- Simpan hanya diterima kalau pengguna belum punya loker; Ambil hanya kalau ia sudah menyimpan.

## 4. Tahap penyimpanan

| Tahap | Arti | Berpindah saat |
|---|---|---|
| `depositing` (menyimpan) | Loker dibuka untuk menaruh barang | Pintu terbuka lalu tertutup: menjadi `stored` |
| `stored` (tersimpan) | Barang di dalam, loker terkunci | Scan Ambil: menjadi `retrieving` |
| `retrieving` (mengambil) | Loker dibuka untuk mengambil barang | Pintu terbuka lalu tertutup: loker **dilepas** |

Hanya transisi nyata **terbuka lalu tertutup** yang dihitung. Pintu yang tidak pernah dibuka, atau pembacaan status "tidak diketahui", tidak mengubah apa pun. Pantulan saklar yang lebih pendek dari waktu filter (`S7_DOOR_DEBOUNCE_MS`, default 500 ms) disaring, dan setelah koneksi PLC putus, keadaan pintu dibandingkan dengan keadaan terakhir yang diketahui: terbuka sebelum putus dan tertutup sesudahnya tetap dihitung satu kali, pintu yang tidak berubah tidak menulis event. Kalau scan Simpan diulang saat tahap `depositing` (pintu macet), loker dibuka lagi. Kalau scan Ambil dilakukan saat `depositing`, diperlakukan sebagai Ambil.

### Pintu terbuka terlalu lama

Pintu yang terbuka lebih lama dari `DOOR_OPEN_WARN_S` (default 60 detik, 10 sampai 3600) membuat layar HMI menampilkan "Ada pintu yang belum tertutup, mohon ditutup" dengan label lokernya. Selama itu HMI tidak bisa dipakai dan scan ditolak. Layar kembali normal setelah semua pintu terbaca tertutup, ditambah masa tahan `DOOR_CLEAR_HOLD_S` (default 3 detik, 0 sampai 60) supaya tidak berkedip. Sumber waktunya kolom `lockers.door_open_at` dan `door_closed_at`; detail di [hmi.md](hmi.md).

## 5. Yang terjadi di dalam

1. HMI mengirim `POST /api/hmi/scan` dengan `{code, intent}` (`store` atau `retrieve`).
2. Server menjalankan aturan scan (`scanBarcode`) dalam **satu transaksi** database: memeriksa barcode dan batas laju (khusus akses publik), memilih loker (acak, hanya yang tersedia, tidak nonaktif, pintu tidak sedang terbuka), memperbarui status, mencatat audit, dan **mengantrekan perintah buka**.
3. **PLC runtime** mengambil perintah itu dan menyampaikannya ke PLC lewat peta register (bagian 6).
4. Status pintu yang dilaporkan PLC masuk ke satu jalur (`applyDoorStates`). Di situlah transisi terbuka lalu tertutup memindahkan tahap (bagian 4).
5. HMI menampilkan hasilnya: label loker, nama depan pengguna, dan satu kalimat petunjuk. Layar kembali ke Home otomatis.

Scan ditolak dengan "perangkat loker sedang offline" kalau PLC tidak online, supaya tidak ada yang diberi loker yang tidak bisa dibuka. "Online" berarti PLC loop berdetak (heartbeat kurang dari 5 detik) dan tautan ke PLC sedang sehat; kalau sinyal heartbeat tambahan diaktifkan, CPU yang tidak berjalan juga dihitung offline. Tepat setelah server start, sebelum koneksi PLC pertama berhasil, statusnya belum diketahui dan scan juga ditolak. Penolakan ini berlaku untuk Simpan dan Ambil, diperiksa sebelum loker dipilih, jadi tidak ada penetapan atau perintah buka yang ditulis dan tidak ada baris audit. Driver simulator selalu online. Perintah Buka dan Lepas dari admin serta alat uji I/O tidak berubah.

## 6. Komunikasi dengan PLC (S7, bit Merker)

loker-nx adalah S7 client yang aktif (PUT/GET, TCP port 102). Satu loker = satu bit (loker n = bit n-1) di empat byte Merker, satu pemilik per byte, sehingga tidak ada tabrakan tulis:

| Byte (default) | Ditulis oleh | Isi |
|---|---|---|
| **MB10** | loker-nx | perintah **simpan** per loker (pulse 500 ms) |
| **MB11** | loker-nx | perintah **ambil** per loker (pulse 500 ms) |
| **MB20** | PLC | pintu per loker, **0 = terbuka, 1 = tertutup** (setelan `S7_DOOR_OPEN_LEVEL`) |
| **MB21** | PLC | status terisi per loker, 1 = terisi (umpan balik saja, tidak menentukan perintah) |

Perintah buka: loker-nx menaikkan bit perintah (bit dipilih dari niat aplikasi, bukan dari `MB21`: Simpan dan buka lagi saat menaruh memakai bit simpan, Ambil dan Lepas dari admin memakai bit ambil, Buka dari admin dan alat uji I/O memakai bit simpan; `MB21` hanya umpan balik karena PLC mengunci bit itu setiap pintu dibuka), menahannya 500 ms, lalu menurunkannya; PLC memicu solenoid dari tepi naik dan memulse sendiri. Tidak ada ack dan tidak ada heartbeat (sinyal tambahan opsional ada di spesifikasi bagian 5.1). Bit perintah dipaksa kembali 0 saat menyambung dan saat berhenti, dan kegagalan menurunkannya dicatat sebagai error keras. Alamat lengkap, peta I/O, dan pengaturan TIA Portal ada di [spesifikasi-s7-plc.md](spesifikasi-s7-plc.md) dan [plc/](plc/).

## 7. Data

| Tabel | Isi |
|---|---|
| `users` | Akun (email, NIM, atau keduanya), peran (user atau admin), barcode, status nonaktif |
| `lockers` | Enam loker: status (tersedia, terpakai, nonaktif), status pintu, slot register |
| `assignments` | Siapa memegang loker mana, tahap, kapan dilepas |
| `commands` | Perintah buka yang diantrekan ke PLC dan hasilnya |
| `events`, `audit_log` | Kejadian pintu dan catatan audit (scan, ubah pengaturan, reset password) |
| `sessions`, `rate_limits` | Sesi login dan penghitung batas laju |
| `plc_status`, `plc_settings`, `plc_clients`, `app_settings` | Status koneksi PLC, pengaturan koneksi, riwayat persetujuan IP PLC (tidak dipakai lagi), kontak Bantuan |

## 8. Halaman untuk admin

- **Dashboard** menampilkan status loker, jumlah terpakai dan kosong, pintu terbuka, dan aktivitas terbaru. Mode dinding `?wall=1` untuk layar penuh.
- **Kelola**: pengguna (jadikan admin, nonaktifkan, reset password, barcode baru), loker (lepas paksa, nonaktifkan, buka), dan audit.
- **Sistem** (empat tab): Koneksi PLC, Loker (slot tiap loker), Uji PLC, dan Bantuan HMI (kontak di layar). Status koneksi PLC hanya tampil di sini.

Semua perubahan penting tercatat di audit.

## 9. Keamanan dan batasannya

Ringkasan keamanan menyeluruh ada di [arsitektur.md](arsitektur.md) bagian 9. Yang khusus alur loker:

- Kata sandi di-hash dengan scrypt, sesi memakai cookie, ada batas laju untuk login dan akun, serta batas laju scan per IP dan per barcode khusus akses dari internet (kiosk, jaringan lokasi, dan perintah admin loker tidak pernah dibatasi), dan kueri database berparameter.
- `/hmi` dan aksi scan sengaja **publik tanpa login**; pengamannya adalah barcode itu sendiri. Barcode statis bisa difoto atau dilihat orang lain, sehingga situs sebaiknya hanya bisa dijangkau dari jaringan lokasi, bukan dari internet.
- S7 PUT/GET tidak punya autentikasi yang berarti. Jaringan PLC harus terpisah (VLAN atau switch sendiri) dan hanya PC loker-nx yang boleh menjangkau port 102 PLC.
- HTTP di Wi-Fi lokasi tidak terenkripsi. Nyalakan client isolation di access point.

## 10. Cara menjalankan

Perintah lokal dan deploy lengkap ada di [arsitektur.md](arsitektur.md) bagian 6 dan 8.

- **PC lokasi (Windows):** `loker-web` berjalan di pm2 dan dijaga task Windows (Loker Server dan Loker HMI), tersambung ke PLC lewat jaringan lokal. Skrip di `deploy/windows`, dokumen di [deploy-windows-pm2.md](deploy-windows-pm2.md) dan [deploy-windows-kiosk.md](deploy-windows-kiosk.md).
- **Preview lewat internet:** VPS dengan simulator, dibuka lewat Cloudflare Tunnel (service HTTP ke port 3000). `PUBLIC_BASE_URL` berisi alamat `https://` supaya cookie sesi bertanda `Secure`.
- **Demo lokal:** `pnpm demo` membuat enam loker dan pengguna `demo1` sampai `demo8@loker.local`.
- **Aplikasi VB:** `apps\hmi-vb\build.cmd` menghasilkan `LokerHmi.exe`. Pakai `--kiosk` hanya di PC HMI di lokasi.

## 11. Yang belum teruji

Program PLC (SCL) belum pernah dikompilasi di TIA Portal, dan pulse perintah belum diuji pada PLC Siemens sungguhan. Scanner USB asli, layar sentuh 7 inci asli, dan skala layar monitor aslinya juga belum dicoba. Uji bangku di lokasi memverifikasinya dengan daftar periksa di spesifikasi.
