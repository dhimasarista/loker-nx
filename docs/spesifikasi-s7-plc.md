# Spesifikasi koneksi S7 untuk program PLC (loker-nx)

Dokumen ini khusus untuk programmer PLC. Isinya cara loker-nx berbicara dengan PLC Siemens S7-1200 atau S7-1500 (TIA Portal) pada lokasi 6 loker: lewat protokol Siemens S7 (S7comm di atas ISO-on-TCP, port 102, dikenal sebagai "PUT/GET"), dengan dua word 16-bit di satu data block.

| Hal | Keterangan |
|---|---|
| Versi dokumen | S7 v1, 2026-12-20 |
| Menggantikan | koneksi Modbus TCP di `spesifikasi-register-plc.md` (peta register v2) dan `spesifikasi-plc-siemens.md` (peta coil v1). Isi bit, handshake, dan heartbeat **tidak berubah**, yang berubah hanya transport |
| Status sisi loker-nx | Diimplementasikan di branch `feat/s7-protocol` (`DRIVER=s7`), belum digabung ke `main`. Diuji terhadap server S7 tiruan, belum terhadap CPU sungguhan (lihat bagian 12) |
| Ditetapkan oleh | sisi loker-nx. Program PLC menyesuaikan |

## 1. Gambaran

loker-nx menyimpan siapa memakai loker mana dan memutuskan kapan sebuah loker harus dibuka. PLC menggerakkan solenoid, membaca sensor pintu, dan menyalakan lampu tiap loker.

Dengan S7, **loker-nx adalah client yang aktif** dan PLC hanya menyediakan data. PLC punya satu global data block `dbLoker`. loker-nx membaca dan menulis data block itu langsung lewat PUT/GET, kira-kira setiap 200 ms. PLC tidak perlu `MB_CLIENT`, `TCON`, atau instruksi komunikasi apa pun: cukup data block dan logika loker.

| Word | Alamat (default) | Ditulis oleh | Dibaca oleh | Isi |
|---|---|---|---|---|
| `dbLoker.Cmd` | **DB10.DBW0** (byte offset 0) | loker-nx | program PLC | permintaan buka dan status terpakai, 6 loker |
| `dbLoker.Fb` | **DB10.DBW2** (byte offset 2) | program PLC | loker-nx | ack buka dan status pintu, 6 loker |

Setiap pihak hanya menulis word miliknya sendiri, jadi tidak ada tulisan yang saling menimpa. Nomor DB dan kedua offset bisa diubah di halaman Sistem loker-nx bila program PLC memakai nomor lain.

## 2. Koneksi

| Hal | Nilai |
|---|---|
| Peran | loker-nx = S7 client (aktif). PLC = S7 server (pasif, layanan bawaan CPU) |
| Alamat | loker-nx menyambung ke **IP PLC, TCP port 102** |
| Rack / slot | **rack 0, slot 1** (S7-1200 dan S7-1500; bisa diubah di halaman Sistem) |
| Instruksi di PLC | **Tidak ada.** Tidak perlu `TCON`, `MB_CLIENT`, `PUT`, `GET`, atau connection di Network view |
| Siklus loker-nx | baca `Cmd` dan `Fb` dalam satu request tiap `POLL_MS` (default 200 ms); tulis `Cmd` setiap kali berubah dan paling jarang tiap 1 detik |
| Koneksi putus | loker-nx menyambung ulang sendiri: tunggu 1 detik, lalu 2, 4, 8, sampai 10 detik |
| Firewall | koneksi **keluar** dari PC loker-nx ke PLC port 102. Tidak ada port masuk yang dibuka di PC |

Library di sisi loker-nx: `nodes7` 0.3.18 (JavaScript murni). Tiap siklus membaca DB10.DBB0 panjang 4 byte (mencakup DBW0 dan DBW2 sekaligus), lalu menulis DB10.DBW0 bila perlu.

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

I0.6 ("ls non7") tidak dipakai dan diabaikan. loker-nx hanya mengenal bit di `Cmd` dan `Fb`, bukan alamat I/O fisik.

## 4. Data block dan susunan bit

### 4.1 `dbLoker`

