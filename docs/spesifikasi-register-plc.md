# Peta register Modbus untuk program PLC (loker-nx)

> **Digantikan, Modbus tidak dipakai lagi.** Digantikan oleh [spesifikasi-s7-plc.md](spesifikasi-s7-plc.md) sejak 2026-12-20 (branch `feat/s7-protocol`).** Transport Modbus TCP (loker-nx sebagai server, PLC dengan `MB_CLIENT`) dihapus dari loker-nx di branch itu. Isi bit `CMD`/`FB`, handshake, dan heartbeat di dokumen ini tetap sama di S7, tetapi bagian koneksi, function code, `MB_CLIENT`, persetujuan client, dan server uji tidak berlaku lagi. Dokumen ini disimpan sebagai riwayat.

Dokumen ini khusus untuk programmer PLC. Isinya definisi dua register 16-bit yang dipakai PLC untuk bertukar data dengan loker-nx pada lokasi 6 loker, PLC Siemens S7-1200 atau S7-1500 (TIA Portal).

| Hal | Keterangan |
|---|---|
| Versi dokumen | v2, 2026-12-20 |
| Menggantikan | peta coil di `spesifikasi-plc-siemens.md` (v1) |
| Status sisi loker-nx | **Sudah diimplementasikan** di server Modbus loker-nx (`DRIVER=modbus-server`) pada 2026-12-20, commit `a890d5d` sampai `b101fc9`. Peta coil v1 tidak dilayani lagi. Tabel di dokumen ini adalah kontraknya |
| Ditetapkan oleh | sisi loker-nx. Program PLC menyesuaikan |

## 1. Gambaran

loker-nx menyimpan siapa memakai loker mana dan memutuskan kapan sebuah loker harus dibuka. PLC menggerakkan solenoid, membaca sensor pintu, dan menyalakan lampu tiap loker. Keduanya bertukar data lewat Modbus TCP dengan **dua register 16-bit**, satu per arah:

| Register | Nama | Ditulis oleh | Dibaca oleh | Isi |
|---|---|---|---|---|
| Holding register **0** | `CMD` | loker-nx | PLC | permintaan buka dan status terpakai, 6 loker |
| Holding register **1** | `FB` (feedback) | PLC | loker-nx | ack buka dan status pintu, 6 loker |

Alasan dua register: setiap penulisan Modbus ke register menimpa seluruh 16 bit. Bila loker-nx dan PLC menulis register yang sama, tulisan yang satu bisa menghapus perubahan bit yang lain. Dengan satu pemilik per register, hal itu tidak mungkin terjadi.

## 2. Koneksi

| Hal | Nilai |
|---|---|
| Peran | loker-nx = Modbus TCP **server**. PLC = **client** (instruksi `MB_CLIENT`) |
| Alamat server | IP statis PC loker-nx (contoh `192.168.20.10`, nilai sebenarnya dari tim IT lokasi) |
| Port | TCP 502 |
| Unit id | **1**. Unit id 255 diterima sebagai cadangan. Unit id lain tidak dijawab (PLC melihat timeout) |
| Persetujuan | Koneksi pertama dari IP PLC harus disetujui admin di halaman Sistem, kartu **PLC connection requests**. Sebelum disetujui, loker-nx tidak menjawab request apa pun dan PLC melihat timeout |
| Alamat register | Alamat protokol Modbus (angka yang benar-benar ada di frame), mulai dari 0. Register `CMD` = alamat 0, `FB` = alamat 1 |
| Function code | Baca: **FC03**. Tulis `FB`: **FC06** (satu register) atau FC16. PLC tidak pernah menulis `CMD` |

## 3. Daftar I/O fisik PLC

Dari daftar I/O programmer PLC. Nomor loker n berjalan 1 sampai 6.

| Loker | Limit switch pintu | Solenoid | LED |
|---|---|---|---|
| A01 (n=1) | I0.0 | Q0.0 | Q0.6 |
| A02 (n=2) | I0.1 | Q0.1 | Q0.7 |
| A03 (n=3) | I0.2 | Q0.2 | Q1.0 |
| A04 (n=4) | I0.3 | Q0.3 | Q1.1 |
| A05 (n=5) | I0.4 | Q0.4 | Q8.0 |
| A06 (n=6) | I0.5 | Q0.5 | Q8.1 |

