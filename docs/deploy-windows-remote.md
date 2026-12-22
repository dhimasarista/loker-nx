# Deploy ke server Windows: tiga jalur

Server: `192.168.0.116` (Windows 10, user `ASUS`). Aplikasi di `C:\loker-app`, jalan di pm2 pada port 3000.
Semua jalur memakai skrip yang sama (`deploy/windows/pm2/deploy.ps1`), jadi hasilnya sama:
build di folder release baru, snapshot database, pindah `current`, restart pm2, cek health.
Kalau health gagal, release sebelumnya otomatis dipulihkan. Maksimal 3 release disimpan.
Detail skrip dasarnya ada di [deploy-windows-pm2.md](deploy-windows-pm2.md).

## Jalur A: dari PC dev lewat SSH

```powershell
deploy\windows\remote\deploy-remote.ps1            # deploy origin/main (tidak melakukan apa-apa bila sudah terbaru)
deploy\windows\remote\deploy-remote.ps1 -Force     # build ulang commit yang sama
deploy\windows\remote\deploy-remote.ps1 -Ref v1.2  # branch, tag atau commit lain
deploy\windows\remote\deploy-remote.ps1 -Rollback  # kembali ke release sebelumnya
deploy\windows\remote\deploy-remote.ps1 -Status    # release, pm2, health, 20 baris log terakhir
```

Parameter lain: `-Server`, `-User`, `-KeyPath` (default `~\.ssh\id_ed25519`).
Kode keluar: 0 berhasil, 1 deploy gagal, 2 ditolak (deploy lain sedang jalan), 3 koneksi putus, 4 deploy selesai tetapi pm2 atau aplikasi tidak sehat.

Cara kerjanya: Windows OpenSSH mematikan semua proses milik sesi saat sesi berakhir, termasuk daemon pm2.
Karena itu deploy tidak dijalankan di dalam sesi SSH. Skrip mendaftarkan dan menjalankan scheduled task
`Loker Deploy` (sebagai user ASUS, tanpa perlu password), dan task itu menjalankan deploy.ps1.
Skrip di PC dev hanya membaca log `C:\loker-app\logs\deploy-<waktu>.log` setiap 5 detik. Kalau laptop ditutup
atau SSH putus, deploy tetap selesai di server; lihat hasilnya dengan `-Status`.

## Jalur B: langsung di server, tanpa SSH

Klik dua kali `C:\loker-app\repo\deploy\windows\remote\deploy-here.cmd`, atau di cmd:

```
deploy-here.cmd              deploy terbaru
deploy-here.cmd -Force       build ulang
deploy-here.cmd -Ref v1.2    ref tertentu
deploy-here.cmd -Rollback    kembali ke release sebelumnya
```

Jendela menunggu sampai selesai dan menulis BERHASIL atau GAGAL. Jangan ditutup selama build.

## Jalur C: terjadwal atau kiosk (nanti)

Belum dipasang. `deploy/windows/hmi/install-kiosk.ps1` mendaftarkan task start saat boot
(lihat [deploy-windows-kiosk.md](deploy-windows-kiosk.md)). Deploy terjadwal otomatis sengaja belum dibuat.

## Menambah kunci kedua (mesin cadangan)

Di mesin cadangan: `ssh-keygen -t ed25519`. Salin isi `id_ed25519.pub`. Di server (PowerShell administrator):

```powershell
Add-Content C:\ProgramData\ssh\administrators_authorized_keys "ssh-ed25519 AAAA... cadangan"
icacls C:\ProgramData\ssh\administrators_authorized_keys /inheritance:r /grant "Administrators:F" /grant "SYSTEM:F"
```

Uji dari mesin cadangan: `ssh ASUS@192.168.0.116 hostname`. Tambahkan kunci kedua SEBELUM menjalankan `harden-ssh.ps1`.

## Mematikan login password SSH

Di server, PowerShell administrator: `powershell -ExecutionPolicy Bypass -File C:\loker-app\repo\deploy\windows\remote\harden-ssh.ps1`.
Skrip menolak jalan bila tidak ada kunci yang valid, membuat cadangan `sshd_config.bak-<waktu>`, memvalidasi dengan `sshd -t`,
lalu restart sshd. Biarkan sesi lama terbuka dan uji login kunci dari jendela baru. Batalkan dengan `harden-ssh.ps1 -Rollback`.

## Kalau SSH berhenti bekerja

Datang ke server dan pakai Jalur B (`deploy-here.cmd`). Aplikasi tidak bergantung pada SSH.
Bila SSH-nya sendiri rusak: `Restart-Service sshd` (administrator), atau `harden-ssh.ps1 -Rollback` bila baru dikeraskan.

## Yang sudah diuji (21-22 Des 2026)

Jalur A dan B di server asli: deploy commit baru, "sudah terbaru", `-Force`, rollback, health check gagal yang disengaja
(release sebelumnya kembali, kode keluar 1), SSH diputus saat build (deploy tetap selesai, pm2 dan aplikasi tetap hidup).
Waktu: tanpa perubahan 13 detik, build penuh sekitar 8 sampai 10 menit (git fetch pertama bisa 4 menit), rollback 22 detik.

## Perilaku yang perlu diketahui

- Hasil `-Force` dengan `HEALTH_PATH` palsu akan menulis "previous release is not healthy either", karena path palsu itu
  dipakai juga untuk memeriksa release lama. Release lama tetap dipulihkan; cek dengan `-Status`.
- Hapus release lama bisa gagal "Access is denied" pada `next-swc.win32-x64-msvc.node` (file itu dipakai aplikasi yang berjalan),
  dan di HDD bisa makan sekitar 9 menit. Sekarang penghapusan jalan di proses terpisah (tidak menahan deploy) dan kegagalan
  tidak menggagalkan deploy. Hanya release dengan `apps\web\.next\BUILD_ID` (bukan `*.failed`) yang dihitung dalam batas 3.
  Sisa folder (tanpa BUILD_ID, lebih tua dari 10 menit) dicoba dihapus lagi pada deploy berikutnya.
  `current` dan release sebelumnya tidak pernah dihapus.

## Yang belum diuji

- `harden-ssh.ps1` hanya diuji sintaksnya dan logika edit teksnya (pada salinan `sshd_config`); belum dijalankan di server.
- Deploy setelah server reboot (pm2 tidak start sendiri sampai `install-kiosk.ps1` dipasang).
- Menambah kunci kedua dan login dari mesin cadangan.
- Deploy lewat jaringan di luar LAN (VPN, Tailscale).
- Dua deploy bersamaan dari dua mesin: ditolak oleh kunci, tetapi hanya dicek dengan satu pengirim.