Global data block, **standard access (Optimized block access dimatikan)**. `Cmd` dan `Fb` harus menjadi dua variabel pertama supaya offset-nya 0 dan 2:

| Offset | Nama | Tipe | Keterangan |
|---|---|---|---|
| 0.0 | `Cmd` | Word | ditulis loker-nx lewat PUT. Program PLC hanya membaca |
| 2.0 | `Fb` | Word | ditulis program PLC tiap siklus. loker-nx membaca lewat GET |
| 4.0 | `Diag` | Struct | diagnosis untuk programmer (LinkOk, jumlah scan). loker-nx tidak membacanya |

Program lengkap ada di `docs/plc/loker-plc.scl` (bagian 11).

Untuk loker nomor n (1 sampai 6), dua bit per loker. Bit 0 adalah bit paling kanan (LSB).

### 4.2 `Cmd` (loker-nx menulis, PLC membaca)

| Bit | Nama | Arti |
|---|---|---|
| `2(n-1)` | `OPEN_REQ_n` | 1 = loker n diminta dibuka |
| `2(n-1)+1` | `IN_USE_n` | 1 = loker n sedang dipakai (tahap menyimpan, tersimpan, atau mengambil). 0 = kosong atau nonaktif |
| 12, 13, 14 | cadangan | selalu 0. PLC mengabaikannya |
| 15 | `SYS_HB` | heartbeat loker-nx. Berganti 0 dan 1 setiap 1 detik |

### 4.3 `Fb` (PLC menulis, loker-nx membaca)

| Bit | Nama | Arti |
|---|---|---|
| `2(n-1)` | `OPEN_ACK_n` | 1 = PLC sudah memberi pulse solenoid untuk permintaan buka loker n |
| `2(n-1)+1` | `DOOR_OPEN_n` | **1 = pintu loker n TERBUKA**, 0 = pintu tertutup |
| 12, 13, 14 | cadangan | tulis 0 |
| 15 | `PLC_HB` | heartbeat PLC. PLC mengganti 0 dan 1 setiap 1 detik selama programnya berjalan |

### 4.4 Posisi bit per loker

| Loker | `Cmd` OPEN_REQ | `Cmd` IN_USE | `Fb` OPEN_ACK | `Fb` DOOR_OPEN |
|---|---|---|---|---|
| A01 | bit 0 | bit 1 | bit 0 | bit 1 |
| A02 | bit 2 | bit 3 | bit 2 | bit 3 |
| A03 | bit 4 | bit 5 | bit 4 | bit 5 |
| A04 | bit 6 | bit 7 | bit 6 | bit 7 |
| A05 | bit 8 | bit 9 | bit 8 | bit 9 |
| A06 | bit 10 | bit 11 | bit 10 | bit 11 |

Di TIA Portal bit Word dibaca dengan `.%X0` sampai `.%X15`, misalnya `"dbLoker".Cmd.%X4` untuk `OPEN_REQ` A03.

Urutan byte: S7 menyimpan Word big-endian. Bit 0 sampai 7 ada di byte kedua word (DBB1 untuk `Cmd`), bit 8 sampai 15 di byte pertama (DBB0). Dengan akses `.%Xn` pada Word, TIA Portal sudah mengurusnya; yang perlu diperhatikan hanya bila ada yang membaca `DBX0.0` langsung: itu bit 8, bukan bit 0.

### 4.5 Contoh nilai

| Keadaan | Nilai word |
|---|---|
| A01, A02, A04 terpakai, tidak ada permintaan buka, SYS_HB = 0 | `Cmd` = bit 1, 3, 7 = `16#008A` (138) |
| Sama seperti di atas dan A02 diminta dibuka | `Cmd` = `16#008E` (142) |
| Sama seperti di atas dan SYS_HB = 1 | `Cmd` = `16#808E` (32910) |
| A02 sudah di-ack dan pintunya terbuka, PLC_HB = 0 | `Fb` = bit 2, 3 = `16#000C` (12) |
| Semua pintu tertutup, tidak ada ack, PLC_HB = 1 | `Fb` = `16#8000` (32768) |

## 5. Membuka loker: handshake 4 langkah

