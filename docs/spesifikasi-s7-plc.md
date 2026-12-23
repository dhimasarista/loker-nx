# Spesifikasi koneksi S7 untuk program PLC (loker-nx)

Dokumen ini khusus untuk programmer PLC. Isinya cara loker-nx berbicara dengan PLC Siemens S7-1200 atau S7-1500 (TIA Portal) pada lokasi 6 loker: lewat protokol Siemens S7 (S7comm di atas ISO-on-TCP, port 102, dikenal sebagai "PUT/GET"), dengan **bit Merker (%M)**, tanpa data block.

| Hal | Keterangan |
|---|---|
| Versi dokumen | S7 v2 (Merker), 2026-12-21 |
| Menggantikan | S7 v1 (dua word `Cmd` dan `Fb` di `dbLoker`, handshake `OPEN_REQ`/`OPEN_ACK`, heartbeat). Semua itu **dihapus**. Yang tetap: koneksi S7 PUT/GET dan arti bit pintu |
| Status sisi loker-nx | Diimplementasikan dan digabung ke `main` (`DRIVER=s7`). Diuji terhadap server S7 tiruan. Pembacaan `MB20` dan `MB21` sudah dicek pada CPU sungguhan (2026-12-22, hanya baca). **Penulisan bit perintah belum diuji pada CPU sungguhan** (lihat bagian 14) |
| Ditetapkan oleh | peta alamat dari programmer PLC (bagian 3); perilaku loker-nx dari sisi loker-nx |

## 1. Gambaran

loker-nx menyimpan siapa memakai loker mana dan memutuskan kapan sebuah loker harus dibuka. PLC menggerakkan solenoid, membaca limit switch pintu, dan menyalakan lampu tiap loker.

loker-nx adalah **client yang aktif**. PLC hanya menyediakan memori Merker. Tidak ada `MB_CLIENT`, `TCON`, atau instruksi komunikasi apa pun di PLC, dan **tidak ada data block** yang dipakai bersama: Merker bisa diakses PUT/GET walau "Optimized block access" menyala di semua blok program.

Satu loker = satu bit. Loker n (1 sampai 6) memakai **bit n-1** di setiap byte di bawah ini.

| Alamat (default) | Arah | Isi |
|---|---|---|
| `%M10.0` .. `%M10.5` | loker-nx menulis, PLC membaca | perintah **simpan** (store), pulse 500 ms |
| `%M11.0` .. `%M11.5` | loker-nx menulis, PLC membaca | perintah **ambil** (take), pulse 500 ms |
| `%M20.0` .. `%M20.5` | PLC menulis, loker-nx membaca | umpan balik pintu: **0 = pintu TERBUKA, 1 = pintu TERTUTUP** (terbukti di PLC asli, bagian 5) |
| `%M21.0` .. `%M21.5` | PLC menulis, loker-nx membaca | status terisi: **1 = loker terisi** |

Nomor byte keempat alamat itu bisa diubah di halaman Sistem loker-nx (bagian 2).

Setiap pihak hanya menulis byte miliknya. loker-nx menulis **satu bit per perintah** (`M10.3`), jadi perintah untuk loker yang berbeda tidak pernah saling menimpa, dan membaca umpan balik sebagai **satu byte utuh** (`MB20`, `MB21`) yang dipecah menjadi bit.

## 2. Koneksi

| Hal | Nilai |
|---|---|
| Peran | loker-nx = S7 client (aktif). PLC = S7 server (pasif, layanan bawaan CPU) |
| Alamat | loker-nx menyambung ke **IP PLC, TCP port 102** |
| Rack / slot | **rack 0, slot 1** (S7-1200 dan S7-1500; bisa diubah di halaman Sistem) |
| Instruksi di PLC | **Tidak ada.** Tidak perlu `TCON`, `MB_CLIENT`, `PUT`, `GET`, atau connection di Network view |
| Siklus loker-nx | tiap `POLL_MS` (default 200 ms): satu request baca `MB20` dan `MB21` |
| Filter pintu | perubahan pintu baru dihitung setelah dibaca sama selama `S7_DOOR_DEBOUNCE_MS` (default **500 ms**, 0 = mati). Bacaan pertama setelah menyambung langsung dihitung (bagian 5) |
| Perintah | bit perintah ditulis 1, ditahan `S7_PULSE_MS` (default **500 ms**), ditulis 0. Satu pulse per perintah, satu per loker pada satu waktu |
| Koneksi putus | loker-nx menyambung ulang sendiri: tunggu 1 detik, lalu 2, 4, 8, sampai 10 detik |
| Firewall | koneksi **keluar** dari PC loker-nx ke PLC port 102. Tidak ada port masuk yang dibuka di PC |

Pengaturan di halaman Sistem (menimpa variabel lingkungan `S7_*`): `S7_STORE_BYTE` (10), `S7_TAKE_BYTE` (11), `S7_DOOR_BYTE` (20), `S7_OCCUPIED_BYTE` (21), `S7_PULSE_MS` (500, rentang 50 sampai 10000), `S7_DOOR_DEBOUNCE_MS` (500, rentang 0 sampai 5000, 0 = tanpa filter). Keempat nomor byte harus berbeda, masing-masing 0 sampai 65534. Pengaturan lama `S7_DB`, `S7_CMD_OFFSET`, `S7_FB_OFFSET` diabaikan.

