# Paket untuk programmer PLC (loker-nx)

Isi folder ini adalah semua yang dibutuhkan untuk menulis dan mencoba program PLC sisi loker. Baca `../spesifikasi-register-plc.md` lebih dulu; dokumen itu adalah kontrak register, folder ini berisi kodenya.

| Berkas | Isi |
|---|---|
| `../spesifikasi-register-plc.md` | Peta register v2 (`CMD`, `FB`), handshake, aturan, uji bangku |
| `loker-plc.scl` | Program SCL lengkap: `dbLoker`, `FB_Locker`, `FB_LokerComm`, `iDB_LokerComm` |
| `OB1-main.scl` | Isi OB1 yang memanggil program dan menghubungkan I/O fisik |
| `../../scripts/plc-bench-server.mjs` | Server Modbus uji di PC, berperilaku seperti loker-nx v2 |

**Status kode: belum dikompilasi di TIA Portal.** Ditulis tanpa akses ke TIA Portal, jadi kemungkinan ada penyesuaian kecil (tipe parameter, nama instruksi per versi). Kirim setiap pesan error compiler apa adanya, supaya sumbernya diperbaiki. Hal yang sudah teruji adalah sisi server uji (lihat bagian Server uji).

## 1. Mengimpor program ke TIA Portal

1. Buat proyek untuk CPU S7-1200 atau S7-1500. Aktifkan PROFINET dan beri CPU IP di jaringan yang sama dengan PC uji.
2. Di project tree: **External source files**, **Add new external file**, pilih `loker-plc.scl`.
3. Klik kanan berkas itu, **Generate blocks from source**. Blok yang dibuat: `dbLoker`, `FB_Locker`, `FB_LokerComm`, `iDB_LokerComm`.
4. Buka OB1 (Main), tambahkan network SCL, tempel isi `OB1-main.scl`.
5. Sesuaikan di `dbLoker` (nilai awal): `Connect.InterfaceId` (hardware identifier interface PROFINET, lihat PLC tags, System constants) dan `Connect.RemoteAddress` (IP PC loker-nx atau PC uji).
6. Atur `InvertDoor` di OB1 sesuai kabel limit switch (lihat spesifikasi bagian 14, butir 1).
7. Kompilasi dan unduh ke CPU.

Bila versi `MB_CLIENT` tidak mengenal mode 103 dan 106, ubah di `dbLoker`: `Cfg.ReadMode := 0`, `Cfg.ReadAddr := 40001`, `Cfg.WriteMode := 1`, `Cfg.WriteAddr := 40002`, lalu cocokkan alamat dan function code di Wireshark (spesifikasi bagian 10 dan 12).

## 2. Server uji di PC (tanpa loker-nx)

Server uji meniru loker-nx v2 sehingga program PLC bisa dicoba sekarang. Isinya: register `CMD` dan `FB`, heartbeat tiap detik, pembatalan `OPEN_REQ` setelah `ACK` terlihat, pembatalan setelah 15 detik tanpa ack, dan peringatan di layar bila PLC berhenti membaca atau `PLC_HB` berhenti berganti.

Cara menjalankan, dari repo (setelah `pnpm install`):

```
node scripts/plc-bench-server.mjs
```

Cara menjalankan sebagai berkas lepas (tanpa repo): letakkan `plc-bench-server.mjs` dan `package.json` (`{"type":"module","dependencies":{"modbus-serial":"^8.0.25"}}`) dalam satu folder, lalu:

```
npm install
node plc-bench-server.mjs
```

Opsi: `--port 502` (bawaan 502; pakai 1502 bila port sibuk atau loker-nx jalan di PC yang sama), `--host 0.0.0.0`, `--unit 1`. IP PC ini adalah `RemoteAddress` di PLC. Buka port TCP 502 di firewall Windows untuk IP PLC.

Perintah di konsol server uji:

| Perintah | Fungsi |
|---|---|
| `open 2` atau `open all` | Menyalakan `OPEN_REQ` loker 2 (atau semua) |
| `use 1 on` / `use 1 off` | Menyalakan atau mematikan `IN_USE` (lampu loker 1) |
| `status` | Menampilkan `CMD`, `FB`, dan semua bit |
| `help`, `quit` | Bantuan, keluar |

Contoh uji: ketik `open 2`. PLC harus menyalakan Q0.1 selama 2 detik, lalu server menampilkan `ack A02 ACK=1` dan `open A02 done: OPEN_REQ cleared after ACK`. Ketik `use 1 on`: LED Q0.6 menyala. Tekan limit switch I0.1: server menampilkan `door A02 OPEN`.

Yang teruji: server uji dicoba dengan klien Modbus yang meniru PLC (9 pengecekan lulus: heartbeat, `IN_USE`, `OPEN_REQ`, ack, pembacaan balik `FB`, register 0 tidak bisa ditimpa, log, dan `OPEN_REQ` yang tidak di-ack tetap 1). Server Modbus loker-nx sendiri diuji dengan klien yang menjalankan logika `loker-plc.scl` (baca `CMD` FC03, tulis `FB` FC06, handshake ack, bit pintu, `PLC_HB`) dalam test otomatis `packages/plc-runtime/src/modbus-server-integration.test.ts`. Program SCL belum pernah dijalankan di PLC sungguhan.

## 3. Urutan uji yang disarankan

1. Server uji berjalan, PLC `RUN`. Server menampilkan pembacaan masuk dan `PLC_HB` berganti.
2. Wireshark (filter `mbtcp`): cocokkan frame baca dan tulis (spesifikasi bagian 12).
3. `status`: nilai `FB` mengikuti limit switch dan heartbeat.
4. `open 1` sampai `open 6`: masing-masing solenoid menyala 2 detik, ack lalu `REQ` turun.
5. `use n on/off`: LED mengikuti.
6. Hentikan server uji 10 detik lebih: semua LED mati, tidak ada pulse. Nyalakan lagi: pulih tanpa menyentuh PLC.
7. STOP lalu RUN PLC: server menampilkan "PLC NOT RESPONDING" saat `PLC_HB` berhenti, lalu pulih.
8. Setelah semua lulus, sambungkan ke loker-nx asli (`DRIVER=modbus-server`, sudah memakai v2 sejak 2026-12-20) dan ulangi bagian 13 spesifikasi. Di halaman Sistem, alat uji I/O membaca bit `DOOR_OPEN` dan mengirim `OPEN_REQ` per slot.
