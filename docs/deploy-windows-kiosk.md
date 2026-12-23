# PC kiosk Windows: hidup sendiri setelah mati listrik

Target: PC di loker yang menjalankan server Node (pm2) dan HMI VB. Setelah listrik mati atau PC reboot, tanpa ada yang login manual: server hidup dulu, lalu HMI tampil di depan semua program. Dasar: [deploy-windows-pm2.md](deploy-windows-pm2.md) dan [apps/hmi-vb/README.md](../apps/hmi-vb/README.md).

## Urutan setelah PC menyala

1. BIOS menyalakan PC sendiri (setting kamu, lihat bawah).
2. Windows start. Task **Loker Server** jalan saat startup, tanpa login dan tanpa delay trigger. Skrip `keep-server-alive.ps1` memeriksa `/api/hmi/lockers` (PORT dari `shared\.env`) tiap 5 detik selama 5 menit pertama, lalu tiap 30 detik. Kalau belum menjawab 200 dan pm2 tidak punya app `online`, skrip menjalankan `pm2 startOrReload` rilis `current` (tidak bergantung pada `dump.pm2`), dan `pm2 resurrect` hanya sebagai cadangan. App yang `online` tapi port masih diam diberi waktu 180 detik sebelum di-restart (`next start` pertama setelah boot di HDD memakai sekitar 50 detik). Semua panggilan pm2 punya batas waktu 60 detik; client yang menggantung dimatikan sendiri dan putaran berikutnya mencoba lagi. Selama task **Loker Deploy** berstatus Running, skrip tidak melakukan apa-apa (tidak restart, tidak `pm2 kill`): build di HDD ini bisa membuat app tidak menjawab 20 menit lebih. Sinyalnya status task, bukan `.deploy.lock` (file itu tidak pernah dihapus). Deploy yang Running lebih dari 60 menit (`-DeployMaxMinutes`) dianggap macet dan pemeriksaan normal lanjut. Tidak pernah berhenti.
3. Windows auto-login ke akun kiosk (setting kamu).
4. Task **Loker HMI** jalan saat login. `start-hmi.ps1` menunggu `http://127.0.0.1:<port>/api/hmi/lockers` menjawab 200 (maksimal 180 detik, lalu HMI tetap dibuka dan menampilkan badge Offline sampai server siap), menjalankan `LokerHmi.exe --kiosk --hide-cursor`, dan membukanya lagi 5 detik setelah HMI tertutup atau crash, selamanya.
5. Mode `--kiosk` sudah selalu di atas, tanpa taskbar, dan menarik fokus kembali. `bring-to-front.ps1` (dipanggil watchdog tiap 30 detik) menambah dorongan lewat Win32 kalau ada program lain yang sempat menutupi. Kode VB tidak diubah.

## Yang sudah ada di dalam aplikasi

- **pm2**: `deploy/pm2/ecosystem.config.cjs` memakai `max_restarts: 1000000` dan `exponential_backoff_restart_delay: 100` (jeda naik dari 100 ms sampai 15 detik, reset setelah 30 detik stabil). Sebelumnya `max_restarts: 10`: setelah 10 crash cepat pm2 menyerah ("errored"). Perubahan ini berlaku setelah `deploy.ps1 -Force`.
- **Koneksi PLC** (di dalam proses server, `packages/drivers/src/s7-driver.ts`): kalau PLC mati atau belum boot, `start()` tidak pernah gagal dan server tetap naik. Tiap putaran poll mencoba connect lagi; kalau gagal, jeda 1 detik lalu berlipat dua sampai maksimal 10 detik, selamanya, tanpa batas percobaan. Saat PLC kembali: log "S7 link back online", semua bit perintah dibersihkan ke 0 lebih dulu, lalu jalan normal. Selama offline status PLC di server offline dan scan di HMI (Simpan dan Ambil) ditolak dengan pesan offline sebelum loker dipilih. Tidak ada celah yang ditemukan.

## Pasang