Library di sisi loker-nx: `nodes7` 0.3.18 (JavaScript murni). Sintaks alamat yang dipakai, dicek di kode sumber nodes7 dan di test terhadap CPU tiruan: bit `M10.3`, byte `MB20`. Perintah ditulis sebagai item bit (transport size BIT, nilai boolean), umpan balik dibaca sebagai byte. nodes7 menggabungkan `MB20` dan `MB21` menjadi satu item 2 byte di area Merker (0x83).

## 3. Peta alamat I/O (dari programmer PLC)

Nomor loker n berjalan 1 sampai 6; bit n-1 di setiap byte.

| Loker | Limit switch (input) | Solenoid (output) | LED (output) | Perintah simpan | Perintah ambil | Pintu (0 = terbuka) | Terisi |
|---|---|---|---|---|---|---|---|
| A01 (n=1) | I0.0 | Q0.0 | Q1.0 | M10.0 | M11.0 | M20.0 | M21.0 |
| A02 (n=2) | I0.1 | Q0.1 | Q1.1 | M10.1 | M11.1 | M20.1 | M21.1 |
| A03 (n=3) | I0.2 | Q0.2 | Q1.2 | M10.2 | M11.2 | M20.2 | M21.2 |
| A04 (n=4) | I0.3 | Q0.3 | Q1.3 | M10.3 | M11.3 | M20.3 | M21.3 |
| A05 (n=5) | I0.4 | Q0.4 | Q1.4 | M10.4 | M11.4 | M20.4 | M21.4 |
| A06 (n=6) | I0.5 | Q0.5 | Q1.5 | M10.5 | M11.5 | M20.5 | M21.5 |

- Limit switch, solenoid, dan LED hanya urusan PLC. loker-nx **tidak** membaca `%I` atau menulis `%Q`, termasuk LED.
- Limit switch **input 1 = pintu TERTUTUP**. Di PLC asli program tidak membaliknya: `M20.x` sama dengan `I0.x`, jadi di Merker **0 = terbuka, 1 = tertutup** (bukti di bagian 5). Program contoh di `docs/plc/` menulis kebalikannya (1 = terbuka); bila dipakai apa adanya, setel `S7_DOOR_OPEN_LEVEL=1`.

## 4. Perintah simpan dan ambil

- loker-nx memilih bit dari **niat (intent) aplikasi**, tidak pernah dari `M21.x`. Niat dibawa dari pemanggil lewat baris perintah (kolom `commands.intent`) sampai ke driver:

| Niat | Pemanggil | Bit |
|---|---|---|
| `store` | scan Simpan (loker baru, atau buka lagi saat tahap menaruh) | `M10.x` |
| `take` | scan Ambil; Lepas dari admin (melepas loker, memicu bit ambil) | `M11.x` |
| `open` | Buka dari admin (pada loker kosong disusul take, lihat di bawah), Buka pintu di tab Uji PLC halaman Sistem (membuka pintu tanpa mengubah siapa yang memegang loker) | `M10.x` |

- Baris perintah lama atau tanpa niat dibaca sebagai `open`. **Asumsi** untuk `open`: bit simpan tidak menghapus latch terisi dan LED; hanya `M11.x` yang diharapkan menghapusnya.
- **Temuan pada PLC asli (2026-12-22, probe hanya baca)**: program PLC dari programmer mengunci (latch) `M21.x` dan LED `Q1.x` setiap kali pintu loker dibuka, termasuk dibuka dengan tangan tanpa perintah, dan menahannya sampai loker dilepas. `M21.x` terlihat berubah pada buka-tutup pintu manual. Lampu menyala berarti ada yang memakai. Program PLC tidak akan diubah, jadi loker-nx memperlakukan database sebagai sumber kebenaran dan `M21.x` hanya sebagai umpan balik. **Bahwa `M11.x` menghapus latch itu masih BELUM TERVERIFIKASI** sampai ada pulse uji yang dikirim.
- **Buka admin pada loker kosong (follow-up take)**: karena latch `M21.x` menyala begitu pintu dibuka, Buka dari tabel Kelola pada loker **tanpa assignment aktif** mengirim `M10.x` (niat `open`) lalu, begitu pintu terbaca tertutup lagi, **satu pulse `M11.x` (take)** supaya latch dan LED tidak tertinggal. Aturan: pulse take dikirim setelah pintu terlihat terbuka lalu tertutup; bila pintu tidak pernah terlihat terbuka, setelah 10 detik pintu tertutup; bila pintu tetap terbuka lebih dari 10 menit, dibatalkan dengan log peringatan. Dibatalkan juga bila loker mendapat assignment sebelum itu. Loker yang punya assignment tidak berubah (hanya `M10.x`). Pulse take ini memicu pulse solenoid PLC (default 2 detik) pada loker yang kosong dan tertutup. Hanya untuk driver S7; simulated tidak punya latch. Status ada di memori: bila runtime restart di tengah, follow-up hilang dan admin memakai Lepas. Request open dari halaman Sistem (alat uji I/O) tidak memakai follow-up ini. **Belum terbukti di PLC asli** bahwa `M11.x` menghapus latch.
- Pulse: `M1x.n := 1`, tunggu 500 ms, `M1x.n := 0`. loker-nx tidak menunggu jawaban (ack). Perintah dianggap terkirim bila bit sudah kembali 0.
- **Pemicu di PLC adalah tepi naik** (`R_TRIG`) dari bit perintah, bukan levelnya. Satu pulse memicu satu pulse solenoid. Pulse solenoid (default 2 detik) dimiliki PLC; loker-nx tidak mengirim lama pulse.
- Perintah yang datang saat pulse solenoid loker itu masih berjalan sebaiknya diabaikan PLC.
- Waktu scan OB1 harus jauh di bawah 500 ms supaya tepi naik tidak terlewat. Bila scan bisa lebih lambat, naikkan `S7_PULSE_MS` di halaman Sistem.
- Kedua bit perintah (simpan dan ambil) tidak pernah dinaikkan bersamaan untuk satu loker.

