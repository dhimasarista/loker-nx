# Loker HMI (Windows, VB.NET)

Aplikasi Windows native untuk layar HMI di dekat loker. Fungsinya sama dengan halaman `/hmi` di web Loker: pengguna memilih **Simpan** atau **Ambil**, lalu scan barcode pribadi mereka dengan USB barcode scanner. Saat Simpan, pengguna tidak memilih loker: server memilihkan satu loker kosong secara acak. Aplikasi ini hanya front-end. Semua aturan (siapa boleh membuka loker mana, rate limit, status PLC) tetap di server, lewat public HTTP API `/api/hmi/*`.

Dibuat dengan VB.NET WinForms di atas .NET Framework 4.8, yang sudah terpasang di Windows 10 dan 11. Tidak perlu Visual Studio, NuGet, atau DLL tambahan.

## Build

Jalankan dari Command Prompt atau double-click:

```bat
apps\hmi-vb\build.cmd
```

Hasilnya `apps\hmi-vb\bin\LokerHmi.exe`. Script memakai compiler bawaan Windows di `C:\Windows\Microsoft.NET\Framework64\v4.0.30319\vbc.exe` (fallback ke folder `Framework` 32-bit). Build pertama juga menyalin `hmi.ini.example` ke `bin\hmi.ini`.

Unit test untuk state machine, scanner buffer, config, dan JSON parser:

```bat
apps\hmi-vb\tests\run-tests.cmd
```

Untuk memasang di PC HMI cukup salin `LokerHmi.exe` dan `hmi.ini` ke satu folder, misalnya `C:\LokerHmi\`.

## Konfigurasi

Alamat server dibaca dengan urutan berikut:

1. Command line: `LokerHmi.exe --server http://192.168.1.10:3000`
2. File `hmi.ini` di folder yang sama dengan exe, baris `server=http://192.168.1.10:3000`
3. Default `http://localhost:3000`

Opsi lain:

| Opsi                 | Arti                                                                                                                                                         |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--windowed 800x480` | Jendela biasa dengan border, client area seukuran itu. Untuk tes dan screenshot.                                                                             |
| `--hide-cursor`      | Sembunyikan kursor mouse (untuk monitor sentuh).                                                                                                             |
| `--kiosk`            | Layar penuh terkunci: selalu di atas, tidak di taskbar, Alt+F4 diblokir, fokus ditarik kembali. Untuk PC HMI di lokasi. Bisa juga `kiosk=true` di `hmi.ini`. |
| (tanpa opsi)         | Default: borderless, menutupi seluruh layar utama, **bisa ditutup** (Alt+F4, Ctrl+Shift+Q).                                                                  |

Server `https://` didukung (TLS 1.2 aktif).

## Menjalankan dan auto-start

Coba dulu dari Command Prompt di PC HMI:

```bat
C:\LokerHmi\LokerHmi.exe --server http://192.168.1.10:3000 --hide-cursor
```

Supaya terbuka otomatis setelah login Windows:

1. Tekan `Win + R`, ketik `shell:startup`, Enter.
2. Klik kanan di folder itu, **New > Shortcut**.
3. Target: `C:\LokerHmi\LokerHmi.exe --hide-cursor` (server diambil dari `hmi.ini`, atau tambahkan `--server ...`). Beri nama `Loker HMI`.
4. Atur **Settings > System > Power & battery > Screen and sleep** ke **Never** dan, kalau perlu, aktifkan auto-login Windows.

Aplikasi hanya berjalan satu instance. Menjalankan exe kedua kali tidak membuka jendela baru.

## Keluar (khusus petugas)

Dalam mode jendela (`--windowed`) pakai tombol X biasa. Dalam layar penuh tanpa `--kiosk`, `Alt + F4` juga berfungsi. Dalam `--kiosk` tidak ada tombol close, dan ada dua cara yang selalu berfungsi:

- Ketuk tulisan **SIMAS LOKER** di kiri atas **5 kali dalam 3 detik**.
- Dengan keyboard: `Ctrl + Shift + Q`.