I0.6 ("ls non7") tidak dipakai dan diabaikan. loker-nx hanya mengenal alamat Modbus, bukan alamat I/O fisik.

## 4. Susunan bit

Untuk loker nomor n (1 sampai 6), dua bit per loker. Bit 0 adalah bit paling kanan (LSB).

### 4.1 Register 0, `CMD` (loker-nx menulis, PLC membaca)

| Bit | Nama | Arti |
|---|---|---|
| `2(n-1)` | `OPEN_REQ_n` | 1 = loker n diminta dibuka |
| `2(n-1)+1` | `IN_USE_n` | 1 = loker n sedang dipakai (tahap menyimpan, tersimpan, atau mengambil). 0 = kosong atau nonaktif |
| 12, 13, 14 | cadangan | selalu 0. PLC mengabaikannya |
| 15 | `SYS_HB` | heartbeat loker-nx. Berganti 0 dan 1 setiap 1 detik |

### 4.2 Register 1, `FB` (PLC menulis, loker-nx membaca)

| Bit | Nama | Arti |
|---|---|---|
| `2(n-1)` | `OPEN_ACK_n` | 1 = PLC sudah memberi pulse solenoid untuk permintaan buka loker n |
| `2(n-1)+1` | `DOOR_OPEN_n` | **1 = pintu loker n TERBUKA**, 0 = pintu tertutup |
| 12, 13, 14 | cadangan | tulis 0 |
| 15 | `PLC_HB` | heartbeat PLC. PLC mengganti 0 dan 1 setiap 1 detik selama programnya berjalan |

### 4.3 Posisi bit per loker

| Loker | `CMD` OPEN_REQ | `CMD` IN_USE | `FB` OPEN_ACK | `FB` DOOR_OPEN |
|---|---|---|---|---|
| A01 | bit 0 | bit 1 | bit 0 | bit 1 |
| A02 | bit 2 | bit 3 | bit 2 | bit 3 |
| A03 | bit 4 | bit 5 | bit 4 | bit 5 |
| A04 | bit 6 | bit 7 | bit 6 | bit 7 |
| A05 | bit 8 | bit 9 | bit 8 | bit 9 |
| A06 | bit 10 | bit 11 | bit 10 | bit 11 |

Di TIA Portal bit Word dibaca dengan `.%X0` sampai `.%X15`, misalnya `"Cmd".%X4` untuk `OPEN_REQ` A03.

### 4.4 Contoh nilai

| Keadaan | Nilai register |
|---|---|
| A01, A02, A04 terpakai, tidak ada permintaan buka, SYS_HB = 0 | `CMD` = bit 1, 3, 7 = `0x008A` (138) |
| Sama seperti di atas dan A02 diminta dibuka | `CMD` = `0x008E` (142) |
| Sama seperti di atas dan SYS_HB = 1 | `CMD` = `0x808E` (32910) |
| A02 sudah di-ack dan pintunya terbuka, PLC_HB = 0 | `FB` = bit 2, 3 = `0x000C` (12) |
| Semua pintu tertutup, tidak ada ack, PLC_HB = 1 | `FB` = `0x8000` (32768) |

## 5. Membuka loker: handshake 4 langkah

Permintaan buka berjalan sebagai handshake supaya satu pembacaan yang terlewat tidak membuat loker terbuka dua kali atau tidak terbuka sama sekali.

```
loker-nx                      PLC
 OPEN_REQ_n := 1   ------>   (membaca CMD, melihat OPEN_REQ_n = 1 dan OPEN_ACK_n = 0)
                              solenoid n ON selama 2 detik
                              OPEN_ACK_n := 1 (menulis FB)
 (membaca FB)     <------
 OPEN_REQ_n := 0   ------>   (membaca CMD, melihat OPEN_REQ_n = 0)
                              OPEN_ACK_n := 0 (menulis FB)
```

