# Paket untuk programmer PLC (loker-nx)

Isi folder ini adalah semua yang dibutuhkan untuk menulis dan mencoba program PLC sisi loker. Baca `../spesifikasi-s7-plc.md` lebih dulu; dokumen itu adalah kontraknya (peta alamat Merker, pulse perintah, pengaturan TIA Portal, keamanan, uji bangku), folder ini berisi kodenya.

| Berkas | Isi |
|---|---|
| `../spesifikasi-s7-plc.md` | Koneksi S7 (PUT/GET), bit Merker perintah dan umpan balik, pengaturan TIA Portal wajib, keamanan, uji bangku |
| `loker-plc.scl` | Program SCL: `FB_Locker`, `FB_LokerLogic`, `iDB_LokerLogic` |
| `OB1-main.scl` | Isi OB1 yang menghubungkan `%I0.x`, `%Q0.x`, `%Q1.x`, `%M10.x`, `%M11.x`, `%M20.x`, `%M21.x` ke program |

Program ini **tidak memakai Modbus, tidak punya instruksi komunikasi** (`TCON`, `MB_CLIENT`, `PUT`, `GET`), dan **tidak memakai data block bersama**. loker-nx sendiri yang menyambung ke CPU di port 102 dan membaca serta menulis bit Merker.

**Status kode: BELUM PERNAH dikompilasi di TIA Portal.** Ditulis tanpa akses ke TIA Portal, jadi kemungkinan ada penyesuaian kecil (tipe parameter, nama instruksi per versi, pengaturan Retain). Kirim setiap pesan error compiler apa adanya, supaya sumbernya diperbaiki. Logika program ini (bukan kodenya) sudah dijalankan dalam test otomatis loker-nx sebagai port JavaScript, lihat bagian 4.

## Peta alamat

Bit n-1 = loker n (loker 1 sampai 6).

| Alamat | Arah | Isi |
|---|---|---|
| `%I0.0` .. `%I0.5` | input | limit switch pintu (1 = pintu TERTUTUP), hanya urusan PLC |
| `%Q0.0` .. `%Q0.5` | output | solenoid, hanya urusan PLC |
| `%Q1.0` .. `%Q1.5` | output | LED, hanya urusan PLC (loker-nx tidak menulisnya) |
| `%M10.0` .. `%M10.5` | loker-nx ke PLC | perintah simpan, pulse 500 ms |
| `%M11.0` .. `%M11.5` | loker-nx ke PLC | perintah ambil, pulse 500 ms |
| `%M20.0` .. `%M20.5` | PLC ke loker-nx | pintu; program contoh 1 = TERBUKA, PLC asli 0 = TERBUKA (setelan `S7_DOOR_OPEN_LEVEL`) |
| `%M21.0` .. `%M21.5` | PLC ke loker-nx | terisi, 1 = terisi |

## 1. Mengimpor program ke TIA Portal

1. Buat proyek untuk CPU S7-1200 atau S7-1500. Aktifkan PROFINET dan beri CPU IP statis di jaringan yang sama dengan PC loker-nx (atau PC uji).
2. Di project tree: **External source files**, **Add new external file**, pilih `loker-plc.scl`.
3. Klik kanan berkas itu, **Generate blocks from source**. Blok yang dibuat: `FB_Locker`, `FB_LokerLogic`, `iDB_LokerLogic`.
4. Buka `iDB_LokerLogic` dan tandai variabel `occupiedLatch` tiap loker sebagai **Retain**, supaya status terisi bertahan setelah mati listrik (umpan balik untuk loker-nx; loker-nx tidak memilih simpan atau ambil dari bit ini, melainkan dari niat aplikasi).
5. Buka OB1 (Main), tambahkan network SCL, tempel isi `OB1-main.scl`. `InvertDoor := TRUE` sudah sesuai konfirmasi: limit switch bernilai 1 saat pintu tertutup.
6. CPU > Properties > Protection & Security > Connection mechanisms: centang **"Permit access with PUT/GET communication from remote partner"**. Untuk uji bangku, Access level = Full access (spesifikasi bagian 8).
7. Kompilasi, lalu download **hardware dan software** ke CPU. "Optimized block access" tidak relevan: tidak ada data block yang dibaca loker-nx.