`Esc` membatalkan layar scan (dan berfungsi seperti Batal/Kembali di layar lain).

## Alur dan timing

Sama dengan web `/hmi`:

- **Home**: tombol besar Simpan dan Ambil, tombol Bantuan di kanan atas, deretan sel loker (maksimal 6) dengan status Tersedia, Terpakai, atau Nonaktif. Sel loker hanya informasi, tidak bisa diketuk. Status diperbarui setiap 1 detik (konstanta `PollMs` di `src/HmiFlow.vb`, bukan di `hmi.ini`; sebelumnya 3 detik. Perubahan ini belum dikompilasi atau dijalankan: aplikasi VB tidak bisa dibangun di mesin dev ini).
- **Simpan**: langsung ke "Scan barcode kamu" dengan keterangan "Loker dipilihkan otomatis." Request scan hanya berisi `code` dan `intent: "store"`, tanpa `lockerId`; server memilih loker kosong secara acak. Kalau status terakhir tidak punya loker Tersedia, layar scan tidak muncul: tampil "Semua loker sedang dipakai" dengan tombol Kembali (kembali ke Home sendiri setelah 8 detik).
- **Ambil**: langsung ke "Scan barcode kamu".
- **Scan barcode kamu**: menunggu scanner. Kembali ke Home setelah 15 detik tanpa scan. Saat request berjalan tampil "Memeriksa..." dan input diabaikan.
- **Hasil**: label loker dari jawaban server (misalnya LOKER-03, ditampilkan 03) besar, "Halo {nama depan}." dan instruksi dari server. Kembali ke Home setelah 8 detik.
- **Error**: pesan dari server apa adanya (termasuk kalau loker habis tepat saat scan), langkah berikutnya, Kembali dan Bantuan. Kembali ke Home setelah 8 detik.
- **Bantuan**: kontak dari admin (telepon dan WhatsApp tampil besar), tombol Tutup, tertutup sendiri setelah 60 detik.

Barcode tidak pernah ditampilkan di layar.

## Resolusi

Layout dihitung dari ukuran client area setiap kali digambar, dengan ukuran font dari tinggi layar (seperti unit `dvh` di web) dan batas minimum piksel. Dites di 800x480, 1024x600, 1280x720, dan 1920x1080 landscape, tanpa scroll. Tombol minimal 48 px. Monitor portrait tidak didukung.

Aplikasi DPI-aware (PerMonitorV2) dan menggambar dalam piksel fisik, jadi scaling Windows 125% atau 150% tidak membuat tampilan blur.

## USB barcode scanner

Scanner harus bekerja sebagai **keyboard wedge**: mengetik kode lalu menekan **Enter**. Aplikasi mengumpulkan karakter hanya saat layar "Scan barcode kamu" tampil. Jeda lebih dari 1 detik antar karakter mereset buffer (itu manusia yang mengetik, bukan scanner). Cara tes scanner di Notepad ada di `docs/hmi.md` web Loker.

## Offline

Kalau server tidak bisa dijangkau, badge kuning **Offline, mencoba lagi** muncul di kanan atas. Tombol tetap bisa dipakai, tapi scan akan menampilkan "Koneksi ke sistem terputus, mencoba lagi". Badge hilang sendiri saat koneksi kembali.

## Pintu belum tertutup

Kalau satu pintu terbuka terlalu lama, server mengisi `doorWarning` di `GET /api/hmi/lockers`. HMI lalu menampilkan layar penuh "Ada pintu yang belum tertutup, mohon ditutup" dengan label loker (misalnya LOKER-03). Selama itu tombol, Bantuan, dan scanner tidak bekerja (server juga menolak scan dengan 423 `door_open`). Layar kembali ke Home sendiri setelah `doorWarning` kosong, yaitu setelah semua pintu tertutup dan masa tahan singkat di server. Kalau server tidak terjangkau, badge Offline muncul dan layar peringatan yang sedang tampil tetap tampil. Mock server: `--mode doorwarn` (atau `/__mode?set=doorwarn`).

