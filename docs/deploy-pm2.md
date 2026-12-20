# Deploy dengan pm2 (Linux, port 3000)

Panduan memasang loker-nx di server Linux dengan **pm2**, lalu memperbarui (redeploy) dan mengembalikan (rollback) versi dengan aman. Satu proses `loker-web` berisi web, API, dan PLC runtime, jadi hanya satu aplikasi pm2.

Untuk PC lokasi Windows tetap pakai service WinSW di `deploy/windows` (lihat [operasional.md](operasional.md)). Dokumen ini untuk server Linux atau VPS.

## 1. Alur singkat

```
git push ke GitHub  ->  GitHub Actions (check + e2e)  ->  di server: deploy.sh
```

- **CI** sudah ada: GitHub Actions menjalankan tipe, lint, tes, build, dan e2e pada setiap push.
- **CD** berupa satu skrip di server (`deploy.sh`) yang menarik commit dari GitHub, membangun rilis baru, memeriksa kesehatannya, lalu mengalihkan pm2 ke rilis itu. Sengaja berbasis *pull* (dijalankan di server), karena server biasanya tidak bisa dijangkau dari luar oleh GitHub.
- Menjalankannya bisa manual (`ssh server deploy.sh`), dari cron, atau dari webhook.

## 2. Syarat server

| Kebutuhan | Catatan |
|---|---|
| Node.js **26** atau lebih baru | `node:sqlite` bawaan hanya ada di versi itu. Cek: `node -v` |
| `pnpm` | `npm install -g pnpm` |
| `pm2` | `npm install -g pm2` |
| `git`, `curl`, `tar`, `flock` | biasanya sudah ada |
| RAM kosong sekitar 2 GB saat build | build Next.js berat sebentar. Kalau RAM server tipis, build di mesin lain lalu kirim hasilnya (lihat `docs/operasional.md`) |
| Port **3000** kosong | bisa diganti lewat `PORT` di `.env` |

## 3. Pertama kali (first run)

```bash
mkdir -p ~/loker-app && cd ~/loker-app
git clone https://github.com/dhimasarista/loker-nx.git repo
cd repo

ADMIN_EMAIL=admin@contoh.com \
PUBLIC_BASE_URL=https://lock.contoh.com \
TRUST_PROXY=true \
deploy/linux/first-run.sh
```

Variabel opsional: `LOKER_ROOT` (bawaan `~/loker-app`), `PORT` (3000), `HOSTNAME_BIND` (alamat dengar, bawaan `0.0.0.0`; isi `127.0.0.1` kalau di belakang nginx atau tunnel), `TRUST_PROXY` (`true` bila di belakang nginx atau Cloudflare di mesin yang sama), `ADMIN_NAME`, `DRIVER` (bawaan `simulated`).

Yang dilakukan skrip:
1. Memeriksa alat dan versi Node.
2. Membuat folder dan menyalin repo.
3. Membuat `shared/.env` dengan **password admin acak** (ditampilkan **sekali** di layar; segera ganti di halaman Akun).
4. Menjalankan `deploy.sh` pertama: membangun rilis, menyalakan pm2 di port 3000, memeriksa kesehatan.
5. Menyimpan daftar pm2.

Supaya hidup lagi setelah server reboot, jalankan **sekali**:

```bash
pm2 startup        # salin dan jalankan baris "sudo env PATH=..." yang dicetaknya
pm2 save
```

Cek: `curl http://127.0.0.1:3000/login` dan `pm2 status`.

### Susunan folder

```
~/loker-app/
  repo/              klon git (sumber rilis)
  releases/<id>/     satu salinan terbangun per deploy (<waktu>-<commit>)
  current -> releases/<id>   rilis yang sedang dijalankan pm2
  shared/.env        pengaturan dan rahasia (dipakai semua rilis)
  shared/data/       loker.db dan cadangannya
  logs/              out.log dan error.log dari pm2
```

## 4. Redeploy (memperbarui)

```bash
~/loker-app/repo/deploy/linux/deploy.sh            # origin/main
~/loker-app/repo/deploy/linux/deploy.sh v1.2.0     # tag, cabang, atau commit
FORCE=1 ~/loker-app/repo/deploy/linux/deploy.sh    # bangun ulang commit yang sama
```