Aturan untuk PLC:

1. **Pemicu adalah level `OPEN_REQ_n` = 1 saat `OPEN_ACK_n` = 0 dan loker n sedang idle.** Satu permintaan memicu satu pulse. Selama `OPEN_REQ_n` masih 1 dari permintaan yang sama, solenoid tidak dipicu lagi.
2. **Pulse solenoid 2 detik, dimiliki PLC.** loker-nx tidak mengirim lama pulse.
3. Setelah pulse selesai, PLC mengatur `OPEN_ACK_n` = 1 dan menahannya **sampai `OPEN_REQ_n` kembali 0**. Setelah itu PLC mengatur `OPEN_ACK_n` = 0. Bila `OPEN_REQ_n` naik lagi sesudahnya, itu permintaan baru.
4. Bila `OPEN_REQ_n` tetap 1 setelah ack (misalnya karena komunikasi terputus), PLC **tidak** memberi pulse lagi.
5. loker-nx mengatur `OPEN_REQ_n` ke 0 begitu melihat `OPEN_ACK_n` = 1. Bila ack tidak datang, permintaan dibatalkan loker-nx setelah **15 detik** dan dicatat gagal. PLC sebaiknya merespons dalam 1 detik sejak melihat `OPEN_REQ_n` = 1.
6. Beberapa permintaan bisa aktif bersamaan. Disarankan PLC menjalankannya satu per satu (queue) bila catu daya solenoid tidak mampu menyalakan beberapa sekaligus. Keterlambatan sampai 15 detik masih diterima.

Penguncian: setelah pulse selesai solenoid mati dan pintu terkunci secara mekanik. loker-nx tidak mengirim perintah "kunci". Melepas loker dari pengguna di sisi loker-nx diputuskan dari **perubahan `DOOR_OPEN_n` dari 1 ke 0** (pintu dibuka lalu ditutup lagi), sehingga status pintu harus akurat dan diperbarui setiap siklus.

## 6. Heartbeat dan koneksi terputus

- loker-nx mengganti `SYS_HB` (bit 15 `CMD`) tiap 1 detik. PLC menyimpan nilai terakhir dan mencatat waktu perubahan. **Bila `SYS_HB` tidak berubah selama 10 detik, PLC menganggap koneksi ke loker-nx putus** (`LinkOk` = FALSE).
- Saat `LinkOk` = FALSE: PLC **mematikan semua LED** dan **tidak memulai pulse baru**. Pulse yang sedang berjalan diselesaikan. PLC tetap memperbarui `FB` bila masih bisa menulis.
- PLC mengganti `PLC_HB` (bit 15 `FB`) tiap 1 detik selama program berjalan. Bila bit ini tidak berubah selama 10 detik, loker-nx menandai PLC "tidak merespons" walau koneksi TCP masih hidup (program PLC macet).
- Selain heartbeat, loker-nx menganggap PLC online selama ada request valid dari IP yang disetujui dalam 10 detik terakhir.

## 7. Status pintu

- **`DOOR_OPEN_n` = 1 artinya pintu TERBUKA.** Bila kontak limit switch tertutup saat pintu tertutup (input bernilai 1 saat pintu tertutup), PLC membalik nilai input di program sebelum menuliskannya ke `FB`. Dengan begitu peta tidak bergantung pada jenis kontak yang dipasang.
- Tulis `FB` setiap siklus (lihat bagian 10), walau tidak ada perubahan. loker-nx melupakan status pintu bila PLC hilang lebih dari 10 detik atau loker-nx restart; tulisan tiap siklus mengisinya lagi.
- Jangan memfilter lebih dari 100 ms. Pintu yang terbuka lalu tertutup cepat tetap harus tercermin.

## 8. LED

- `IN_USE_n` = 1 dan `LinkOk` = TRUE: LED loker n menyala **tetap** (tidak berkedip). Selain itu mati.
- LED mengikuti nilai `CMD` terakhir yang dibaca dengan sukses. Keenam LED mati bila `LinkOk` = FALSE (bagian 6).