Permintaan buka berjalan sebagai handshake supaya satu siklus yang terlewat tidak membuat loker terbuka dua kali atau tidak terbuka sama sekali.

```
loker-nx                      PLC
 OPEN_REQ_n := 1   ------>   (membaca Cmd, melihat OPEN_REQ_n = 1 dan OPEN_ACK_n = 0)
 (tulis Cmd)                  solenoid n ON selama 2 detik
                              OPEN_ACK_n := 1 (menulis Fb)
 (baca Fb)        <------
 OPEN_REQ_n := 0   ------>   (membaca Cmd, melihat OPEN_REQ_n = 0)
 (tulis Cmd)                  OPEN_ACK_n := 0 (menulis Fb)
```

Aturan untuk PLC:

1. **Pemicu adalah level `OPEN_REQ_n` = 1 saat `OPEN_ACK_n` = 0 dan loker n sedang idle.** Satu permintaan memicu satu pulse. Selama `OPEN_REQ_n` masih 1 dari permintaan yang sama, solenoid tidak dipicu lagi.
2. **Pulse solenoid 2 detik, dimiliki PLC.** loker-nx tidak mengirim lama pulse.
3. Setelah pulse selesai, PLC mengatur `OPEN_ACK_n` = 1 dan menahannya **sampai `OPEN_REQ_n` kembali 0**. Setelah itu PLC mengatur `OPEN_ACK_n` = 0. Bila `OPEN_REQ_n` naik lagi sesudahnya, itu permintaan baru.
4. Bila `OPEN_REQ_n` tetap 1 setelah ack (misalnya karena komunikasi terputus), PLC **tidak** memberi pulse lagi.
5. loker-nx mengatur `OPEN_REQ_n` ke 0 begitu melihat `OPEN_ACK_n` = 1. Bila ack tidak datang, permintaan dibatalkan loker-nx setelah **15 detik** dan dicatat gagal. PLC sebaiknya merespons dalam 1 detik sejak melihat `OPEN_REQ_n` = 1.
6. Beberapa permintaan bisa aktif bersamaan. Disarankan PLC menjalankannya satu per satu (queue) bila catu daya solenoid tidak mampu menyalakan beberapa sekaligus. Keterlambatan sampai 15 detik masih diterima.
7. Permintaan baru untuk loker yang `OPEN_ACK`-nya masih 1 (ack lama belum turun) baru dinaikkan loker-nx setelah PLC menurunkan ack itu, supaya ack lama tidak dianggap jawaban permintaan baru.

Penguncian: setelah pulse selesai solenoid mati dan pintu terkunci secara mekanik. loker-nx tidak mengirim perintah "kunci". Melepas loker dari pengguna di sisi loker-nx diputuskan dari **perubahan `DOOR_OPEN_n` dari 1 ke 0** (pintu dibuka lalu ditutup lagi), sehingga status pintu harus akurat dan diperbarui setiap siklus.

`Cmd` hidup di memori PLC: nilainya tetap seperti tulisan terakhir loker-nx walaupun loker-nx berhenti. Karena itu heartbeat di bagian 6 wajib dipakai, dan program PLC menyalin `Cmd` sekali di awal tiap siklus sebelum memakainya (bagian 11), supaya semua bit dalam satu siklus berasal dari satu nilai yang sama.

## 6. Heartbeat dan koneksi terputus

- loker-nx mengganti `SYS_HB` (bit 15 `Cmd`) tiap 1 detik. PLC menyimpan nilai terakhir dan mencatat waktu perubahan. **Bila `SYS_HB` tidak berubah selama 10 detik, PLC menganggap koneksi ke loker-nx putus** (`LinkOk` = FALSE). Setelah power-up, `LinkOk` baru TRUE sesudah `SYS_HB` terlihat berganti satu kali.
- Saat `LinkOk` = FALSE: PLC **mematikan semua LED** dan **tidak memulai pulse baru**. Pulse yang sedang berjalan diselesaikan. PLC tetap memperbarui `Fb`.
- PLC mengganti `PLC_HB` (bit 15 `Fb`) tiap 1 detik selama program berjalan. Bila bit ini tidak berubah selama 10 detik, loker-nx menandai PLC "tidak merespons" (offline untuk perintah buka) walau koneksi S7 masih hidup. Ini terjadi misalnya saat CPU di mode STOP: CPU tetap menjawab PUT/GET, tetapi programnya tidak jalan.
- Selain heartbeat, loker-nx menganggap PLC offline begitu satu baca atau tulis S7 gagal (timeout default 2 detik), lalu menyambung ulang. Pesan error terakhir tampil di halaman Sistem.

