# Deploy di Windows dengan pm2 (port 3000)

Versi Windows dari [deploy-pm2.md](deploy-pm2.md). Skrip ada di `deploy/windows/pm2/` dan berjalan di Windows PowerShell 5.1 maupun PowerShell 7. Deploy dan rollback tidak butuh administrator.

## Syarat

- Git for Windows, Node.js 26 atau lebih baru, pnpm, pm2 (`npm install -g pm2`).
- Folder instalasi yang pendek, default `C:\loker-app` (path `node_modules` sangat dalam).
- Build di PC ini butuh sekitar 2 GB RAM kosong.

## First run

```powershell
git clone https://github.com/dhimasarista/loker-nx.git C:\loker-app\repo
powershell -ExecutionPolicy Bypass -File C:\loker-app\repo\deploy\windows\pm2\first-run.ps1 `
  -AdminEmail admin@contoh.com -OpenFirewall -AutostartTask
```

Opsi: `-Port 3000`, `-HostnameBind 127.0.0.1` (di belakang proxy), `-PublicBaseUrl https://...`, `-TrustProxy`, `-Driver simulated` atau `-Driver s7`.
`-OpenFirewall` membuka port hanya untuk subnet lokal dan `-AutostartTask` menjalankan `pm2 resurrect` saat login. Keduanya butuh PowerShell sebagai administrator.

Password admin acak dicetak **sekali** di akhir. Setelah itu app jalan di `http://localhost:3000`.

## Redeploy

```powershell
powershell -ExecutionPolicy Bypass -File C:\loker-app\repo\deploy\windows\pm2\deploy.ps1
```

Alurnya: fetch, build rilis baru di folder sendiri (app yang jalan tidak terganggu), snapshot database, pindahkan junction `current`, restart pm2, cek `/login` dan `/api/hmi/lockers`. Kalau health check gagal, rilis lama dipulihkan otomatis, skrip keluar dengan kode 1, dan rilis gagal disimpan sebagai `*.failed`. Tiga rilis yang sudah selesai build (ada `apps\web\.next\BUILD_ID`) disimpan; folder `*.failed` dan sisa tidak dihitung. Rilis lama dihapus di latar belakang, jadi deploy tidak menunggu, dan sisa yang gagal dihapus dicoba lagi pada deploy berikutnya. `-Force` membangun ulang commit yang sedang jalan, `-Ref v1.2.0` men-deploy branch atau tag lain.

## Rollback

```powershell
...\rollback.ps1 -List                      # daftar rilis dan snapshot database
...\rollback.ps1                            # rilis sebelumnya
...\rollback.ps1 -Target 223641             # rilis tertentu (nama atau sha)
...\rollback.ps1 -RestoreDb -Yes            # sekaligus pulihkan snapshot database terbaru
```

Memulihkan database membuang semua data setelah snapshot. Database aktif disalin dulu ke `before-restore-*.db`.

## Struktur folder

```
C:\loker-app\
  repo\       clone git
  releases\   satu folder per deploy
  current     junction ke rilis yang jalan
  shared\     .env dan data\loker.db (+ backups\)
  logs\       log pm2
```

Pengaturan ada di `shared\.env` (PORT, ADMIN_*, DRIVER, TRUST_PROXY, PUBLIC_BASE_URL). Ubah file itu lalu jalankan `deploy.ps1 -Force` atau `pm2 restart loker-web --update-env`.

## Batasan

- Satu instance saja (SQLite dan satu koneksi PLC). Jangan pakai mode cluster.
- Restart singkat saat redeploy, bukan nol-henti.
- Setelah reboot, pm2 tidak hidup sendiri kecuali memakai `-AutostartTask` (task saat login), `pm2 resurrect` manual, atau (disarankan untuk PC kiosk) task saat startup dari [deploy-windows-kiosk.md](deploy-windows-kiosk.md), yang juga menyalakan HMI.
- Diuji di Windows 11 dengan Node 26 dan pm2 5.4.3: first run, redeploy, pembaruan skrip otomatis, pembersihan rilis lama, health check gagal dengan pemulihan, rollback, dan restore database. Belum diuji: `-OpenFirewall` dan `-AutostartTask`, serta Windows Server.
