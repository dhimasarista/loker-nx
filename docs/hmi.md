# HMI loker

HMI adalah layar publik di dekat loker. Pengguna memakainya untuk menyimpan dan mengambil barang dengan barcode pribadi mereka, tanpa login dan tanpa ponsel. Layarnya monitor 7 inci biasa yang menjalankan browser dalam mode fullscreen, tersambung ke PC lokasi (PC yang menjalankan web Loker).

URL: `http://<IP-PC>:3000/hmi`, misalnya `http://192.168.1.10:3000/hmi`.

## Alur di layar

- **Simpan**: langsung ke layar "Scan barcode kamu" (dengan keterangan "Loker dipilihkan otomatis."). Pengguna tidak memilih loker: setelah scan, server memilihkan satu loker kosong secara acak, dan layar hasil menampilkan label loker itu (misalnya "A03"), "Halo {nama depan}.", dan instruksinya. Loker terbuka. Setelah pintu ditutup lagi, door sensor melaporkan pintu tertutup dan loker terkunci atas nama pengguna itu. Kalau saat Simpan ditekan tidak ada loker Tersedia (menurut status terakhir), layar scan tidak muncul: yang tampil "Semua loker sedang dipakai" dengan tombol Kembali.
- **Ambil**: langsung scan barcode. Loker milik pengguna terbuka. Setelah pintu ditutup lagi, loker kembali kosong.
- **Bantuan**: menampilkan kontak petugas yang diisi admin. Tertutup otomatis setelah 60 detik.

Layar yang ada:

- **Home**: tombol Simpan, Ambil, dan Bantuan, plus 6 sel loker dengan status Tersedia, Terpakai, atau Nonaktif. Sel loker hanya informasi, tidak bisa diketuk.
- **Scan barcode kamu**: untuk Simpan dan Ambil, dengan tombol Batal.
- **Semua loker sedang dipakai**: hanya kalau Simpan ditekan saat tidak ada loker Tersedia, dengan tombol Kembali.
- **Hasil**: label loker besar, "Halo {nama depan}.", instruksi, dan tombol Selesai.
- **Error**: pesan dari server, langkah berikutnya, Kembali dan Bantuan.

Tidak ada batas waktu pemakaian. Layar scan kembali ke Home setelah 15 detik tanpa scan, layar hasil, error, dan "Semua loker sedang dipakai" setelah 8 detik. Status loker di Home diperbarui setiap 1 detik. Perubahan pintu sampai ke API sekitar 0,5 detik setelah pintu berubah (filter pantulan `S7_DOOR_DEBOUNCE_MS`, default 500 ms, ditambah poll PLC 200 ms).

Layar hanya menampilkan label loker, statusnya, dan nama depan pengguna setelah scan berhasil. Email, barcode, dan nama lengkap tidak pernah tampil.

## Resolusi

Layout dibuat untuk 800x480 dan 1024x600 landscape, tanpa scroll. Di 1280x720 atau monitor desktop tampilannya membesar dan tetap utuh. Monitor portrait tidak didukung.

## Menjalankan fullscreen di monitor HMI

Pakai Microsoft Edge atau Google Chrome dalam kiosk mode, yang membuka halaman fullscreen tanpa address bar, tab, atau tombol close.

1. Coba dulu dari Command Prompt di PC yang terhubung ke monitor HMI:

   ```bat
   "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --kiosk http://192.168.1.10:3000/hmi --edge-kiosk-type=fullscreen --no-first-run
   ```

   Untuk Chrome:

   ```bat
   "C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk http://192.168.1.10:3000/hmi --no-first-run
   ```

   Kalau browser berjalan di PC yang sama dengan server, `http://localhost:3000/hmi` juga bisa.

2. Supaya terbuka otomatis setelah PC menyala, buat shortcut startup:
   - Tekan `Win + R`, ketik `shell:startup`, Enter.
   - Klik kanan di folder itu, **New > Shortcut**, isi target dengan perintah di langkah 1 (lengkap dengan path browser dan URL), beri nama misalnya `Loker HMI`.
   - Tutup semua jendela Edge atau Chrome lain sebelum mencoba, karena browser yang sudah terbuka bisa mengabaikan flag `--kiosk`.

3. Matikan sleep dan screen off: **Settings > System > Power & battery > Screen and sleep**, set semua ke **Never**. Halaman juga meminta Screen Wake Lock dari browser, tapi itu tidak menggantikan pengaturan Windows.