## 7. Status pintu

- **`DOOR_OPEN_n` = 1 artinya pintu TERBUKA.** Bila kontak limit switch tertutup saat pintu tertutup (input bernilai 1 saat pintu tertutup), PLC membalik nilai input di program sebelum menuliskannya ke `Fb` (`InvertDoor` di OB1). Dengan begitu peta tidak bergantung pada jenis kontak yang dipasang.
- Tulis `Fb` setiap siklus, walau tidak ada perubahan.
- Jangan memfilter lebih dari 100 ms. Pintu yang terbuka lalu tertutup cepat tetap harus tercermin. loker-nx membaca tiap 200 ms; pintu yang terbuka kurang dari itu bisa terlewat, jadi bila sensor memantul, perpanjang `DOOR_OPEN` minimal 300 ms di PLC daripada memfilternya.

## 8. LED

- `IN_USE_n` = 1 dan `LinkOk` = TRUE: LED loker n menyala **tetap** (tidak berkedip). Selain itu mati.
- Keenam LED mati bila `LinkOk` = FALSE (bagian 6).

## 9. Start-up dan pemulihan

- Saat PLC menyala, isi `Fb` dengan keadaan nyata: semua `OPEN_ACK` = 0, `DOOR_OPEN` sesuai sensor, `PLC_HB` berganti. `dbLoker` dibuat `NON_RETAIN`, jadi `Cmd` mulai dari 0 setelah power-up.
- Saat loker-nx start (atau menyambung ulang), ia langsung menulis `Cmd` dengan semua `OPEN_REQ` = 0 dan `IN_USE` dari data pemakaian. PLC yang menemukan `OPEN_ACK_n` = 1 sedangkan `OPEN_REQ_n` = 0 cukup mengatur `OPEN_ACK_n` = 0.
- Saat loker-nx berhenti dengan rapi, ia menulis `Cmd` sekali lagi tanpa `OPEN_REQ`. Bila berhenti mendadak, `SYS_HB` berhenti berganti dan watchdog bagian 6 yang mengamankan.
- Setelah koneksi pulih (heartbeat berganti lagi), PLC langsung memproses `Cmd` apa adanya, tanpa penundaan khusus. Permintaan buka yang masih tertunda berarti ada pengguna yang menunggu.

## 10. Pengaturan TIA Portal yang WAJIB (mudah terlewat)

Tanpa semua butir ini loker-nx tidak bisa membaca atau menulis data block.

| No | Di mana | Pengaturan | Akibat bila terlewat |
|---|---|---|---|
| 1 | CPU > Properties > General > **Protection & Security > Connection mechanisms** | Centang **"Permit access with PUT/GET communication from remote partner"** | Koneksi berhasil tetapi setiap baca/tulis ditolak ("access denied"); halaman Sistem menampilkan error `S7 read ... failed: bad quality` |
| 2 | CPU > Properties > **Protection & Security > Access level** | Untuk uji bangku pakai **"Full access (no protection)"** supaya penyebab lain tersingkir. Untuk lokasi, pilih tingkat yang lebih ketat hanya setelah terbukti di CPU itu bahwa PUT/GET tetap berjalan (perilaku tiap tingkat proteksi belum diuji di proyek ini). Di TIA Portal V17 ke atas dengan firmware baru ada juga pengaturan komunikasi PG/PC dan HMI yang aman (TLS); bila koneksi ditolak, periksa pengaturan itu juga, karena S7comm klasik tidak memakai TLS | Koneksi atau akses ditolak |
| 3 | `dbLoker` > Properties > Attributes | **Hilangkan centang "Optimized block access"**. Sumber SCL sudah memakai `{ S7_Optimized_Access := 'FALSE' }` | Data block tidak punya offset tetap; PUT/GET mengembalikan error ("object does not exist" atau "type not supported") |
| 4 | `dbLoker` | `Cmd` dan `Fb` adalah dua variabel pertama (offset 0.0 dan 2.0). Setelah compile, kolom Offset di editor DB harus menunjukkan 0.0 dan 2.0 | loker-nx membaca dan menulis byte yang salah |
| 5 | `dbLoker` | Nomor DB = 10 (atau isi nomor lain di halaman Sistem, `S7_DB`) | `object does not exist` |
| 6 | Properties CPU > System and clock memory | Tidak wajib; `PLC_HB` dibuat timer sendiri di program | - |
| 7 | Jaringan | IP PLC satu subnet dengan NIC PC loker-nx yang menghadap PLC (misalnya 192.168.20.0/24), tanpa router di antaranya | Timeout connect |
| 8 | Firewall PC loker-nx | Koneksi keluar TCP 102 ke IP PLC diizinkan (bawaan Windows mengizinkan koneksi keluar). Tidak ada aturan masuk yang dibutuhkan | Timeout connect |
| 9 | Download | Setelah mengubah butir 1 sampai 3, **download hardware configuration** (bukan hanya software) ke CPU | Pengaturan belum berlaku di CPU |