### Bit perintah tidak boleh menggantung di 1

Bit perintah yang tertinggal 1 adalah masalah keselamatan. Karena itu loker-nx:

- menulis semua 12 bit perintah ke 0 **setiap kali menyambung (ulang)** dan **saat berhenti dengan rapi** (service dihentikan atau pengaturan disimpan);
- bila menulis 0 gagal, mengulang sampai 3 kali (jeda 200 ms, menyambung ulang bila perlu); bila tetap gagal, mencatat **error keras** (`command bit M10.3 could NOT be cleared ...`, tampil sebagai Last error di halaman Sistem dan di log), menolak perintah baru untuk loker itu, dan mencoba lagi menulis 0 di setiap pertukaran sampai berhasil;
- bila menulis 1 gagal, menganggap bit itu mungkin tertinggal dan menulis 0 pada koneksi berikutnya.

Bila loker-nx mati mendadak (kabel putus, PC mati) saat pulse berjalan, bit bisa tertinggal 1. PLC sebaiknya tidak memberi efek berulang pada level yang menetap (itu sebabnya tepi naik); loker-nx menghapusnya pada koneksi berikutnya.

## 5. Umpan balik dari PLC

- `M20.x` = **0 bila pintu terbuka, 1 bila pintu tertutup**. Level "terbuka" bisa diubah dengan setelan `S7_DOOR_OPEN_LEVEL` (0 atau 1, bawaan 0; env atau setelan tersimpan `plc_settings`, tanpa kolom di halaman Sistem). Polaritas ini diterapkan di satu tempat, `S7Driver` (`openDoorBits`): semua yang lain (filter, event, pelepasan latch, bacaan alat uji, log `door=`) bekerja pada byte yang sudah diterjemahkan. PLC menulis tiap siklus, walau tidak ada perubahan. Jangan memfilter lebih dari 100 ms di PLC: filter ada di loker-nx (bagian 5.2).
- **Bukti pembacaan PLC asli (2026-12-22)**: dua rekaman mentah, 21:33 dan 21:39, diam 300 detik, pengguna memastikan semua pintu terkunci dan hanya lampu loker 4 menyala. Hasil: `MB20 = 00111111`, `IB0 = 00111111` (identik, program PLC tidak membalik), `MB21 = 00001000` (loker 4 terisi, cocok dengan lampu 4). Jadi bit 1 = tertutup. Pendukung: bacaan loker-nx lama `MB20 = 0b011001` saat fisik terbuka loker 2, 3, 6 (bit 1, 2, 5 = 0), dan urutan bit n-1 = loker n benar. Keputusan: aplikasi mengikuti PLC, PLC tidak diubah. Pada start pertama setelah perubahan, `door` dan `last_door` di database dibalik sekali (migrasi) supaya tidak ada event pintu palsu.
- `M21.x` = **1 bila loker terisi** menurut PLC. Hanya umpan balik: loker-nx **tidak** memakainya untuk memilih perintah simpan atau ambil (bagian 4). Di program contoh: perintah simpan menaikkan, perintah ambil menurunkan. Di PLC asli bit ini juga terkunci saat pintu dibuka tanpa perintah (bagian 4).
- Melepas loker dari pengguna di sisi loker-nx diputuskan dari **perubahan pintu dari terbuka ke tertutup** (pintu dibuka lalu ditutup lagi; bit `M20.x` 0 lalu 1).
- Tidak ada heartbeat. Konsekuensinya: CPU yang berada di mode STOP tetap menjawab PUT/GET, jadi loker-nx **tidak bisa membedakan** CPU STOP dari CPU RUN. Pintu terakhir yang dibaca tetap dilaporkan sampai komunikasi gagal. Perintah yang dikirim ke CPU STOP tidak membuat solenoid bergerak. Heartbeat opsional tersedia lewat sinyal tambahan (bagian 5.1); selama belum dipasang, perilaku di atas yang berlaku.

### 5.2 Pantulan saklar, filter, dan koneksi yang putus

**Temuan pada PLC asli (2026-12-22).** Saklar pintu memantul. Loker 3 terbaca tertutup, terbuka, tertutup dalam sekitar 1 detik (T+63,26 tertutup, 64,03 terbuka, 64,34 tertutup: gangguan 0,31 detik). Loker 4 terbaca terbuka, tertutup, terbuka dalam 0,62 detik (8,24 / 8,38 / 8,86). Saklar loker 1 dilaporkan goyah oleh pengguna. Tanpa filter, setiap gangguan itu menjadi event `door_open` dan `door_closed` palsu, dan gangguan terbuka lalu tertutup pada loker yang sedang menaruh barang bisa memindahkan tahap padahal tidak ada yang membuka pintu.

