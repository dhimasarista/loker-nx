# Performa dan beban server

Tujuan: server ringan saat produksi, karena PC yang sama juga menjalankan HMI VB. Semua angka di bawah diukur di PC dev (Windows 11, Node 26.13), bukan di PC kiosk. Lihat bagian "Belum terukur".

## Hasil ukur

Build produksi, `node server.mjs`, database sementara, beban meniru HMI (lockers tiap 3 detik, help tiap 30 detik) ditambah satu stream SSE.

| Metrik | Sebelum | Sesudah |
|---|---|---|
| Working set setelah start (simulated / s7) | 131 / 132 MB | 142 / 131 MB |
| Working set setelah idle 5 menit | 115 / 114 MB | 114 / 115 MB |
| Private working set setelah idle 5 menit | 63 / 62 MB | 62 / 63 MB |
| Working set dengan beban HMI + SSE | 120 / 120 MB | 119 / 120 MB |
| CPU idle, persen satu core (simulated / s7) | 0,5 / 0,4 | 0,6 / 0,5 |
| Startup sampai 200 pertama | 1,7 dtk | 1,6 dtk |
| Poll HMI p50 | 5 ms | 5 ms |
| Proses node | 1 | 1 |
| Log per jam saat PLC mati (s7 port tertutup) | 60 KB, 372 baris | 9,7 KB, 60 baris |
| Tulis disk dari loop PLC per jam | sekitar 67 MB | sekitar 13 MB |
| Tulis baris per siklus 200 ms | 0,91 | 0,18 |
| CPU per siklus poll | 1,25 sampai 1,66 ms | 1,05 ms |

Runtime memang sudah ringan: satu proses, sekitar 115 MB, CPU di bawah 1 persen. Selisih RAM dan CPU di tabel masuk ke derau ukur. Yang berubah nyata adalah tulis disk dan volume log.

Ukuran dan build (tidak diubah kecuali dicatat):

- `.next` 100 MB, dengan 75 MB cache build. Cache itu tidak dibaca app dan sekarang dihapus setelah build oleh `deploy.ps1` dan `deploy.sh`. App diuji jalan normal tanpa folder itu (`/login`, `/hmi`, `/api/hmi/lockers`, aset CSS semua 200).
- `node_modules` per rilis 666 MB, 42.555 file. `pnpm deploy --prod` hanya turun ke 442 MB dan makan 2 menit 14 detik, jadi tidak dipakai. Sisanya hampir semuanya `next` dan binary SWC.
- `next build` di server menambah sekitar 1,5 GB working set untuk beberapa menit saat deploy. Ini beban sesaat, bukan saat jalan. Hindari deploy saat jam ramai.

## Yang diubah

1. Heartbeat loop PLC ditulis paling sering sekali per detik selama status tidak berubah (`HEARTBEAT_EVERY_MS` di `packages/plc-runtime/src/loop.ts`). Pembaca menganggap loop mati setelah 5 detik, jadi margin tetap lebar. Perubahan status PLC atau pemilik tetap ditulis seketika.
2. Log "S7 link retry failed" saat PLC mati dibatasi sekali per menit. Peringatan pertama tetap dicatat.
3. `.next/cache` dihapus setelah build (hemat sekitar 75 MB per rilis, tiga rilis disimpan).

## Diukur, sengaja dibiarkan

- SQLite sudah WAL, `synchronous=NORMAL`, `busy_timeout` 5000 ms, dan ada index di tabel yang dipoll.
- Tabel `events` dan `audit_log` tumbuh pelan (hanya saat pintu berubah dan aksi user). Retention belum perlu. Kalau nanti dibuat, jadikan opsi dengan batas default panjang dan jangan menghapus `audit_log` diam-diam.
- `max_memory_restart: 700M` di pm2 sudah wajar untuk RSS 130 MB.
- Poll HMI (20 kali per menit) murah, p50 5 ms. ETag/304 tidak dibuat.
- Kompresi dan cache aset statis sudah ditangani Next.

## Tuning Windows (skrip, tidak dijalankan otomatis)

`deploy/windows/optimize-host.ps1` default dry run. `-Apply` perlu administrator dan `-Revert` membatalkan. Isinya:

| Langkah | Perkiraan manfaat | Catatan |
|---|---|---|
| Pengecualian Defender untuk `C:\loker-app` dan `node.exe` | `pnpm install` dan build lebih cepat, CPU Defender turun | File di folder itu tidak discan real-time. Risiko diterima sadar |
| Folder tidak diindeks Windows Search | Lebih sedikit I/O setelah deploy | Tidak ada risiko keamanan |
| Power plan High performance | Respon CPU stabil | Sedikit lebih panas dan boros daya. Plan lama disimpan |
| pm2-logrotate (10 MB, simpan 7) | Log tidak tumbuh tanpa batas | Perlu internet sekali untuk `pm2 install` |
| Laporan startup app, proses, service | Hanya informasi | Tidak ada yang dimatikan |

Manfaat tiap langkah belum diukur di PC kiosk.

Skrip tuning yang sudah diterapkan di server (bila ada) ada di `docs/windows-host-tuning.md` dan `deploy/windows/host/tune-host.ps1`. `optimize-host.ps1` adalah pengaturan umum dan opsional. `tune-host.ps1` adalah yang sudah dipakai di server.

## Cara ukur ulang

```
pnpm nx run @loker/web:build
node scripts/measure-runtime.mjs --driver simulated --port 3071 --idle 300 --load 120
node scripts/measure-runtime.mjs --driver s7 --port 3072 --idle 300 --load 120
node scripts/measure-poll.mjs --seconds 30
```

Skrip memakai database sementara dan port yang Anda pilih. Pakai port selain port app yang sedang jalan. `MEASURE_NODE_ARGS="--max-old-space-size=256"` menambah flag node. `measure-runtime.mjs` hanya jalan di Windows (PowerShell/CIM).

## Belum terukur di server asli

PC kiosk Windows 10 Home (192.168.0.116, 7,9 GB) tidak disentuh. Belum diketahui di sana:

- RAM dan CPU nyata bersama HMI VB, Defender, dan layanan Windows lain.
- Beban dengan PLC S7 sungguhan dan banyak HP terhubung lewat SSE.
- Efek langkah di `optimize-host.ps1`.
- Waktu dan puncak memori `pnpm install` dan `next build` di mesin itu.