## 2. Mencoba dengan PLCSIM

S7-PLCSIM klasik tidak menerima koneksi dari luar lewat jaringan, jadi loker-nx tidak bisa menyambung ke sana. Pilihannya:

- **PLCSIM Advanced** (S7-1500, berlisensi): buat instance dengan mode komunikasi TCP/IP (`PLCSIM Virtual Ethernet Adapter`), beri IP, download program. loker-nx menyambung ke IP instance itu, rack 0 slot 1. Langkah uji sama dengan bagian 3.
- **Tanpa PLC dan tanpa PLCSIM Advanced**: watch table saja. Jalankan program di PLCSIM, naikkan `%M10.1` (lalu turunkan setelah sekitar 500 ms) dari watch table untuk meniru perintah simpan loker 2, dan amati solenoid `%Q0.1`, `%M21.1`, dan LED. Ini menguji logika, bukan koneksi S7.

## 3. Mencoba dengan CPU sungguhan

1. Sambungkan PC loker-nx dan CPU di switch yang sama (subnet sama). Dari PC: `Test-NetConnection <IP PLC> -Port 102` harus `TcpTestSucceeded : True`.
2. Dari PC loker-nx, tanpa menulis apa pun ke PLC: `pnpm s7:probe -- --host <IP PLC>`. Harus ada empat baris `OK` untuk `MB10`, `MB11`, `MB20`, `MB21`. Baris `FAIL` memuat petunjuk dari kode return S7 (spesifikasi bagian 12.1).
3. Di loker-nx, halaman Sistem, tab Koneksi PLC: Mode koneksi = Siemens S7, Alamat PLC = IP CPU, rack 0, slot 1, byte Merker 10, 11, 20, 21, lama pulsa 500. Simpan dan mulai ulang.
4. Dalam beberapa detik kartu menampilkan PLC online dan pertukaran terakhir maju. Bila tidak, baca error terakhir dan cocokkan dengan tabel di spesifikasi bagian 12.
5. Wireshark dengan filter `s7comm`: tiap sekitar 200 ms ada "Read Var" area M byte 20 panjang 2, dan "Write Var" bit M saat ada perintah (spesifikasi bagian 11).
6. Jalankan tabel uji di spesifikasi bagian 11 dengan tab Uji PLC di halaman Sistem (Uji per slot: Baca pintu, Buka pintu).

## 4. Apa yang sudah teruji, apa yang belum

Sudah, di test otomatis loker-nx (`packages/plc-runtime/src/s7-integration.test.ts`, `fake-s7-plc.test.ts`, `s7-quality.test.ts`):

- Client S7 loker-nx (`nodes7` 0.3.18) menyambung, membaca byte Merker (`MB20`, `MB21`), dan menulis bit Merker tunggal (`M10.3`) ke CPU S7 tiruan yang ditulis di repo (TPKT, COTP, S7 setup communication, read var, write var pada area M dan satu DB). Sintaks alamat dicek di kode sumber nodes7 dan di jaringan.
- Port JavaScript dari logika `FB_Locker` dan `FB_LokerLogic` di file ini berjalan di atas Merker tiruan itu: simpan dan ambil lewat pulse `M10.x` dan `M11.x`, `M20.x` dan `M21.x`, koneksi putus lalu pulih, bit perintah yang tertinggal dibersihkan saat menyambung dan saat loker-nx berhenti.

Belum:

- Program SCL ini belum pernah dikompilasi atau dijalankan di CPU atau PLCSIM.
- Perilaku CPU sungguhan untuk PUT/GET pada Merker (izin, tingkat proteksi, firmware), rack/slot, dan penulisan bit tanpa menyentuh bit lain di byte yang sama belum diuji. CPU tiruan hanya meniru jawaban yang dibutuhkan nodes7.
- Arti `M21.x` (terisi) dan LED di program ini adalah asumsi (spesifikasi bagian 13). PLC asli mengunci `M21.x` dan LED tiap pintu dibuka sampai loker dilepas; penerimaan PLC: `M21.x`/LED boleh berubah pada buka-tutup pintu manual, aplikasi menganggap database sebagai kebenaran.