**Siklus nyata setelah perintah** (loker 1): bit pintu menjadi 1 sekitar 0,16 detik setelah perintah, lalu kembali 0 setelah sekitar **4,76 detik**. Kunci dan saklar kembali sekitar 5 detik setelah pulse. Ini perubahan nyata dan **tidak boleh** disaring.

**Filter di loker-nx** (`S7_DOOR_DEBOUNCE_MS`, default 500 ms, rentang 0 sampai 5000, 0 = mati; disimpan di `plc_settings`, bisa diubah di halaman Sistem, database menimpa `.env`):

- Per loker, berdasarkan waktu baca: perubahan diterima hanya bila nilai baru dibaca **sama terus** selama waktu itu. Gangguan yang lebih pendek tidak pernah menghasilkan event `door_open` atau `door_closed` dan tidak memicu pelepasan atau pindah tahap. Gangguan 0,31 dan 0,62 detik di atas hilang pada 500 ms.
- Pulse pintu terbuka 4,7 detik tetap dilaporkan: terbuka dilaporkan sekitar 0,5 sampai 0,7 detik setelah pintu benar-benar terbuka (waktu filter ditambah paling banyak satu `POLL_MS`), lalu tertutup setelah dibaca tertutup selama 500 ms.
- Bacaan pertama setelah menyambung diterima **langsung** (tanpa filter), supaya status langsung diketahui.
- Dengan 0 perilakunya sama seperti sebelum filter ada.
- Halaman Sistem (Uji PLC, Baca pintu) tetap menampilkan bit mentah.
- Pilih nilai sedikit di atas pantulan terpanjang yang pernah terlihat, tetapi jauh di bawah lama pintu benar-benar terbuka (sekitar 5 detik). Kalau pantulan lebih dari 500 ms masih lolos, naikkan, misalnya 1000.

**Koneksi yang putus (status "tidak diketahui").** PLC pernah menutup koneksi S7 sendiri (log aplikasi 17:59:02 `the PLC closed the S7 connection`, kembali online 5 detik kemudian). Saat itu semua pintu menjadi "tidak diketahui". Dulu, begitu kembali, semua loker menulis event palsu karena transisi tidak diketahui ke nilai dihitung sebagai perubahan. Sekarang loker-nx menyimpan **keadaan stabil terakhir yang diketahui** (`lockers.last_door`) dan membandingkan bacaan stabil pertama setelah pulih dengan itu:

| Keadaan | Hasil |
|---|---|
| Koneksi putus, pintu tidak berubah | tidak ada event pintu (hanya `plc_offline`) |
| Pintu dibuka saat putus | satu event `door_open` |
| Terbuka sebelum putus, tertutup sesudahnya | satu event `door_closed`; tahap loker pindah tepat satu kali |
| Loker belum pernah terbaca | belum ada keadaan terakhir: event dicatat, tahap tidak pindah |

Pelepasan atau pindah tahap hanya terjadi untuk perubahan nyata terbuka lalu tertutup dari keadaan terakhir yang diketahui, juga melewati koneksi yang putus, tidak pernah dari "tidak diketahui".

**Latensi PLC ke browser.** Perubahan pintu yang diterima (setelah filter) didorong dari PLC runtime ke aliran SSE `/api/events` langsung di proses yang sama (tanpa menunggu poll database aliran; poll 500 ms tetap sebagai cadangan). Diukur dengan server S7 tiruan lewat TCP sungguhan, poll 200 ms, filter 0: median sekitar 0,1 detik, maksimum sekitar 0,22 detik dalam 50 perubahan (`apps/web/lib/server/plc-sse-latency.test.ts`). Total yang dilihat pengguna = waktu filter + angka itu. Belum diukur terhadap CPU sungguhan.

### 5.1 Sinyal umpan balik tambahan (opsional, nonaktif secara bawaan)

Programmer PLC boleh menambah sinyal umpan balik lain **tanpa perubahan kode di loker-nx**: admin cukup mendaftarkannya di halaman Sistem (tab Koneksi PLC, bagian Sinyal tambahan). Selama daftar kosong, tidak ada yang berubah: loker-nx tetap hanya membaca `MB20` dan `MB21`.

**Aturan umum**

- Hanya **baca**. loker-nx tidak pernah menulis ke alamat sinyal ini.
- Alamat berupa bit Merker `M<byte>.<bit>` (bit 0 sampai 7). Maksimal 16 sinyal.
- Jangan memakai byte perintah (`MB10`, `MB11`) dan jangan memakai bit 0 sampai 5 dari `MB20` dan `MB21`. Bit 6 dan 7 kedua byte itu boleh dipakai. Alamat tiap sinyal harus unik dan tidak tumpang tindih.
- Semua byte tambahan dibaca dalam **request baca yang sama** dengan `MB20` dan `MB21` (byte yang sama hanya dibaca sekali), tiap `POLL_MS`.
- **Scope**: `global` = 1 bit. `locker` = 6 bit berurutan mulai dari bit yang diberikan, bit pertama = loker 1 sampai bit keenam = loker 6 (seperti `M20.x`). Mulai bit harus 0, 1, atau 2 supaya enam bit muat dalam satu byte.
- **Polaritas** (`activeHigh`): `true` = 1 berarti aktif, `false` = 0 berarti aktif.
- Pengaturan tersimpan di database dan menimpa variabel lingkungan: `S7_EXTRA_SIGNALS` (daftar JSON: `key`, `label`, `address`, `scope`, `kind`, `activeHigh`), `S7_HEARTBEAT_TIMEOUT_S` (bawaan 5, rentang 2 sampai 60), `S7_DONE_TIMEOUT_MS` (bawaan 3000, rentang 200 sampai 30000).