Catatan firmware S7-1200: PUT/GET pada S7-1200 didukung sejak firmware V4.0 dan wajib diizinkan secara eksplisit (butir 1). Rack selalu 0, slot 1 (S7-1500 juga slot 1; CPU S7-300 lama memakai slot 2, tidak dipakai di proyek ini).

## 11. Program SCL

**Kode lengkap siap impor ada di `docs/plc/loker-plc.scl`**: `dbLoker` (standard access, `Cmd` dan `Fb` di depan), `FB_Locker` (logika satu loker, tidak berubah dari versi Modbus), `FB_LokerLogic` (membaca `dbLoker.Cmd`, menulis `dbLoker.Fb` tiap siklus, watchdog `SYS_HB`, generator `PLC_HB`, enam loker), dan instance DB `iDB_LokerLogic`. Isi OB1 di `docs/plc/OB1-main.scl`, petunjuk impor dan uji di `docs/plc/README.md`. Tidak ada Modbus, `TCON`, atau `MB_CLIENT` di program ini.

**Kode itu belum dikompilasi di TIA Portal** (ditulis tanpa akses ke TIA Portal). Programmer menyesuaikan nama dan tipe, dan melaporkan setiap pesan compiler apa adanya.

Logika satu loker (cuplikan dari `FB_Locker`):

```scl
CASE #state OF
  0: #Ack := FALSE;
     IF #Req AND #LinkOk THEN #state := 1; END_IF;     // mulai pulse
  1: IF #pulse.Q THEN #state := 2; END_IF;              // pulse 2 s selesai
  2: #Ack := TRUE;
     IF NOT #Req THEN #state := 0; END_IF;              // tahan ack sampai REQ = 0
END_CASE;
#Solenoid := #state = 1;
#Led := #InUse AND #LinkOk;
#DoorOpen := #DoorSwitch XOR #InvertDoor;
```

## 12. Keamanan

**PUT/GET tidak punya autentikasi dan tidak dienkripsi.** Siapa pun yang bisa menjangkau port 102 PLC dapat membaca dan menulis data block (dan dengan alat yang tepat, area memori lain yang diizinkan PUT/GET). Artinya siapa pun di jaringan itu bisa membuka loker.

- **Isolasi jaringan PLC.** PLC berada di switch atau VLAN sendiri bersama PC loker-nx saja. Wi-Fi pengguna, jaringan kantor, dan HMI pengguna tidak boleh bisa menjangkau IP PLC.
- **Hanya PC loker-nx yang boleh menjangkau port 102.** Bila switch atau firewall mendukung ACL, izinkan TCP 102 ke PLC hanya dari IP PC loker-nx.
- **Jangan pernah mengekspos port 102 ke internet**, baik lewat port forward, NAT, maupun VPN yang terbuka untuk umum.
- Lindungi project TIA Portal dengan password (access level) supaya program tidak bisa diunduh ulang oleh orang lain. Jangan menganggap access level melindungi data block dari PUT/GET: begitu PUT/GET diizinkan, isolasi jaringan adalah kontrol utama.
- Di sisi PC, loker-nx hanya membuat koneksi keluar ke PLC; tidak ada port PLC yang dibuka di PC.