4. Monitor sentuh dengan layar 7 inci kadang dianggap tablet oleh Windows. Kalau keyboard on-screen muncul, matikan **Settings > Time & language > Typing > Touch keyboard > Show the touch keyboard when there's no keyboard attached**.

Keluar dari kiosk mode: `Alt + F4`.

## USB barcode scanner

Scanner harus bekerja sebagai **keyboard wedge** (USB HID keyboard): saat membaca barcode, scanner "mengetik" kodenya lalu menekan **Enter**. Hampir semua scanner USB murah sudah begini secara default. Kalau suffix-nya Tab atau tidak ada, ubah ke Enter (CR) dengan barcode konfigurasi di manual scanner.

Cara tes:

1. Buka Notepad di PC tempat scanner dicolok.
2. Scan barcode pengguna. Kode seperti `LKABCD234567` harus muncul, lalu kursor pindah ke baris baru.
3. Kalau kodenya muncul tapi tidak pindah baris, suffix Enter belum aktif. Kalau hurufnya kacau, cek layout keyboard Windows (pakai US).

Scanner dicolok ke PC yang menjalankan browser HMI, bukan ke server (kalau keduanya berbeda).

## Kontak Bantuan

Admin mengisi kontak di **Sistem > HMI help**: judul, nama petugas, telepon, WhatsApp, email, jam layanan, dan satu catatan bebas. Semua teks tampil apa adanya ke pengguna, jadi tulis dalam bahasa Indonesia yang sederhana. Field kosong tidak ditampilkan. Kalau semua kosong, HMI menampilkan "Hubungi petugas di lokasi." Perubahan muncul di HMI dalam beberapa detik tanpa reload. Setiap simpan tercatat di audit log sebagai `help_save`.

Nomor telepon dan WhatsApp tampil sebagai teks besar, bukan link, karena kiosk tidak bisa menelepon.

## /hmi publik, artinya apa

Halaman `/hmi`, endpoint `/api/hmi/*`, dan action scan tidak butuh login, cookie, atau pairing. Siapa pun yang bisa membuka URL itu bisa melihat status loker dan mencoba scan. Barcode-lah yang menjadi kunci: tanpa barcode yang valid, tidak ada loker yang terbuka.

Konsekuensinya:

- **Jangan expose web Loker ke internet publik.** Jalankan hanya di jaringan lokal lokasi. Siapa pun yang tahu barcode seseorang (misalnya dari foto kartu) dan bisa menjangkau server bisa membuka loker orang itu.
- Rate limit hanya untuk klien dengan IP publik (akses lewat Cloudflare Tunnel): 30 scan per menit per IP, 10 percobaan per menit per barcode, dan 120 request baca (`lockers` dan `help` digabung) per menit per IP. Kiosk dan jaringan lokasi (127.0.0.0/8, ::1, 10/8, 172.16/12, 192.168/16, fc00::/7, link-local) tidak pernah dibatasi, dan perintah admin (Buka, Lepas, uji I/O) tidak punya limit. Barcode yang tidak dikenal dijawab dengan pesan umum "Barcode tidak dikenal".
- Status loker yang tampil tidak memuat nama atau email.
- IP klien ditentukan `server.mjs`, bukan header dari klien: IP koneksi TCP, dan hanya dari koneksi loopback dengan `TRUST_PROXY=true` dipercaya `CF-Connecting-IP`. Request tunnel datang dari cloudflared di 127.0.0.1 tetapi membawa IP publik pengunjung, jadi tetap dibatasi. Header palsu dari klien non-loopback diabaikan, sehingga tidak bisa menyamar sebagai IP lokal. Request Cloudflare tanpa IP klien dianggap "unknown" (dibatasi), bukan lokal.

## API for custom clients