## 9. Start-up dan pemulihan

- Saat PLC menyala, isi `FB` dengan keadaan nyata: semua `OPEN_ACK` = 0, `DOOR_OPEN` sesuai sensor, `PLC_HB` berganti. Jangan menunggu `CMD` dibaca dulu.
- Saat loker-nx start, ia mengosongkan semua `OPEN_REQ` dan mengisi `IN_USE` dari data pemakaian. PLC yang menemukan `OPEN_ACK_n` = 1 sedangkan `OPEN_REQ_n` = 0 cukup mengatur `OPEN_ACK_n` = 0.
- Setelah koneksi pulih (heartbeat berganti lagi), PLC langsung memproses `CMD` apa adanya, tanpa penundaan khusus. Permintaan buka yang masih tertunda berarti ada pengguna yang menunggu.

## 10. Siklus polling dan MB_CLIENT

Satu instance `MB_CLIENT` menjalankan satu request pada satu waktu. Susun dua job bergantian dalam state machine:

1. Baca `CMD`: FC03, alamat protokol 0, panjang 1.
2. Tulis `FB`: FC06, alamat protokol 1, panjang 1, nilai kata `FB` lengkap (selalu seluruh 16 bit, jangan hanya satu bit).

Ulangi terus, total satu putaran **maksimal 500 ms** (disarankan 200 sampai 300 ms). Tangkap `DONE` dan `ERROR` saat itu juga (`DONE` hanya TRUE satu siklus).

| Parameter | Baca `CMD` | Tulis `FB` |
|---|---|---|
| `MB_MODE` | **103** (FC03), mode ≥ 100 memilih function code langsung | **106** (FC06) |
| `MB_DATA_ADDR` | **0** | **1** |
| `MB_DATA_LEN` | 1 | 1 |
| `MB_DATA_PTR` | variabel `Word` (`"Cmd"`) di DB non-optimised | variabel `Word` (`"Fb"`) di DB non-optimised |
| `MB_UNIT_ID` | 1 | 1 |

`CONNECT` (`TCON_IP_v4`): `InterfaceId` = hardware identifier interface PROFINET CPU, `ID` = 1 (unik di CPU), `ConnectionType` = 16#0B (TCP), `ActiveEstablished` = TRUE, `RemoteAddress` = IP PC loker-nx, `RemotePort` = 502, `LocalPort` = 0.

Panggil `MB_CLIENT` di setiap siklus OB. Jangan mengubah `MB_MODE`, `MB_DATA_ADDR`, `MB_DATA_LEN`, atau `MB_DATA_PTR` selama `BUSY` = TRUE. Saat `ERROR` simpan `STATUS` dan lanjut ke job berikutnya. Timeout terus-menerus biasanya berarti IP belum disetujui di halaman Sistem, unit id salah, atau IP dan port salah.

**Yang perlu dibuktikan di bangku (tidak bisa dipastikan dari dokumentasi):** mode 103 dan 106 mengirim alamat protokol apa adanya (0 dan 1), bukan bergeser satu. Bila di Wireshark alamat yang terkirim bukan 0 dan 1, yang disesuaikan adalah `MB_DATA_ADDR` di PLC, bukan peta di loker-nx. Bila mode 103 atau 106 tidak tersedia di versi `MB_CLIENT` yang dipakai, pakai mode klasik: baca 40001 (`MB_MODE` 0) dan tulis 40002 (`MB_MODE` 1), lalu periksa function code dan alamatnya di Wireshark.

## 11. Program SCL

**Kode lengkap siap impor ada di `docs/plc/loker-plc.scl`** (blok data, `FB_Locker`, `FB_LokerComm` dengan dua instance `MB_CLIENT`, dan instance DB), isi OB1 di `docs/plc/OB1-main.scl`, dan petunjuk impor serta pengujian di `docs/plc/README.md`. Kode itu belum dikompilasi di TIA Portal; programmer menyesuaikan nama variabel dan tipe, dan melaporkan setiap pesan compiler.