## 13. Uji bangku

Wireshark: tangkap di PC loker-nx (NIC ke PLC) atau di port mirror switch, filter `s7comm` (atau `tcp.port == 102`). Frame yang diharapkan tiap siklus (sekitar 200 ms):

| Frame | Isi yang diperiksa |
|---|---|
| Saat connect | `COTP` Connection Request lalu Connection Confirm (TSAP tujuan `01 01` = rack 0 slot 1), lalu S7 "Setup communication" (Job dan Ack_Data, PDU 240 pada S7-1200) |
| Baca | S7 Job "Read Var", 1 item: area `DB`, DB number 10, address `0x000000` (byte 0), length 4 byte. Ack_Data: return code `Success (0xff)`, 4 byte data = `Cmd` lalu `Fb` |
| Tulis (saat `Cmd` berubah, minimal tiap 1 detik) | S7 Job "Write Var", 1 item: DB 10, address byte 0, length 2 byte, data = `Cmd`. Ack_Data: return code `Success (0xff)` |
| Gagal | return code `Object access not allowed (0x03)` = PUT/GET belum diizinkan. `Object does not exist (0x0a)` = nomor DB salah atau DB optimized. `Address out of range (0x05)` = DB terlalu pendek |

Langkah uji:

1. Service `loker-web` di PC loker-nx berjalan dengan `DRIVER=s7`, `S7_HOST` = IP PLC (di halaman Sistem, kartu PLC connection).
2. Nyalakan PLC (RUN). Halaman Sistem menampilkan PLC online, Data block `DB10, Cmd DBW0, Fb DBW2`, dan Last exchange yang terus maju. Kalau offline, baca Last error (bagian 14).
3. Wireshark: cocokkan frame di tabel di atas.
4. Watch table di TIA Portal pada `"dbLoker".Cmd` dan `"dbLoker".Fb`: bit 15 keduanya berganti tiap detik.
5. Uji fungsi lewat alat uji I/O di halaman Sistem (Read door bits, Request open):

| Uji | Hasil yang diharapkan |
|---|---|
| Request open slot 0 | Q0.0 menyala 2 detik, lalu `OPEN_ACK_1` = 1, lalu setelah `OPEN_REQ_1` = 0 maka `OPEN_ACK_1` = 0. Pesan di halaman: terkirim, tanpa error |
| Ulangi untuk slot 1 sampai 5 | Q0.1 sampai Q0.5 menyala, masing-masing 2 detik |
| `OPEN_REQ_1` tetap 1 setelah ack (paksa lewat Watch table saat loker-nx dihentikan) | Tidak ada pulse kedua |
| Dua permintaan bersamaan | Kedua solenoid menyala (atau berurutan bila queue dipakai), keduanya ter-ack |
| Tekan dan lepas limit switch I0.0 | Read door bits slot 0: ON saat pintu terbuka, OFF saat tertutup. Ulangi I0.1 sampai I0.5 |
| Loker dipakai (scan Simpan di HMI) | LED loker itu menyala tetap dalam sekitar 1 detik, mati setelah loker dilepas |
| Cabut kabel jaringan PLC lebih dari 10 detik | Keenam LED mati, tidak ada pulse baru, halaman Sistem offline. Pulihkan kabel: semuanya pulih tanpa restart |
| Hentikan service `loker-web` lebih dari 10 detik | `SYS_HB` berhenti berganti, LED mati. Nyalakan lagi: pulih |
| CPU STOP lalu RUN | loker-nx menandai PLC "tidak merespons" dalam 10 detik (`PLC_HB` diam), lalu pulih saat RUN |
| Matikan PUT/GET di CPU, download | Halaman Sistem offline dengan error `bad quality` / access denied. Nyalakan lagi: pulih |

## 14. Membaca error di halaman Sistem