**Jenis (kind)**

| Kind | Scope | Perilaku di loker-nx |
|---|---|---|
| `info` | global atau locker | Hanya ditampilkan (nilai dan waktu perubahan terakhir) di halaman Sistem |
| `fault` | global atau locker | Ditampilkan sebagai status alarm. Setiap perubahan (naik dan turun) dicatat **sekali** sebagai event `fault` (dengan loker bila scope locker). Belum ada email khusus untuk fault: email peringatan yang ada hanya untuk PLC offline |
| `heartbeat` | global, maksimal satu | PLC membalik bit ini terus-menerus (mis. tiap 500 ms). Bila tidak berubah selama `S7_HEARTBEAT_TIMEOUT_S`, loker-nx menandai PLC **"CPU not running / no heartbeat"** (offline, perintah ditolak, email peringatan offline yang ada ikut berjalan) dan pulih sendiri begitu bit berubah lagi. Polaritas tidak berpengaruh. Ini yang membuat CPU STOP terdeteksi |
| `done` | locker, maksimal satu | Konfirmasi perintah per loker. Bila dipasang, perintah buka menunggu sampai `done` loker itu **menjadi aktif setelah perintah dikirim** (tepi naik), paling lama `S7_DONE_TIMEOUT_MS`, lalu mengembalikan error jelas bila tidak datang. Bit yang sudah aktif sebelum perintah tidak dihitung, jadi PLC harus menurunkannya sebelum perintah berikutnya. Tanpa sinyal `done`, perilaku sama persis seperti sekarang |

**Yang harus diberikan programmer PLC untuk tiap sinyal**

1. **Alamat** Merker (`M<byte>.<bit>`; untuk scope locker bit awal loker 1).
2. **Polaritas**: 1 = aktif atau 0 = aktif.
3. **Kind**: info, fault, heartbeat, atau done, dan arti singkatnya untuk label di layar.
4. Untuk `heartbeat`: periode pembalikan (harus jauh di bawah `S7_HEARTBEAT_TIMEOUT_S`, misalnya 500 ms untuk timeout 5 detik). Untuk `done`: bit tetap aktif minimal 1 detik setelah perintah dan diturunkan sebelum perintah berikutnya. Untuk `fault`: bit bertahan selama kondisi alarm ada.

Probe: `pnpm s7:probe -- --host IP --extra-byte 22 --extra-byte 23` ikut membaca byte tambahan (hanya baca, bisa diulang).

## 6. LED

LED (`%Q1.x`) sepenuhnya diurus PLC. loker-nx tidak menulisnya. Di program contoh LED menyala selama loker terisi (`M21.x` = 1). Di PLC asli (2026-12-22) LED menyala begitu pintu dibuka dan tetap menyala sampai loker dilepas; lampu menyala berarti ada yang memakai.

## 7. Start-up dan pemulihan

- Saat loker-nx start atau menyambung ulang: semua 12 bit perintah ditulis 0, lalu membaca `MB20` dan `MB21`.
- Saat PLC menyala: `M20.x` dan `M21.x` diisi keadaan nyata. `M21.x` harus Retain.
- Saat loker-nx berhenti dengan rapi: 12 bit perintah ditulis 0 sekali lagi (dalam 1,5 detik), pulse yang sedang berjalan diakhiri saat itu juga.

## 8. Pengaturan TIA Portal yang WAJIB (mudah terlewat)

Tanpa butir 1 loker-nx tidak bisa membaca atau menulis Merker.

| No | Di mana | Pengaturan | Akibat bila terlewat |
|---|---|---|---|
| 1 | CPU > Properties > General > **Protection & Security > Connection mechanisms** | Centang **"Permit access with PUT/GET communication from remote partner"** | Koneksi berhasil tetapi setiap baca/tulis ditolak ("access denied", kode 0x03); halaman Sistem menampilkan error `S7 read of MB20, MB21 failed: bad quality (MB20: access denied (0x03) ...)` |
| 2 | CPU > Properties > **Protection & Security > Access level** | Untuk uji bangku pakai **"Full access (no protection)"** supaya penyebab lain tersingkir. Untuk lokasi, pilih tingkat yang lebih ketat hanya setelah terbukti di CPU itu bahwa PUT/GET tetap berjalan (perilaku tiap tingkat proteksi belum diuji di proyek ini). Di TIA Portal V17 ke atas dengan firmware baru ada juga pengaturan komunikasi PG/PC dan HMI yang aman (TLS); bila koneksi ditolak, periksa itu juga, karena S7comm klasik tidak memakai TLS | Koneksi atau akses ditolak (kode 0x03 yang sama) |
| 3 | Program | Alamat Merker `%M10` sampai `%M11` dan `%M20` sampai `%M21` tidak dipakai untuk hal lain, dan tidak ditimpa oleh logika lain | Perintah atau umpan balik rusak |
| 4 | Program | `M21.x` bersifat **Retain** (Properties CPU > Retentive memory: cukup byte Merker itu, atau Retain di instance DB program contoh) | Setelah mati listrik umpan balik terisi hilang dan lampu tidak sesuai database (loker-nx tetap memilih bit dari niat, bukan dari bit ini) |
| 5 | Jaringan | IP PLC satu subnet dengan NIC PC loker-nx yang menghadap PLC (misalnya 192.168.20.0/24), tanpa router di antaranya | Timeout connect |
| 6 | Firewall PC loker-nx | Koneksi keluar TCP 102 ke IP PLC diizinkan (bawaan Windows mengizinkan koneksi keluar). Tidak ada aturan masuk yang dibutuhkan | Timeout connect |
| 7 | Download | Setelah mengubah butir 1, **download hardware configuration** (bukan hanya software) ke CPU | Pengaturan belum berlaku di CPU |