Di PC kiosk, PowerShell sebagai administrator. Prasyarat: first run sudah selesai ([deploy-windows-pm2.md](deploy-windows-pm2.md)), `pm2 save` sudah dijalankan (first-run dan deploy melakukannya), akun kiosk pernah login satu kali.

```powershell
# 1. Salin HMI (build: apps\hmi-vb\build.cmd)
New-Item -ItemType Directory -Force C:\loker-app\hmi | Out-Null
Copy-Item apps\hmi-vb\bin\LokerHmi.exe, apps\hmi-vb\bin\hmi.ini C:\loker-app\hmi\
# hmi.ini: server=http://localhost:3000

# 2. Lihat rencana dulu, lalu pasang
powershell -ExecutionPolicy Bypass -File C:\loker-app\repo\deploy\windows\hmi\install-kiosk.ps1 -KioskUser "PC\kiosk" -WhatIf
powershell -ExecutionPolicy Bypass -File C:\loker-app\repo\deploy\windows\hmi\install-kiosk.ps1 -KioskUser "PC\kiosk"
```

- Task server berjalan sebagai akun kiosk dengan logon tipe S4U: Windows tidak menyimpan password, skrip tidak pernah menanyakannya. Kalau task itu tidak mau jalan di PC kamu (lihat Last Run Result di Task Scheduler), ulangi dengan `-PromptPassword`: password ditanya sekali, hanya diberikan ke Task Scheduler, tidak ditulis ke file atau log.
- Task lama `Loker pm2 resurrect` (dari `-AutostartTask`) dihapus. Pasang ulang aman (idempotent).
- Coba tanpa reboot: `Start-ScheduledTask 'Loker Server'`, `Start-ScheduledTask 'Loker HMI'`.
- Lepas: `install-kiosk.ps1 -Uninstall` (file, pm2, dan app tidak disentuh).
- Waktu boot yang diharapkan: Windows di PC ini (HDD, banyak layanan Siemens/PostgreSQL) baru selesai sibuk sekitar 2 sampai 3 menit setelah boot. Boot 23:30:33 (22 Des 2026): task jalan 23:31:31, proses PowerShell baru ada 23:31:54, dan baris log pertama baru 23:33:11. Sebelum perbaikan port 3000 belum menjawab sampai lebih dari 7 menit setelah boot (resurrect menggantung, app baru hidup setelah client macet dimatikan dengan tangan), dan tes reboot 21:20 butuh sekitar 2 menit 45 detik. Setelah perbaikan baris `script began` di log menunjukkan kapan skrip benar-benar mulai, dan port 3000 seharusnya menjawab sekitar 50 detik (start dingin) setelah skrip mulai. Angka setelah perbaikan belum diukur lewat reboot.
- Task server memakai prioritas 4 (bukan 7 bawaan, setara Below normal): proses anak seperti node mewarisinya, dan saat boot mereka berebut disk dengan layanan lain.
- Deploy berjalan dengan prioritas Below normal (diatur `run-detached.ps1`), supaya build tidak merebut CPU dan disk dari app.
- Skrip watchdog dibaca dari `C:\loker-appepo\deploy\windows\pm2` dan diperbarui deploy lewat `git merge --ff-only`, tetapi proses yang sudah berjalan memakai versi lama sampai task **Loker Server** dimulai ulang (reboot atau Stop lalu Start task).
- Log: `C:\loker-app\logs\keep-server-alive.log` (satu baris per aksi, bukan per pengecekan, maksimal 1 MB) dan `hmi-watchdog.log`.
- Path `node` dan `pm2` dicari sendiri (`%APPDATA%\npm\pm2.cmd`, `C:\Program Files\nodejs`, lalu PATH), karena task tanpa profil tidak punya PATH pengguna.
- Tes offline parser jlist (termasuk env dengan key beda huruf besar/kecil): `powershell -File deploy\windows\pm2\keep-server-alive.ps1 -SelfTest`; tes pemilihan rilis: `deploy\windows\pm2\tests\test-releases.ps1`.
- Mode perawatan: buat file `C:\loker-app\hmi\maintenance.flag`, lalu tutup HMI (ketuk **SIMAS LOKER** 5 kali, atau `Ctrl+Shift+Q`). Watchdog tidak membukanya lagi sampai file itu dihapus. Tanpa file itu, HMI yang ditutup akan dibuka lagi.