| Last error | Kemungkinan penyebab |
|---|---|
| `S7 connect to ... failed: connect ECONNREFUSED` | IP benar tetapi port 102 menolak (bukan CPU Siemens, atau perangkat lain di IP itu) |
| `S7 connect to ... timed out` / `EHOSTUNREACH` | IP salah, kabel, subnet berbeda, atau firewall |
| `S7 connect ... failed: Error - TCP connected, ISO didn't` | Rack/slot salah, atau CPU menolak koneksi (protection level) |
| `S7 read of ... failed: bad quality (DB10,WORD0: <hint> (0x..))` | Lihat bagian 14.1: kode return S7 menentukan penyebabnya |
| `the PLC closed the S7 connection` | CPU memutus koneksi (download, restart, kabel) |
| `PLC not responding: PLC_HB (FB bit 15) has not changed for 10000 ms` | Komunikasi jalan, program tidak: CPU STOP atau `FB_LokerLogic` tidak dipanggil di OB1 |

### 14.1 Probe S7 dan arti kode `bad quality`

Kalau halaman Sistem menampilkan `bad quality`, jalankan probe dari PC yang satu jaringan dengan PLC. Probe hanya membaca (tidak pernah menulis ke PLC), tidak butuh hak admin, dan tidak memakai database loker-nx:

```
pnpm s7:probe -- --host 192.168.0.1 --db 10 --rack 0 --slot 1 --cmd 0 --fb 2
```

Hanya `--host` yang wajib. Nilai bawaan: `--db 10`, `--rack 0`, `--slot 1`, `--cmd 0`, `--fb 2`, `--port 102`, `--timeout 3000`. Probe mencetak item yang dipakai (misalnya `DB10,WORD0, DB10,WORD2`), lalu satu baris `OK` (dengan nilainya) atau `FAIL` (dengan petunjuk) per item. Exit code 0 kalau kedua item terbaca, 1 kalau ada yang gagal.

Kode di dalam kurung adalah S7 return code dari CPU. Tiga yang paling sering:

| Hint | Artinya | Tindakan |
|---|---|---|
| `access denied (0x03)` | CPU menolak akses ke DB itu | Matikan **Optimized block access** di properti DB (lalu compile ulang dan download), dan pastikan PUT/GET diizinkan (bagian 10) |
| `object does not exist (0x0A)` | Nomor DB tidak ada di CPU | Cocokkan `--db` dengan nomor `dbLoker` di TIA Portal, lalu download program |
| `address out of range (0x05)` | DB lebih pendek dari offset + 2 byte | Periksa ukuran DB dan offset `Cmd` dan `Fb`; `dbLoker` harus minimal 4 byte |

Kode lain (`0x06`, `0x07`) berarti tipe data tidak cocok dengan alamat. Teks yang sama muncul di Last error halaman Sistem. Perilaku CPU S7-1200 asli belum diuji dengan probe ini; pemetaan kode diuji terhadap CPU tiruan di test.

## 15. Yang perlu dikonfirmasi programmer PLC

1. **Polaritas limit switch** tiap pintu: input bernilai 1 saat pintu terbuka atau saat tertutup? Menentukan `InvertDoor` di OB1.
2. **I0.6 ("ls non7")**: fungsinya apa? Saat ini diabaikan.
3. **Catu daya solenoid**: apakah sanggup menyalakan beberapa solenoid sekaligus? Bila tidak, pulse dimasukkan ke queue (bagian 5, aturan 6).
4. **Q8.0 dan Q8.1**: apakah modul ekspansi atau byte output lain.
5. **Model CPU dan versi firmware**, dan versi TIA Portal. Menentukan letak pengaturan di bagian 10.
6. **IP PLC** dan subnet jaringan PLC, supaya PC loker-nx diberi IP di subnet yang sama.
7. Apakah PUT/GET boleh dinyalakan menurut kebijakan keamanan lokasi (bagian 12). Bila tidak boleh, transport ini tidak bisa dipakai.

## 16. Riwayat revisi

| Versi | Tanggal | Perubahan |
|---|---|---|
| S7 v1 | 2026-12-20 | Transport S7 (PUT/GET) menggantikan Modbus TCP. Isi `Cmd`/`Fb`, handshake, dan heartbeat sama dengan peta register v2. PLC tidak lagi memakai `MB_CLIENT`/`TCON`; loker-nx menjadi client aktif |