Tiga endpoint publik ini dipakai halaman `/hmi` sendiri dan bisa dipakai klien lain, misalnya aplikasi HMI native (VB.NET WinForms, C#, Python) yang menerima scanner langsung. Tidak perlu login, cookie, atau token, dan tidak ada header CORS (klien native tidak butuh). Semua response memakai `Cache-Control: no-store` dan berformat JSON UTF-8. Ganti `192.168.1.10` dengan IP PC server.

Scan dari endpoint ini dan dari layar `/hmi` memakai fungsi server yang sama, jadi rate limit (hanya IP publik) dan aturannya sama persis.

### `GET /api/hmi/lockers`

Status loker, maksimal 6, urut id. Tidak ada nama atau email.

```bash
curl http://192.168.1.10:3000/api/hmi/lockers
```

```json
{
  "lockers": [
    { "id": "A01", "label": "LOKER-01", "state": "used" },
    { "id": "A02", "label": "LOKER-02", "state": "available" },
    { "id": "A05", "label": "LOKER-05", "state": "disabled" }
  ],
  "doorWarning": []
}
```

`state`: `available` (kosong, bisa diberikan server saat Simpan), `used` (sedang dipakai, atau pintunya terbuka), `disabled` (dimatikan admin). Layar `/hmi` memanggilnya setiap 1 detik.

`doorWarning`: daftar label loker yang pintunya terbuka terlalu lama, kosong bila tidak ada. Klien lama yang tidak membaca field ini tetap jalan. Selama tidak kosong, tampilkan layar peringatan dan jangan terima scan (lihat bagian Pintu belum tertutup di bawah).

### `GET /api/hmi/help`

Teks Bantuan yang diisi admin di Sistem > HMI help. Hanya field yang terisi, urutan tetap. `large: true` untuk telepon dan WhatsApp. `label` kosong berarti baris catatan bebas.

```bash
curl http://192.168.1.10:3000/api/hmi/help
```

```json
{
  "title": "Butuh bantuan?",
  "lines": [
    { "label": "Telepon", "value": "+62778123456", "large": true },
    { "label": "", "value": "Hubungi petugas di lokasi.", "large": false }
  ]
}
```

Untuk klien publik yang melewati limit baca, kedua endpoint GET menjawab `429` dengan header `Retry-After` (detik) dan body `{"error":{"code":"rate_limited","message":"..."}}`.

### `POST /api/hmi/scan`

Body JSON, maksimal 1 KB, `Content-Type: application/json`. Key lain selain tiga ini ditolak.

| Field      | Tipe                        | Keterangan                                                                                                                                                                                                     |
| ---------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `code`     | string, 1-64 karakter       | Barcode persis seperti diketik scanner. Spasi dan Enter di ujung dibuang.                                                                                                                                      |
| `intent`   | `"store"` atau `"retrieve"` | Simpan atau Ambil.                                                                                                                                                                                             |
| `lockerId` | string atau null, opsional  | Biasanya tidak dikirim: untuk Simpan server memilih loker kosong secara acak, dan layar `/hmi` tidak pernah mengirimnya. Tetap diterima demi klien lama (`id` dari `/api/hmi/lockers`). Diabaikan untuk Ambil. |

```bash
curl -X POST http://192.168.1.10:3000/api/hmi/scan \
  -H "Content-Type: application/json" \
  -d '{"code":"LKC5DL2C8WSX","intent":"store"}'
```

Berhasil, `200`:

```json
{
  "ok": true,
  "action": "assign",
  "lockerId": "A02",
  "lockerLabel": "LOKER-02",
  "firstName": "Budi",
  "instruction": "Taruh barangmu, lalu tutup pintu."
}
```

`action`: `assign` (Simpan, loker baru), `reopen` (Simpan lagi sebelum pintu ditutup), `retrieve` (Ambil). `lockerId` dan `lockerLabel` adalah loker yang dipilih server. Tampilkan `lockerLabel` besar, "Halo {firstName}.", dan `instruction`. Jangan tampilkan apa pun selain itu.

Gagal, status 4xx/5xx:

```json
{
  "ok": false,
  "code": "not_found",
  "message": "Barcode tidak dikenal",
  "hint": "Pakai barcode dari akun kamu. Kalau tetap gagal, tekan Bantuan.",
  "chooseAgain": false
}
```

Tampilkan `message`, lalu `hint` kalau tidak null. `chooseAgain: true` hanya bisa muncul kalau klien mengirim `lockerId` dan loker itu baru saja diambil orang lain. Klien yang tidak mengirim `lockerId` (seperti `/hmi`) cukup menampilkan pesannya sebagai error biasa.

| Status | `code`              | Contoh `message`                                                                                                                                                          |
| ------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | `validation_failed` | "Barcode tidak terbaca" (JSON rusak, field salah, atau key tidak dikenal)                                                                                                 |
| 413    | `validation_failed` | Body lebih dari 1 KB                                                                                                                                                      |
| 404    | `not_found`         | "Barcode tidak dikenal", "Kamu belum menyimpan barang. Pilih Simpan."                                                                                                     |
| 409    | `conflict`          | "Semua loker sedang dipakai", "Loker itu baru saja dipakai orang lain. Pilih loker lain." (`chooseAgain: true`), "Kamu sudah menyimpan barang di LOKER-01. Pilih Ambil." |
| 429    | `rate_limited`      | "Terlalu banyak percobaan, coba lagi sebentar lagi" (hanya untuk IP publik; dengan `Retry-After` kalau limit per IP)                                                                             |
| 503    | `device_offline`    | "Perangkat loker sedang offline, coba lagi sebentar lagi"                                                                                                                 |
| 423    | `door_open`         | "Ada pintu yang belum tertutup, mohon tutup dulu" (selama ada peringatan pintu; tidak menghabiskan rate limit)                                                           |

Endpoint ini tidak punya proteksi CSRF karena memang publik dan tanpa cookie. Yang melindungi loker adalah barcode, jadi aturan "jangan expose ke internet publik" di atas berlaku juga untuk klien custom.

## Pintu belum tertutup

Pintu yang terbuka lebih lama dari `DOOR_OPEN_WARN_S` (default 60 detik, 10 sampai 3600) membuat layar HMI menampilkan "Ada pintu yang belum tertutup, mohon ditutup" dengan label lokernya. Selama itu HMI tidak bisa dipakai dan scan ditolak. Layar kembali normal setelah semua pintu terbaca tertutup, ditambah masa tahan `DOOR_CLEAR_HOLD_S` (default 3 detik, 0 sampai 60) supaya tidak berkedip.

- Server: waktu pintu mulai terbuka disimpan per loker (`door_open_at`, `door_closed_at`), dihitung dari bacaan PLC yang sudah lolos filter `S7_DOOR_DEBOUNCE_MS`. Pintu yang pertama kali terbaca terbuka mulai dihitung saat itu, tidak dari waktu sebelumnya, dan tidak ada event palsu. Pintu `?` (PLC offline) tidak dihitung; pakai badge Offline yang sudah ada.
- Pintu yang terbuka karena proses sah (Simpan, Ambil, Buka dari admin, Uji PLC) juga dihitung bila melewati batas.
- Pintu yang ditutup lalu dibuka lagi dalam 60 detik, setelah terbuka minimal 10 detik, dihitung sebagai satu pembukaan yang sama.
- Web `/hmi` dan HMI VB memakai field `doorWarning` yang sama. Saat peringatan mulai, layar yang sedang dipakai (scan, Bantuan) ditutup dan setelah peringatan hilang layar kembali ke Home.
- Setelan `DOOR_OPEN_WARN_S` dan `DOOR_CLEAR_HOLD_S` dibaca dari tabel `plc_settings`, lalu environment, lalu default; nilai di luar rentang dianggap kosong. Tidak ada isian di halaman Sistem, dan perubahan berlaku tanpa restart.

## Troubleshooting

**Badge kuning "Offline, mencoba lagi" di pojok kanan atas.** Browser tidak bisa menjangkau server. Cek service web di PC lokasi jalan, kabel atau Wi-Fi monitor HMI tersambung, dan IP di URL benar. Badge hilang sendiri begitu koneksi kembali, tidak perlu reload.

**"Perangkat loker sedang offline".** Server jalan tapi PLC tidak online: PLC loop berhenti, kabel atau PLC mati, atau server baru start dan belum tersambung ke PLC. Scan Simpan dan Ambil ditolak sampai PLC kembali, dan tidak ada loker yang ditetapkan. Cek panel Koneksi PLC di halaman Sistem.

**Scan tidak terbaca di layar "Scan barcode kamu".** Input tersembunyi yang menerima scan kehilangan fokus. Ketuk layar sekali, lalu scan lagi. Kalau tetap tidak bisa, tes scanner di Notepad (lihat di atas). Pastikan tidak ada jendela lain (notifikasi Windows, dialog update) di depan browser.

**Scan masuk tapi selalu "Barcode tidak dikenal".** Cek di Notepad bahwa kode yang diketik scanner sama persis dengan barcode di akun pengguna (layout keyboard selain US bisa mengubah karakter).

**Loker terbuka tapi tidak pernah "selesai" (tetap Terpakai setelah Ambil, atau tidak terkunci setelah Simpan).** Sistem menunggu door sensor melaporkan pintu tertutup. Pastikan pintu benar-benar tertutup rapat, lalu cek input pintu loker itu di **Sistem > I/O test tools**. Kalau sensor tidak pernah berubah, cek kabel sensor dan mapping `doorInput` di register map.

**Layar mati atau masuk sleep.** Atur Screen and sleep ke Never (lihat langkah 3 di atas).
