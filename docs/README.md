# Dokumen SIMAS LOKER (loker-nx)

Indeks singkat. Semua dokumen berbahasa Indonesia.

## Memahami sistem

- [ringkasan-untuk-klien.md](ringkasan-untuk-klien.md): ringkasan non-teknis untuk klien (fungsi, peran, keamanan, status).
- [klien/](klien/README.md): sumber dokumen klien lengkap (HTML) dan cara membangun PDF-nya.
- [arsitektur.md](arsitektur.md): arsitektur sistem (monorepo, satu proses, realtime SSE, HMI, S7, data, deploy, keamanan, batasan).
- [arsitektur-visual.html](arsitektur-visual.html): gambar arsitektur satu halaman (buka di browser, terang dan gelap). Versi gambar: [img/arsitektur.png](img/arsitektur.png).
- [flowchart.md](flowchart.md): diagram alur sistem (gambaran besar, Simpan, Ambil, admin, status, PLC, startup, deploy).
- [cara-kerja.md](cara-kerja.md): komponen, alur pengguna, tahap penyimpanan, komunikasi PLC.
- [cara-kerja-kode.md](cara-kerja-kode.md): logika kode untuk developer (boot, request, state machine, loop PLC, realtime).
- [runtime-contract.md](runtime-contract.md): kontrak runtime (database, environment, proses).

## PLC

- [spesifikasi-s7-plc.md](spesifikasi-s7-plc.md): kontrak S7 (PUT/GET, bit Merker), pengaturan TIA Portal, uji bangku.
- [plc/](plc/README.md): program SCL (`loker-plc.scl`, `OB1-main.scl`).

## Operasional dan HMI

- [operasional.md](operasional.md): panduan operator, backup, halaman Sistem, skenario gagal, serah terima.
- [hmi.md](hmi.md): layar HMI dan scanner.
- [performance.md](performance.md): pengukuran beban dan tuning host.
- [copy-guide.md](copy-guide.md): aturan teks untuk semua tampilan.

## Deploy

- [deploy-pm2.md](deploy-pm2.md): Linux, pm2.
- [deploy-windows-pm2.md](deploy-windows-pm2.md): Windows, pm2.
- [deploy-windows-kiosk.md](deploy-windows-kiosk.md): PC kiosk yang hidup sendiri setelah mati listrik.
- [deploy-windows-remote.md](deploy-windows-remote.md): deploy jarak jauh ke server Windows.
- [deploy-windows-cloudflared.md](deploy-windows-cloudflared.md): Cloudflared start otomatis dan pulih sendiri.