## Troubleshooting

**Badge Offline tidak pernah hilang.** Cek alamat di `hmi.ini` atau `--server`, cek web Loker jalan di PC server, lalu buka `http://<server>:3000/api/hmi/lockers` di browser PC HMI. Harus keluar JSON `{"lockers":[...]}`. Cek juga Windows Firewall di PC server untuk port 3000.

**Scan tidak bereaksi.** Pastikan jendela HMI yang aktif (ketuk layar sekali), lalu scan lagi. Tes scanner di Notepad: kode harus muncul dan kursor pindah baris. Kalau tidak pindah baris, suffix Enter belum aktif di scanner.

**Scan selalu "Barcode tidak dikenal".** Layout keyboard Windows selain US bisa mengubah karakter yang diketik scanner. Pakai layout US.

**Jendela tidak menutupi taskbar atau muncul di monitor yang salah.** Aplikasi memakai monitor utama Windows. Atur monitor HMI sebagai **Main display** di **Settings > System > Display**.

**Layar error "Terjadi gangguan pada layar ini".** Ada exception di aplikasi. Layar kembali ke Home sendiri. Detail error tersimpan di `%LOCALAPPDATA%\LokerHmi\error.log`, kirim file itu ke developer.

**Build gagal "vbc.exe tidak ditemukan".** .NET Framework 4.8 belum terpasang atau rusak. Di Windows 10/11 aktifkan lewat **Windows Features**.

## Tes dengan mock server

Tanpa web Loker, jalankan mock API (butuh Node.js):

```bat
node apps\hmi-vb\tests\mock-server.mjs --port 3015
apps\hmi-vb\bin\LokerHmi.exe --server http://127.0.0.1:3015 --windowed 800x480
```

Barcode uji: `LKGOODSTORE1` (Simpan berhasil, server memberi A03), `LKGOODTAKE01` (Ambil berhasil), `LKUNKNOWN001` (tidak dikenal), `LKSLOW000001` (jawaban 3 detik). Ganti mode lewat `http://127.0.0.1:3015/__mode?set=full` (semua terpakai; scan Simpan dijawab 409 "Semua loker sedang dipakai"), `empty`, `down` (server seolah mati), `doorwarn` (layar peringatan pintu, semua scan dijawab 423), atau `normal`.

## API yang dipakai

| Request                               | Jawaban                                                                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/hmi/lockers`                | `{"lockers":[{"id","label","state":"available"\|"used"\|"disabled"}]}`, opsional `help` dan `doorWarning` (daftar label) di dalamnya |
| `GET /api/hmi/help`                   | `{"title","lines":[{"label","value","large"}]}`                                                                                      |
| `POST /api/hmi/scan` `{code, intent}` | 200 `{"ok":true,"action","lockerId","lockerLabel","firstName","instruction"}` atau 4xx/5xx `{"ok":false,"code","message","hint"}`    |

Timeout: 5 detik untuk status dan Bantuan, 10 detik untuk scan (sama dengan web). Bantuan diperbarui setiap 30 detik.

## Struktur kode

| File               | Isi                                                                 |
| ------------------ | ------------------------------------------------------------------- |
| `src/HmiFlow.vb`   | State machine tanpa UI (port dari `hmi-flow.ts`), diuji di `tests/` |
| `src/Input.vb`     | Buffer scanner dan gesture keluar                                   |
| `src/ApiClient.vb` | HTTP client dan JSON parser (`JavaScriptSerializer`)                |
| `src/AppConfig.vb` | Command line dan `hmi.ini`                                          |
| `src/Models.vb`    | Bentuk data API                                                     |
| `src/Painter.vb`   | Warna (dari token hero di `globals.css`), font, tombol, sel loker   |
| `src/Screens.vb`   | Layout semua layar                                                  |
| `src/MainForm.vb`  | Jendela: tap, keyboard, timer, polling                              |
| `src/Program.vb`   | Entry point, single instance, crash handler, `error.log`            |