"Optimized block access" **tidak relevan** untuk protokol ini, karena tidak ada data block yang dibaca atau ditulis loker-nx.

Catatan firmware S7-1200: PUT/GET pada S7-1200 didukung sejak firmware V4.0 dan wajib diizinkan secara eksplisit (butir 1). Rack selalu 0, slot 1 (S7-1500 juga slot 1; CPU S7-300 lama memakai slot 2, tidak dipakai di proyek ini).

## 9. Program SCL

**Kode siap impor ada di `docs/plc/loker-plc.scl`** (`FB_Locker`, `FB_LokerLogic`, instance DB `iDB_LokerLogic`) dan **isi OB1 di `docs/plc/OB1-main.scl`**, yang menghubungkan `%I0.x`, `%Q0.x`, `%Q1.x`, `%M10.x`, `%M11.x`, `%M20.x`, `%M21.x` dengan alamat absolut peta di bagian 3, dengan `InvertDoor := TRUE` (program contoh menulis 1 = terbuka; PLC asli menulis 1 = tertutup, lihat bagian 3). Petunjuk impor dan uji di `docs/plc/README.md`.

**Kode itu BELUM PERNAH dikompilasi di TIA Portal** dan belum pernah dijalankan di CPU atau PLCSIM (ditulis tanpa akses ke TIA Portal). Yang pernah dijalankan hanya port JavaScript dari logikanya di test otomatis loker-nx. Programmer menyesuaikan nama dan tipe, dan melaporkan setiap pesan compiler apa adanya.

Logika satu loker (cuplikan dari `FB_Locker`):

```scl
#storeEdge(CLK := #CmdStore);
#takeEdge(CLK := #CmdTake);
#pulse(IN := #pulsing, PT := T#2s);
IF #pulsing THEN
   IF #pulse.Q THEN #pulsing := FALSE; END_IF;
ELSIF #storeEdge.Q THEN
   #pulsing := TRUE;  #occupiedLatch := TRUE;
ELSIF #takeEdge.Q THEN
   #pulsing := TRUE;  #occupiedLatch := FALSE;
END_IF;
#Solenoid := #pulsing;
#DoorOpen := #DoorSwitch XOR #InvertDoor;
```

## 10. Keamanan

**PUT/GET tidak punya autentikasi dan tidak dienkripsi.** Siapa pun yang bisa menjangkau port 102 PLC dapat membaca dan menulis Merker (dan area memori lain yang diizinkan PUT/GET). Artinya siapa pun di jaringan itu bisa memicu perintah buka.

- **Isolasi jaringan PLC.** PLC berada di switch atau VLAN sendiri bersama PC loker-nx saja. Wi-Fi pengguna, jaringan kantor, dan HMI pengguna tidak boleh bisa menjangkau IP PLC.
- **Hanya PC loker-nx yang boleh menjangkau port 102.** Bila switch atau firewall mendukung ACL, izinkan TCP 102 ke PLC hanya dari IP PC loker-nx.
- **Jangan pernah mengekspos port 102 ke internet**, baik lewat port forward, NAT, maupun VPN yang terbuka untuk umum.
- Lindungi project TIA Portal dengan password (access level) supaya program tidak bisa diunduh ulang oleh orang lain. Jangan menganggap access level melindungi Merker dari PUT/GET: begitu PUT/GET diizinkan, isolasi jaringan adalah kontrol utama.
- Di sisi PC, loker-nx hanya membuat koneksi keluar ke PLC; tidak ada port PLC yang dibuka di PC.

## 11. Uji bangku

Wireshark: tangkap di PC loker-nx (NIC ke PLC) atau di port mirror switch, filter `s7comm` (atau `tcp.port == 102`). Frame yang diharapkan:

| Frame | Isi yang diperiksa |
|---|---|
| Saat connect | `COTP` Connection Request lalu Connection Confirm (TSAP tujuan `01 01` = rack 0 slot 1), lalu S7 "Setup communication" (Job dan Ack_Data, PDU 240 pada S7-1200) |
| Tepat setelah connect | S7 Job "Write Var" dengan 12 item bit di area Merker (`M10.0`..`M10.5`, `M11.0`..`M11.5`), semuanya 0, return code `Success (0xff)` |
| Tiap siklus (sekitar 200 ms) | S7 Job "Read Var", 1 item: area `Flags (M)` (0x83), address byte 20, length 2 byte. Ack_Data: return code `Success (0xff)`, 2 byte data = `MB20` lalu `MB21` |
| Saat perintah | "Write Var" 1 item bit, area `Flags (M)`, mis. `M10.1`, nilai 1; sekitar 500 ms kemudian item yang sama bernilai 0 |
| Gagal | return code `Object access not allowed (0x03)` = PUT/GET belum diizinkan atau proteksi CPU. `Address out of range (0x05)` = alamat Merker di luar memori CPU. `Object does not exist (0x0a)` = area tidak ada |