Untuk mencobanya tanpa PC loker-nx, ada **server uji** di PC (`scripts/plc-bench-server.mjs`) yang meniru loker-nx pada peta register ini. Server loker-nx sendiri juga sudah memakai peta ini.

Cuplikan di bawah hanya untuk menjelaskan logika satu loker.

Blok per loker, dipakai 6 kali sebagai instance:

```scl
FUNCTION_BLOCK "FB_Locker"
VAR_INPUT
  Req        : Bool;   // OPEN_REQ_n dari CMD
  InUse      : Bool;   // IN_USE_n dari CMD
  LinkOk     : Bool;   // heartbeat sistem masih berganti (bagian 6)
  DoorSwitch : Bool;   // input limit switch mentah
END_VAR
VAR_OUTPUT
  Ack      : Bool;     // OPEN_ACK_n ke FB
  DoorOpen : Bool;     // DOOR_OPEN_n ke FB (1 = terbuka)
  Solenoid : Bool;     // output Q solenoid
  Led      : Bool;     // output Q LED
END_VAR
VAR
  state : Int;         // 0 idle, 1 pulse berjalan, 2 menunggu REQ = 0
  pulse : TON_TIME;
END_VAR
BEGIN
  #pulse(IN := #state = 1, PT := T#2s);
  CASE #state OF
    0:
      #Ack := FALSE;
      IF #Req AND #LinkOk THEN
        #state := 1;
      END_IF;
    1:
      IF #pulse.Q THEN
        #state := 2;
      END_IF;
    2:
      #Ack := TRUE;
      IF NOT #Req THEN
        #state := 0;
      END_IF;
  END_CASE;
  #Solenoid := #state = 1;
  #Led := #InUse AND #LinkOk;
  #DoorOpen := #DoorSwitch;   // balik (NOT) bila kontak tertutup saat pintu tertutup
END_FUNCTION_BLOCK
```

Mengambil bit dari kata `CMD` dan menyusun kata `FB` (A01 dan A02 sebagai contoh, A03 sampai A06 sama pola):

```scl
// Cmd dan Fb adalah Word hasil dan untuk MB_CLIENT (DB non-optimised)
"L1"(Req := "Cmd".%X0, InUse := "Cmd".%X1, LinkOk := "LinkOk", DoorSwitch := "I0.0");
"L2"(Req := "Cmd".%X2, InUse := "Cmd".%X3, LinkOk := "LinkOk", DoorSwitch := "I0.1");
// ... L3 sampai L6 dengan bit 4/5, 6/7, 8/9, 10/11

"Fb".%X0 := "L1".Ack;   "Fb".%X1 := "L1".DoorOpen;
"Fb".%X2 := "L2".Ack;   "Fb".%X3 := "L2".DoorOpen;
// ... bit 4/5, 6/7, 8/9, 10/11
"Fb".%X15 := "Clock_1Hz";            // PLC_HB: memori clock 1 Hz dari properti CPU

// LinkOk: SYS_HB berganti dalam 10 detik terakhir
"LinkTimer"(IN := "Cmd".%X15 = "PrevSysHb", PT := T#10s);
"LinkOk" := NOT "LinkTimer".Q;
"PrevSysHb" := "Cmd".%X15;
```

Output `Q` (solenoid dan LED) diteruskan ke alamat fisik pada tabel bagian 3.

## 12. Verifikasi dengan Wireshark

Filter `mbtcp` di PC loker-nx atau di port mirror switch. Frame yang benar:

| Frame | Isi (hex, setelah header TCP) |
|---|---|
| Baca `CMD`, request | `00 01 00 00 00 06 01 03 00 00 00 01` (unit 01, FC03, alamat 0, jumlah 1) |
| Baca `CMD`, response (`CMD` = 0x008E) | `00 01 00 00 00 05 01 03 02 00 8E` |
| Tulis `FB`, request (`FB` = 0x000C) | `00 02 00 00 00 06 01 06 00 01 00 0C` (unit 01, FC06, alamat 1, nilai 0x000C) |
| Tulis `FB`, response | sama dengan request (echo) |