## Setting Windows yang kamu putuskan sendiri (tidak diotomatiskan)

- **Auto-login** akun kiosk: `netplwiz` (hilangkan centang "Users must enter a user name and password"), atau Sysinternals Autologon yang menyimpan password terenkripsi di LSA. Memakai akun khusus (bukan admin) disarankan. Password tidak boleh masuk repo. Akun harus punya password agar auto-login lewat Autologon bisa dipakai.
- **Sleep dan kunci layar mati**: Settings > Power: screen dan sleep **Never**; matikan lock screen dan "require sign-in after sleep"; matikan screen saver.
- **Windows Update**: atur Active hours selebar mungkin dan jangan restart paksa di jam ramai (Group Policy "No auto-restart with logged on users" bila Pro). Update tetap bisa me-reboot PC; setelah reboot semuanya hidup sendiri dengan alur di atas.
- **BIOS**: "Restore on AC Power Loss" / "After Power Failure" = **Power On**. Tanpa ini PC tetap mati setelah listrik kembali dan skrip tidak berguna. Pertimbangkan UPS.
- **Opsional, kunci kiosk sungguhan**: Assigned Access (satu aplikasi, Windows 11) atau Shell Launcher (Enterprise/Education) membuat `LokerHmi.exe` menjadi shell, tanpa desktop. Ini menggantikan task HMI (watchdog dari Shell Launcher: restart shell). Tidak dibuat di sini.

## Daftar tes (lakukan di PC kiosk, catat hasilnya)

1. **Cabut listrik** saat semua jalan, nyalakan lagi. Harapan: tanpa menyentuh apa pun, server menjawab di `/api/hmi/lockers` dalam kurang dari 2 menit, HMI tampil layar penuh di atas semua jendela.
2. **Matikan node**: `taskkill /F /IM node.exe`. Harapan: pm2 menghidupkannya dalam hitungan detik (`pm2 status` menunjukkan restart bertambah).
3. **Matikan pm2 dan node sekaligus**: `pm2 kill`. Harapan: dalam sekitar 5 detik `keep-server-alive` menjalankan `startOrReload` (cek log).
4. **Matikan HMI**: `taskkill /F /IM LokerHmi.exe`. Harapan: muncul lagi dalam sekitar 5 detik. Ulangi 5 kali.
5. **Buka program lain di atas HMI** (Notepad, tekan Win). Harapan: HMI kembali ke depan.
6. **PLC mati lalu nyala**: server dan HMI tetap jalan, badge PLC offline; nyalakan PLC, sistem pulih sendiri dalam sekitar 10 detik tanpa restart.
7. **Server belum siap saat login**: reboot, perhatikan HMI menunggu server lalu terhubung.
8. **Mode perawatan**: buat `maintenance.flag`, tutup HMI, pastikan tidak muncul lagi; hapus file, HMI muncul.

## Belum diuji

Semuanya yang butuh PC kiosk sungguhan belum dijalankan: reboot dan mati listrik, auto-login, pendaftaran task (hanya dicek sintaks dan `-WhatIf`), `pm2 resurrect` dari task startup tanpa login (logon S4U tidak memuat profil/registry pengguna; kalau gagal pakai `-PromptPassword`), perilaku topmost dan fokus dengan program lain di atas HMI, serta efek `exponential_backoff_restart_delay` pada pm2 5.4.3. Yang sudah dicek: skrip lolos parser Windows PowerShell 5.1 dan PowerShell 7, menunggu server berjalan terhadap server yang hidup di port 3000, dan `-DryRun`/`-WhatIf`.

Catatan: kalau task server dihentikan, Task Scheduler ikut mematikan pm2 daemon dan app (proses anak). Kalau skrip mati karena error, Task Scheduler menjalankannya lagi (restart on failure) dan resurrect memulihkan app. Kalau task dihentikan dengan tangan, ia baru hidup lagi saat boot berikutnya atau lewat `Start-ScheduledTask`.