Langkah uji:

1. Service `loker-web` di PC loker-nx berjalan dengan `DRIVER=s7`, `S7_HOST` = IP PLC (di halaman Sistem, tab Koneksi PLC).
2. Nyalakan PLC (RUN). Halaman Sistem menampilkan PLC online, byte Merker `Store MB10, Take MB11, Door MB20, Occupied MB21, pulse 500 ms`, dan pertukaran terakhir yang terus maju. Kalau offline, baca error terakhir (bagian 12).
3. Watch table di TIA Portal pada `%MB10`, `%MB11`, `%MB20`, `%MB21` (format biner).
4. Uji fungsi lewat tab Uji PLC di halaman Sistem (Uji per slot: Baca pintu, Buka pintu):

| Uji | Hasil yang diharapkan |
|---|---|
| Buka pintu slot 0 | `M10.0` = 1 sekitar 500 ms lalu 0 (niat `open` selalu bit simpan, berapa pun `M21.0`); Q0.0 menyala 2 detik |
| Lepas dari admin (niat `take`) | `M11.0` = 1 sekitar 500 ms lalu 0; yang diharapkan: latch `M21.0` dan LED terhapus (belum terverifikasi) |
| Ulangi untuk slot 1 sampai 5 | Q0.1 sampai Q0.5 menyala, masing-masing 2 detik |
| Dua permintaan bersamaan (slot berbeda) | Bit perintah masing-masing naik dan turun tanpa menimpa bit lain di byte yang sama |
| Tekan dan lepas limit switch I0.0 | Baca pintu slot 0: ON (terbuka) saat input 0, OFF (tertutup) saat input 1. Ulangi I0.1 sampai I0.5 |
| Hentikan service `loker-web` saat pulse berjalan | Semua bit di `MB10` dan `MB11` kembali 0 |
| Cabut kabel jaringan PLC lalu pasang lagi | Halaman Sistem offline lalu pulih tanpa restart; setelah pulih semua bit perintah 0 |
| Matikan PUT/GET di CPU, download | Halaman Sistem offline dengan error `bad quality` / `access denied (0x03)`. Nyalakan lagi: pulih |

## 12. Membaca error di halaman Sistem

| Error terakhir | Kemungkinan penyebab |
|---|---|
| `S7 connect to ... failed: connect ECONNREFUSED` | IP benar tetapi port 102 menolak (bukan CPU Siemens, atau perangkat lain di IP itu) |
| `S7 connect to ... timed out` / `EHOSTUNREACH` | IP salah, kabel, subnet berbeda, atau firewall |
| `S7 connect ... failed: Error - TCP connected, ISO didn't` | Rack/slot salah, atau CPU menolak koneksi (protection level) |
| `S7 read of MB20, MB21 failed: bad quality (MB20: <hint> (0x..))` | Lihat bagian 12.1: kode return S7 menentukan penyebabnya |
| `S7 write of M10.3 failed: ...` | Menulis bit perintah gagal (PUT/GET, koneksi). Bit ditulis 0 pada koneksi berikutnya |
| `command bit M10.3 could NOT be cleared after 3 attempts ...` | **Serius**: bit perintah mungkin tertinggal 1 di PLC. Periksa koneksi dan `%M10.3` di watch table; loker-nx mencoba lagi tiap pertukaran dan menolak perintah baru untuk loker itu sampai berhasil |
| `the PLC closed the S7 connection` | CPU memutus koneksi (download, restart, kabel) |

### 12.1 Probe S7 dan arti kode `bad quality`

Kalau halaman Sistem menampilkan `bad quality`, jalankan probe dari PC yang satu jaringan dengan PLC. Probe hanya membaca (tidak pernah menulis ke PLC), tidak butuh hak admin, dan tidak memakai database loker-nx:

```
pnpm s7:probe -- --host 192.168.0.1
```

Hanya `--host` yang wajib. Nilai bawaan: `--rack 0 --slot 1 --port 102 --store 10 --take 11 --door 20 --occupied 21 --timeout 3000`. Probe mencetak item yang dibaca (`MB10, MB11, MB20, MB21`), lalu satu baris `OK` (dengan nilai desimal, hex, dan biner) atau `FAIL` (dengan petunjuk) per item. Exit code 0 kalau keempat item terbaca, 1 kalau ada yang gagal.

Kode di dalam kurung adalah S7 return code dari CPU:

| Hint | Artinya | Tindakan |
|---|---|---|
| `access denied (0x03)` | CPU menolak akses ke Merker | Izinkan PUT/GET di properti CPU dan download hardware configuration; periksa juga protection level (bagian 8) |
| `address out of range (0x05)` | CPU tidak punya memori Merker di byte itu | Periksa nomor byte (`--store`, `--take`, `--door`, `--occupied`) |
| `object does not exist (0x0A)` | Area atau alamat tidak ada di CPU | Periksa alamat dan jenis CPU |

