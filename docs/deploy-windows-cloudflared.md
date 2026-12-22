# Cloudflared di Windows: start otomatis dan pulih sendiri

Service `Cloudflared` harus hidup setelah boot dan hidup lagi kalau mati. Ada dua lapis.

## Yang dipasang

Layer 1, pengaturan service Windows:

- Start type Automatic (Delayed Start), supaya tidak berebut dengan service lain saat boot.
- Failure actions: restart setelah 20 detik, 60 detik, lalu 120 detik. Reset hitungan 24 jam. `failureflag 1` supaya exit dengan error juga dihitung gagal.
- Dependency `Tcpip` dan `Dnscache`, supaya tidak start sebelum jaringan siap (berlaku pada start berikutnya).

Layer 2, scheduled task `Loker Cloudflared Guard` (akun SYSTEM):

- Jalan 2 menit setelah boot dan lalu tiap 2 menit selamanya. Satu instance saja, batas waktu 1 menit.
- Menjalankan `C:\ProgramData\LokerGuard\ensure-cloudflared.ps1`:
  - service Stopped: start.
  - StartPending atau StopPending lebih dari 90 detik: matikan proses yang macet, lalu start.
  - Running tapi proses tidak ada: restart.
  - Running tapi tunnel tidak ready lebih dari 3 pengecekan berturut-turut: restart.
- "Ready" = endpoint `/ready` di metrics lokal cloudflared (127.0.0.1, port dicari dari socket Listen proses) menjawab 200 dengan `readyConnections` minimal 1. Tunnel memakai QUIC (UDP), jadi koneksi TCP ke port 7844 tidak bisa dipakai sebagai tanda.
- Proses yang baru hidup kurang dari 3 menit tidak dicek.
- Hanya menyentuh service Cloudflared. Token tidak pernah dibaca atau dicatat.
- Satu baris di `C:\ProgramData\LokerGuard\guard.log` per tindakan (bukan per pengecekan). Diputar di 1 MB, simpan 2 file lama.

## Tunnel dan domain saat ini

Domain publik: `simas-loker.web.id`. Tunnel dipasang sebagai service `Cloudflared` dengan token dari dashboard Cloudflare (token tidak pernah masuk repo):

```powershell
# administrator; ganti <TOKEN> dengan token dari dashboard, jangan commit
& 'C:\Program Files (x86)\cloudflared\cloudflared.exe' service uninstall   # bila ada service lama
& 'C:\Program Files (x86)\cloudflared\cloudflared.exe' service install <TOKEN>
.\install-guard.ps1    # terapkan lagi delayed start, restart actions, dependency; nama service tetap Cloudflared
```

`service install` membuat ulang service dan menimpa `C:\ProgramData\cloudflared\token`, jadi pengaturan layer 1 hilang dan harus dipasang lagi dengan `install-guard.ps1`. Nama service tetap `Cloudflared`, jadi guard tidak perlu diubah.

Langkah di dashboard Cloudflare (dilakukan pemilik akun, tidak bisa lewat server): Zero Trust > Networks > Tunnels > pilih tunnel > Public Hostname > Add: hostname `simas-loker.web.id`, Service type `HTTP`, URL `localhost:3000`. Pastikan zona `simas-loker.web.id` aktif di Cloudflare; hostname itu otomatis membuat record DNS CNAME ke tunnel.

Pengaturan app di `C:\loker-app\shared\.env` untuk domain ini: `PUBLIC_BASE_URL=https://simas-loker.web.id` (cookie sesi jadi `Secure`) dan `TRUST_PROXY=true` (IP pengunjung dari `CF-Connecting-IP`). Cookie `Secure` tidak dikirim lewat `http://<IP-LAN>:3000`, jadi akses dari HP lewat IP LAN tidak bisa login; pakai domain atau `http://localhost:3000` di PC itu sendiri. Setelah mengubah `.env`: `pm2 restart loker-web --update-env`.

## Pasang

PowerShell sebagai administrator, dari folder ini:

```powershell
.\install-guard.ps1 -WhatIf   # lihat dulu
.\install-guard.ps1           # pasang, aman diulang
```

## Cek

```powershell
Get-ScheduledTask 'Loker Cloudflared Guard' | Get-ScheduledTaskInfo
Get-Content C:\ProgramData\LokerGuard\guard.log -Tail 20
sc.exe qc Cloudflared
sc.exe qfailure Cloudflared
sc.exe qfailureflag Cloudflared
```

Kalau semuanya sehat, `guard.log` kosong atau tidak bertambah. Itu normal.

## Tes

```powershell
Stop-Service Cloudflared                # guard harus menyalakan lagi dalam maksimal 2 menit
Stop-Process -Name cloudflared -Force   # service recovery atau guard harus menyalakan lagi
```

Tunnel putus sebentar selama tes. Lihat `guard.log` setelahnya.

## Lepas

```powershell
.\install-guard.ps1 -Uninstall
```

Ini menghapus task dan folder `C:\ProgramData\LokerGuard`. Pengaturan service (layer 1) dibiarkan karena aman.

## Yang belum teruji

- Reboot sungguhan: apakah service naik sendiri, atau guard menyalakannya 2 menit setelah boot kalau service kena timeout 45 detik.
- Timeout start service bawaan Windows (`ServicesPipeTimeout`, global) tidak diubah. Timeout per service tidak bisa diatur. Karena itu guard ada.
- Kondisi tunnel putus tanpa proses mati (misalnya internet mati lama): guard baru restart setelah lebih dari 3 pengecekan gagal (sekitar 8 menit), dan restart tidak menyembuhkan internet yang memang mati.
- Status tunnel di dashboard Cloudflare tidak dilihat. Yang dicek hanya `/ready` lokal.
- Dependency `Dnscache` dan `Tcpip` baru berlaku saat service start berikutnya.