Dua bait pertama (transaction id) berbeda tiap request, itu normal. Yang diperiksa: unit id **01**, function code **03** dan **06**, alamat **0** dan **1**.

## 13. Uji bangku

0. Tanpa loker-nx: jalankan server uji (`docs/plc/README.md`, bagian 2) dan ulangi tabel uji di langkah 4 dengan perintah `open`, `use`, dan `status` sebagai pengganti.
1. Service `loker-web` di PC loker-nx berjalan dalam mode server Modbus (`DRIVER=modbus-server`), dan firewall membuka port 502 hanya untuk IP PLC. Tim loker-nx memastikan ini.
2. Nyalakan PLC. Di halaman Sistem, kartu **PLC connection requests**, IP PLC muncul di Pending approval. Tekan **Approve**. Kartu **PLC connection** menampilkan PLC online dalam beberapa detik.
3. Wireshark: cocokkan keempat frame di bagian 12.
4. Tulis nilai di `CMD` dari sisi uji (atau dari alat uji I/O di halaman Sistem) dan periksa:

| Uji | Hasil yang diharapkan |
|---|---|
| `OPEN_REQ_1` = 1 | Q0.0 menyala 2 detik, lalu `OPEN_ACK_1` = 1, lalu setelah `OPEN_REQ_1` = 0 maka `OPEN_ACK_1` = 0 |
| Ulangi untuk n = 2 sampai 6 | Q0.1 sampai Q0.5 menyala, masing-masing 2 detik |
| `OPEN_REQ_1` tetap 1 setelah ack | Tidak ada pulse kedua |
| `OPEN_REQ_1` dan `OPEN_REQ_2` bersamaan | Kedua solenoid menyala (atau berurutan bila queue dipakai), keduanya ter-ack |
| Tekan dan lepas limit switch I0.0 | `DOOR_OPEN_1` = 1 saat pintu terbuka, 0 saat tertutup. Ulangi I0.1 sampai I0.5 |
| `IN_USE_1` = 1 | LED Q0.6 menyala tetap dalam sekitar 1 detik. 0 = mati. Ulangi untuk Q0.7, Q1.0, Q1.1, Q8.0, Q8.1 |
| Cabut kabel jaringan PLC lebih dari 10 detik | Keenam LED mati, tidak ada pulse baru. Pulihkan kabel: semuanya pulih tanpa restart |
| Hentikan loker-nx lebih dari 10 detik | `SYS_HB` berhenti berganti, LED mati. Nyalakan lagi: pulih |
| Tahan program PLC (STOP lalu RUN) | loker-nx menandai PLC "tidak merespons" saat `PLC_HB` berhenti, lalu pulih |

## 14. Yang perlu dikonfirmasi programmer PLC

1. **Polaritas limit switch** tiap pintu: input bernilai 1 saat pintu terbuka atau saat tertutup? Menentukan perlu tidaknya `NOT` pada `DoorOpen`.
2. **I0.6 ("ls non7")**: fungsinya apa? Saat ini diabaikan.
3. **Catu daya solenoid**: apakah sanggup menyalakan beberapa solenoid sekaligus? Bila tidak, pulse dimasukkan ke queue (bagian 5, aturan 6).
4. **Q8.0 dan Q8.1**: apakah modul ekspansi atau byte output lain, dan apakah ikut alamat PLC yang sama.
5. **Model CPU dan versi firmware**, dan apakah `MB_CLIENT` versi itu mendukung mode 103 dan 106.
6. **Clock memory** 1 Hz aktif di properti CPU (untuk `PLC_HB`), atau pakai timer sendiri.

## 15. Riwayat revisi

| Versi | Tanggal | Perubahan |
|---|---|---|
| v2 draft | 2026-12-20 | Peta register 16-bit (`CMD`, `FB`) menggantikan peta coil |
| v2 | 2026-12-20 | Diimplementasikan di sisi loker-nx (commit `a890d5d` sampai `b101fc9`). Slot loker = kolom slot (coil) 0 sampai 5 di halaman Sistem. `PLC_HB` yang diam 10 detik menandai PLC "tidak merespons" (offline untuk perintah buka) |
