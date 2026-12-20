# Paket untuk programmer PLC (loker-nx)

Isi folder ini adalah semua yang dibutuhkan untuk menulis dan mencoba program PLC sisi loker. Baca `../spesifikasi-s7-plc.md` lebih dulu; dokumen itu adalah kontraknya (data block, bit, handshake, pengaturan TIA Portal, keamanan), folder ini berisi kodenya.

| Berkas | Isi |
|---|---|
| `../spesifikasi-s7-plc.md` | Koneksi S7 (PUT/GET), `dbLoker.Cmd` dan `dbLoker.Fb`, handshake, pengaturan TIA Portal wajib, keamanan, uji bangku |
| `loker-plc.scl` | Program SCL lengkap: `dbLoker`, `FB_Locker`, `FB_LokerLogic`, `iDB_LokerLogic` |
| `OB1-main.scl` | Isi OB1 yang memanggil program dan menghubungkan I/O fisik |

Program ini **tidak memakai Modbus dan tidak punya instruksi komunikasi** (`TCON`, `MB_CLIENT`, `PUT`, `GET`). loker-nx sendiri yang menyambung ke CPU di port 102 dan membaca serta menulis `dbLoker`.

**Status kode: belum dikompilasi di TIA Portal.** Ditulis tanpa akses ke TIA Portal, jadi kemungkinan ada penyesuaian kecil (tipe parameter, nama instruksi per versi). Kirim setiap pesan error compiler apa adanya, supaya sumbernya diperbaiki. Logika program ini (bukan kodenya) sudah dijalankan dalam test otomatis loker-nx sebagai port JavaScript, lihat bagian 4.

## 1. Mengimpor program ke TIA Portal

1. Buat proyek untuk CPU S7-1200 atau S7-1500. Aktifkan PROFINET dan beri CPU IP statis di jaringan yang sama dengan PC loker-nx (atau PC uji).
2. Di project tree: **External source files**, **Add new external file**, pilih `loker-plc.scl`.
3. Klik kanan berkas itu, **Generate blocks from source**. Blok yang dibuat: `dbLoker`, `FB_Locker`, `FB_LokerLogic`, `iDB_LokerLogic`.
4. Beri `dbLoker` nomor **10** (Properties > General > Number, manual). Nomor lain boleh, asal diisi juga di halaman Sistem loker-nx (`S7_DB`).
5. Buka `dbLoker` dan pastikan **Optimized block access tidak dicentang** (Properties > Attributes) dan kolom Offset menunjukkan `Cmd` = 0.0, `Fb` = 2.0.
6. Buka OB1 (Main), tambahkan network SCL, tempel isi `OB1-main.scl`. Atur `InvertDoor` sesuai kabel limit switch (spesifikasi bagian 15, butir 1).
7. CPU > Properties > Protection & Security > Connection mechanisms: centang **"Permit access with PUT/GET communication from remote partner"**. Untuk uji bangku, Access level = Full access (spesifikasi bagian 10).
8. Kompilasi, lalu download **hardware dan software** ke CPU.

## 2. Mencoba dengan PLCSIM

S7-PLCSIM klasik tidak menerima koneksi dari luar lewat jaringan, jadi loker-nx tidak bisa menyambung ke sana. Pilihannya:

- **PLCSIM Advanced** (S7-1500, berlisensi): buat instance dengan mode komunikasi TCP/IP (`PLCSIM Virtual Ethernet Adapter`), beri IP, download program. loker-nx menyambung ke IP instance itu, rack 0 slot 1. Langkah uji sama dengan bagian 3.
- **Tanpa PLC dan tanpa PLCSIM Advanced**: watch table saja. Jalankan program di PLCSIM, ubah `"dbLoker".Cmd` dari watch table (misalnya `16#8001` lalu `16#0001` bergantian untuk meniru `SYS_HB`) dan amati `Fb`, solenoid, dan LED. Ini menguji logika, bukan koneksi S7.

## 3. Mencoba dengan CPU sungguhan

1. Sambungkan PC loker-nx dan CPU di switch yang sama (subnet sama). Dari PC: `Test-NetConnection <IP PLC> -Port 102` harus `TcpTestSucceeded : True`.
2. Di loker-nx, halaman Sistem, kartu PLC connection: Connection mode = Siemens S7, PLC address = IP CPU, rack 0, slot 1, data block 10, Cmd offset 0, Fb offset 2. Simpan.
3. Dalam beberapa detik kartu menampilkan PLC online dan Last exchange maju. Bila tidak, baca Last error dan cocokkan dengan tabel di spesifikasi bagian 14.
4. Wireshark dengan filter `s7comm`: tiap sekitar 200 ms ada "Read Var" DB10 byte 0 panjang 4, dan "Write Var" DB10 byte 0 panjang 2 saat `Cmd` berubah (spesifikasi bagian 13).
5. Jalankan tabel uji di spesifikasi bagian 13 dengan alat uji I/O di halaman Sistem (Read door bits, Request open).

## 4. Apa yang sudah teruji, apa yang belum

Sudah, di test otomatis loker-nx (`packages/plc-runtime/src/s7-integration.test.ts` dan `fake-s7-plc.test.ts`):

- Client S7 loker-nx (`nodes7` 0.3.18) menyambung, membaca, dan menulis ke CPU S7 tiruan yang ditulis di repo (TPKT, COTP, S7 setup communication, read var, write var pada satu DB).
- Port JavaScript dari logika `FB_LokerLogic` dan `FB_Locker` di file ini berjalan di atas data block tiruan itu: simpan dan ambil lewat `OPEN_REQ`/`OPEN_ACK`/`DOOR_OPEN`, `PLC_HB` yang diam (CPU STOP) membuat loker-nx menandai PLC tidak merespons, koneksi putus lalu pulih, dan watchdog `SYS_HB` mematikan LED saat loker-nx berhenti.

Belum:

- Program SCL ini belum pernah dikompilasi atau dijalankan di CPU atau PLCSIM.
- Perilaku CPU sungguhan untuk PUT/GET (izin, tingkat proteksi, firmware), rack/slot, dan data block non-optimized belum diuji. CPU tiruan hanya meniru jawaban yang dibutuhkan nodes7.
