# apps/kiosk

Layar kiosk Windows untuk loker-nx (Flutter). Hanya membaca data: daftar loker dan statusnya, QR dinamis untuk dipindai HP, nama Wi-Fi, jam, dan status koneksi. Kiosk tidak pernah mengubah data.

Kontrak yang diikuti: `docs/superpowers/specs/2026-12-05-runtime-contract.md` (bagian Kiosk, Snapshot, SSE) dan "Alur QR" di `docs/superpowers/specs/2026-11-23-loker-nx-design.md`.

## Menjalankan saat development

Butuh Flutter (stable) dan Visual Studio 2022 dengan workload "Desktop development with C++".

```powershell
cd apps/kiosk
flutter pub get
flutter run -d windows `
  --dart-define=KIOSK_TOKEN=<token-yang-sama-dengan-web> `
  --dart-define=LOKER_API_BASE=http://localhost:3000 `
  --dart-entrypoint-args=--windowed
```

Tanpa `--windowed` aplikasi langsung borderless fullscreen di monitor utama. Tutup dengan Alt+F4.

Lewat Nx (dari root repo): `nx run kiosk:analyze`, `nx run kiosk:flutter-test`, `nx run kiosk:build-windows`, `nx run kiosk:run`. Nama target sengaja bukan `lint`/`test`/`build` karena CI di Ubuntu tidak punya Flutter.

## Konfigurasi

| Kunci | Default | Arti |
|---|---|---|
| `KIOSK_TOKEN` | wajib | Bearer token kiosk, sama dengan `KIOSK_TOKEN` di web, minimal 32 karakter |
| `LOKER_API_BASE` | `http://localhost:3000` | Base URL `apps/web` |

Urutan pencarian, yang pertama terisi dipakai:

1. `--dart-define` saat build atau run.
2. Environment variable proses.
3. `kiosk.json` di folder yang sama dengan `loker_kiosk.exe`.

Format `kiosk.json`:

```json
{
  "LOKER_API_BASE": "http://192.168.1.10:3000",
  "KIOSK_TOKEN": "isi-token-minimal-32-karakter-di-sini"
}
```

Token kosong, terlalu pendek, atau `kiosk.json` yang rusak menampilkan layar error konfigurasi. Token yang ditolak server (401) menampilkan "Token kiosk salah, periksa konfigurasi". Kiosk tetap mencoba lagi di latar belakang, jadi setelah token di server diperbaiki layar pulih sendiri.

Saat `flutter run`, exe ada di `build\windows\x64\runner\Debug\`, jadi `kiosk.json` untuk development ditaruh di sana (atau pakai `--dart-define`).

## Perilaku

- `GET /api/kiosk/lockers` saat start, lalu SSE `GET /api/kiosk/events` untuk perubahan langsung (`event: snapshot` mengganti data, `event: door` menyorot loker sebentar, `: ping` menjaga koneksi).
- SSE putus: sambung ulang dengan backoff 1, 2, 4, 8, lalu 10 detik, mengirim `Last-Event-ID`. Selama putus, snapshot diambil ulang tiap 15 detik. Tidak ada data sama sekali selama 45 detik (ping server tiap 15 detik) dianggap koneksi mati.
- QR: `GET /api/kiosk/qr` tiap `refreshSeconds`, atau lebih awal bila `expiresAt` lebih dekat. Bila refresh gagal sampai QR kedaluwarsa, QR disembunyikan sampai berhasil lagi. Bila jam PC kiosk jauh berbeda dengan server, kiosk memakai `refreshSeconds` saja.
- Server tidak terjangkau: data terakhir tetap tampil, status bar menunjukkan "Tidak terhubung ke server".
- Banner merah "Perangkat loker offline" saat `gateway.online` atau `gateway.plcOnline` bernilai false.

## Instalasi di PC lokasi

1. Build di mesin development:

   ```powershell
   cd apps/kiosk
   flutter build windows --release
   ```

   Hasilnya di `build\windows\x64\runner\Release\`. Salin seluruh folder itu (exe, semua `.dll`, folder `data\`) ke PC kiosk, misalnya `C:\LokerKiosk\`. Jangan salin exe saja.
2. Taruh `kiosk.json` di `C:\LokerKiosk\` (atau set environment variable sistem). Batasi akses file itu ke akun kiosk dan admin karena berisi token.
3. Pastikan PC kiosk bisa membuka `LOKER_API_BASE` (satu jaringan dengan server web).
4. Jalankan otomatis saat login, pilih salah satu:
   - Shortcut ke `C:\LokerKiosk\loker_kiosk.exe` di folder `shell:startup` (Win+R, ketik `shell:startup`).
   - Task Scheduler: Create Task, trigger "At log on" untuk akun kiosk, action start `C:\LokerKiosk\loker_kiosk.exe` dengan "Start in" `C:\LokerKiosk`. Di tab Settings aktifkan "If the task fails, restart every 1 minute".
5. Aktifkan auto-login untuk akun kiosk dan matikan sleep layar di Power settings. Aplikasi juga meminta Windows menjaga layar tetap menyala selama berjalan.

### Windows Assigned Access

Untuk kiosk yang terkunci, pakai akun lokal standar khusus kiosk. Assigned Access single-app (Settings, Accounts, Other users, Set up a kiosk) ditujukan untuk aplikasi Store/UWP dan Edge. Untuk aplikasi Win32 seperti ini pakai Shell Launcher atau konfigurasi Assigned Access lewat XML (Intune/MDM atau PowerShell). Ketersediaannya tergantung edisi dan versi Windows, periksa dokumentasi Microsoft untuk edisi yang dipakai. Tanpa itu, akun standar terbatas ditambah autostart di atas sudah cukup untuk versi pertama.