Kode lain (`0x06`, `0x07`) berarti tipe data tidak cocok dengan alamat. Teks yang sama muncul di Error terakhir halaman Sistem. **Perilaku CPU S7-1200 asli belum diuji dengan probe ini**; pemetaan kode diuji terhadap CPU tiruan di test.

## 13. Yang perlu dikonfirmasi programmer PLC

1. **Arti `M21.x` (terisi)**: di PLC asli bit ini terkunci tiap pintu dibuka (juga dengan tangan) sampai loker dilepas. Apakah `M11.x` yang menghapusnya? loker-nx tidak lagi memilih simpan atau ambil dari bit ini.
2. **LED**: menyala selama loker terisi (asumsi di program contoh). Benarkah?
3. **Lama pulse solenoid** (program contoh: 2 detik) dan apakah catu daya sanggup menyalakan beberapa solenoid sekaligus.
4. **Waktu scan OB1**: harus jauh di bawah 500 ms (bagian 4).
5. **Retain**: `M21.x` bertahan setelah mati listrik (bagian 8, butir 4).
6. **Model CPU dan versi firmware**, dan versi TIA Portal. Menentukan letak pengaturan di bagian 8.
7. **IP PLC** dan subnet jaringan PLC, supaya PC loker-nx diberi IP di subnet yang sama.
8. Apakah PUT/GET boleh dinyalakan menurut kebijakan keamanan lokasi (bagian 10). Bila tidak boleh, transport ini tidak bisa dipakai.
9. **Penerimaan PLC**: `M21.x`/LED boleh berubah pada buka-tutup pintu manual; aplikasi menganggap database sebagai kebenaran dan `M21.x` hanya sebagai umpan balik.

## 14. Yang belum diverifikasi

- Pada CPU S7-1200 sungguhan baru pembacaan byte Merker yang terbukti (bagian 5, hanya baca). Penulisan bit Merker (pulse perintah) hanya diuji terhadap server S7 tiruan di repo (dengan client nodes7 asli).
- Perilaku nodes7 pada CPU asli (penggabungan `MB20`+`MB21`, penulisan bit tanpa merusak bit lain di byte yang sama) diasumsikan dari kode sumber nodes7 dan CPU tiruan.
- Program SCL belum pernah dikompilasi di TIA Portal.
- Arti `M21.x` dan LED (bagian 13) adalah asumsi.
- Polaritas pintu (0 = terbuka) terbukti dari dua pembacaan diam dengan semua pintu tertutup dan dari satu bacaan lama dengan tiga pintu terbuka. Belum ada pembacaan baru dengan pintu terbuka setelah perubahan ini; loker-nx sebelum ini menafsirkan kebalikannya.
- `QB1 = 00000010` (Q1.1 aktif) pada pembacaan yang sama padahal lampu 4 menyala dan `M21.3` = 1: hubungan `Q1.x` dan lampu fisik belum dipahami. loker-nx hanya memakai `M21.x` untuk lampu, tidak pernah `Q`.
- Reaksi PLC asli terhadap pulse `M10.x` dan `M11.x` dari loker-nx belum diuji. Terutama: apakah `M11.x` menghapus latch `M21.x` dan LED, dan apakah `M10.x` (niat `open`) tidak menghapusnya.
- Filter pintu dan penanganan "tidak diketahui" (bagian 5.2) diuji terhadap server S7 tiruan dan jam tiruan; angka pantulan dan siklus 5 detik adalah pengamatan PLC asli, tetapi filter itu sendiri belum dijalankan terhadap PLC asli.
- Sinyal tambahan (bagian 5.1) hanya diuji terhadap server S7 tiruan; alamat dan arti sinyal nyata belum ada sampai programmer PLC menentukannya.

## 15. Riwayat revisi

| Versi | Tanggal | Perubahan |
|---|---|---|
| S7 v1 | 2026-12-20 | Transport S7 (PUT/GET) menggantikan Modbus TCP. Isi `Cmd`/`Fb` di `dbLoker`, handshake, dan heartbeat dipertahankan dari peta Modbus lama |
| S7 v2 | 2026-12-21 | Bit Merker menggantikan data block: perintah simpan dan ambil (`M10.x`, `M11.x`, pulse 500 ms dari loker-nx), umpan balik pintu dan terisi (`M20.x`, `M21.x`). Handshake `OPEN_REQ`/`OPEN_ACK`, heartbeat `SYS_HB`/`PLC_HB`, dan `IN_USE` dihapus. Alasan: DB1 optimized membuat baca `bad quality`; Merker tidak butuh DB |
| S7 v2 + sinyal tambahan | 2026-12-21 | Bagian 5.1: sinyal umpan balik tambahan opsional (info, fault, heartbeat, done), nonaktif secara bawaan, tanpa mengubah alamat yang ada |
| S7 v2 + polaritas pintu | 2026-12-22 | `M20.x`: 0 = terbuka, 1 = tertutup (bukti pembacaan PLC asli), setelan `S7_DOOR_OPEN_LEVEL`, migrasi `door` dan `last_door` |
| S7 v2 + filter pintu | 2026-12-22 | Bagian 5.2: `S7_DOOR_BYTE` disaring `S7_DOOR_DEBOUNCE_MS`, keadaan terakhir yang diketahui menggantikan event palsu setelah koneksi putus, dorongan langsung ke SSE |