Urutannya, dan kenapa aman:
1. `git fetch`, lalu pilih commit. Kalau commit itu sudah berjalan, selesai tanpa apa-apa.
2. **Rilis baru dibangun di foldernya sendiri**. Aplikasi yang sedang jalan tidak disentuh selama build.
3. Cadangan database (`VACUUM INTO`, aman saat aplikasi menulis) di `shared/data/backups/pre-deploy-*.db`. Sepuluh terakhir disimpan.
4. `current` dialihkan ke rilis baru, lalu pm2 restart. Aplikasi mati sekitar beberapa detik, bukan selama build.
5. **Health check**: `/login` dan `/api/hmi/lockers` harus menjawab dalam 45 detik.
6. **Gagal? Kembali otomatis** ke rilis sebelumnya dan skrip keluar dengan kode 1, dengan 30 baris log terakhir. Rilis yang gagal diberi akhiran `.failed` untuk diperiksa.
7. Rilis lama dibersihkan, tiga yang terbaru disimpan.

Migrasi database berjalan otomatis saat aplikasi start. Migrasi hanya menambah, tidak menghapus.

Hanya satu deploy atau rollback pada satu waktu (dijaga dengan `flock`).

## 5. Rollback

```bash
~/loker-app/repo/deploy/linux/rollback.sh --list           # rilis dan cadangan DB
~/loker-app/repo/deploy/linux/rollback.sh                  # ke rilis sebelumnya
~/loker-app/repo/deploy/linux/rollback.sh 20261220-1030    # rilis tertentu (cocok sebagian nama)
```

Rollback instan, tanpa build: hanya mengganti `current` dan restart. Rilis hanya berisi kode. Karena migrasi hanya menambah, kode lama biasanya jalan di atas database yang lebih baru. Kalau ternyata tidak, kembalikan juga cadangan database (data yang masuk sesudah cadangan itu **hilang**):

```bash
rollback.sh --restore-db --yes                          # cadangan pre-deploy terbaru
rollback.sh --restore-db shared/data/backups/XXX.db --yes
```

Database yang sedang dipakai disalin dulu ke `before-restore-*.db`.

## 6. Pengaturan (`shared/.env`)

Berkas ini dibuat oleh first-run dan dipakai semua rilis. Isi yang penting:

| Variabel | Arti |
|---|---|
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Akun admin pertama, dibuat saat database masih kosong |
| `PORT` | Port aplikasi (3000) |
| `HOSTNAME` | Alamat dengar. `127.0.0.1` bila diakses lewat nginx atau Cloudflare Tunnel saja |
| `PUBLIC_BASE_URL` | Alamat publik. Bila diawali `https://`, cookie sesi bertanda `Secure` |
| `TRUST_PROXY` | `true` bila di belakang nginx atau cloudflared di mesin yang sama |
| `DRIVER` | `simulated` (tanpa PLC) atau pengaturan PLC sesuai versi (lihat dokumen PLC) |
| `SMTP_*`, `MAIL_FROM` | Email lupa password dan peringatan PLC |

Setelah mengubah `.env`, terapkan dengan `pm2 restart loker-web --update-env` (tidak perlu deploy).

## 7. Cloudflare Tunnel dan nginx

- Tunnel dapat langsung menunjuk ke `http://localhost:3000` (Service type HTTP). HTTPS ditangani Cloudflare. Isi `PUBLIC_BASE_URL=https://...`, `TRUST_PROXY=true`, dan `HOSTNAME=127.0.0.1`.
- Aktifkan "Always Use HTTPS" di Cloudflare, karena cookie sesi bertanda `Secure`.
- nginx tidak wajib. Tambahkan hanya bila server sudah memakainya untuk situs lain.

## 8. Perintah pm2 yang berguna

```bash
pm2 status                 # keadaan
pm2 logs loker-web         # log langsung (Ctrl+C untuk keluar)
pm2 restart loker-web --update-env
pm2 stop loker-web / pm2 start loker-web
pm2 monit                  # CPU dan memori
```

Aplikasi restart otomatis bila crash atau memorinya melewati 700 MB.

## 9. Batasan

- **Satu instance saja.** SQLite dan satu sambungan PLC tidak bisa dibagi antar proses, jadi jangan memakai mode cluster pm2.
- Redeploy tetap menyebabkan henti singkat (beberapa detik) saat restart, bukan nol-henti.
- Skrip ini untuk Linux. Di Windows pakai `deploy/windows`.
- Skrip belum diuji pada semua distro. Pengujian dilakukan pada Debian 13 dengan Node 26.
