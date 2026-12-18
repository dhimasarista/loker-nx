# Spesifikasi program PLC Siemens untuk loker-nx

Dokumen ini untuk programmer PLC. Isinya alamat Modbus, perilaku program PLC, dan langkah uji di meja (bench) untuk lokasi dengan 6 loker dan PLC Siemens S7-1200 atau S7-1500 (TIA Portal).

## Tujuan

PC loker-nx menyimpan data penyewaan dan perintah buka. PLC menggerakkan solenoid, membaca limit switch pintu, dan menyalakan LED tiap loker. Keduanya bertukar data lewat Modbus TCP:

- PLC membaca permintaan buka dari loker-nx, memicu solenoid, lalu memberi ack.
- PLC menulis status pintu (limit switch) ke loker-nx.
- PLC membaca status "terpakai" tiap loker dari loker-nx dan menyalinnya ke LED.

## Koneksi

| Hal | Nilai |
|---|---|
| Peran | loker-nx = Modbus TCP server. PLC = client, memakai instruksi `MB_CLIENT` |
| Alamat server | IP statis PC loker-nx di jaringan PLC (contoh `192.168.20.10`, nilai sebenarnya dari tim IT lokasi) |
| Port | TCP 502 |
| Unit id | loker-nx menjawab unit id 1 dan 255. Unit id lain tidak dijawab sama sekali (PLC akan melihat timeout) |
| Persetujuan | Koneksi pertama dari IP PLC harus disetujui admin di halaman **Sistem**, kartu **Permintaan koneksi PLC**. Sebelum disetujui, loker-nx tidak menjawab request apa pun dan PLC melihat timeout |
| Watchdog | PLC dianggap online selama ada request valid dalam 10 detik terakhir. Polling tiap 200 sampai 500 ms sudah cukup menjaga status online |

Kalau PLC ternyata mengirim unit id selain 1 dan 255 (misalnya 0), admin loker-nx bisa mengisi `MODBUS_SERVER_UNIT_ANY=true` atau `MODBUS_UNIT_ID` sesuai nilai PLC. Unit id yang terlihat dari PLC tercatat di halaman Sistem saat menunggu persetujuan.

## Peta I/O PLC

Dari daftar I/O programmer PLC:

| Loker | Limit switch pintu | Solenoid | LED |
|---|---|---|---|
| A01 | I0.0 | Q0.0 | Q0.6 |
| A02 | I0.1 | Q0.1 | Q0.7 |
| A03 | I0.2 | Q0.2 | Q1.0 |
| A04 | I0.3 | Q0.3 | Q1.1 |
| A05 | I0.4 | Q0.4 | Q8.0 |
| A06 | I0.5 | Q0.5 | Q8.1 |

I0.6 ("ls non7") belum dipakai loker-nx.

## Tabel alamat Modbus

Semua alamat di tabel ini adalah alamat protokol Modbus, yaitu angka yang benar-benar terkirim di frame, mulai dari 0. Semua data bertipe coil (bit).

| Loker | Coil unlock | Coil pintu | Coil LED |
|---|---|---|---|
| A01 | 0 | 1000 | 2000 |
| A02 | 1 | 1001 | 2001 |
| A03 | 2 | 1002 | 2002 |
| A04 | 3 | 1003 | 2003 |
| A05 | 4 | 1004 | 2004 |
| A06 | 5 | 1005 | 2005 |

| Kelompok | Siapa menulis | PLC memakai | Arti nilai |
|---|---|---|---|
| Coil unlock 0 sampai 5 | loker-nx menulis 1, PLC menulis 0 (ack) | Baca FC01, ack dengan FC05 atau FC15 | 1 = ada permintaan buka. PLC menulis 0 setelah solenoid dipicu |
| Coil pintu 1000 sampai 1005 | PLC | Tulis FC05 atau FC15 | 1 = pintu TERBUKA, 0 = pintu tertutup |
| Coil LED 2000 sampai 2005 | loker-nx | Baca FC01 | 1 = loker sedang dipakai (disewa), 0 = kosong atau nonaktif |

Catatan:
- PLC menulis 1 ke coil unlock diabaikan. Hanya loker-nx yang membuat permintaan buka.
- PLC menulis ke coil LED diabaikan. Nilainya selalu milik loker-nx.
- Alamat di luar tabel dibaca 0. Tulisan ke sana diterima tanpa exception dan tidak berpengaruh.
- Status pintu juga bisa dibaca balik dengan FC02 atau FC04 di alamat 1000 sampai 1005, hanya untuk diagnosa.
- Coil 0..5 dan 1000..1005 sudah dipakai sejak awal. Coil LED 2000..2005 baru, offsetnya bisa diubah dengan `MODBUS_SERVER_LED_OFFSET` di loker-nx (0 = LED tidak dipakai).

## Perilaku program PLC

### Permintaan buka (solenoid)

1. Baca coil unlock 0 sampai 5 dengan FC01 setiap 200 sampai 500 ms (satu request, panjang 6).
2. Untuk tiap loker, deteksi perubahan 0 ke 1 (rising edge) pada bit yang dibaca. Satu edge = satu pulse.
3. Saat edge terdeteksi, nyalakan solenoid loker itu dengan pulse tetap 1 sampai 3 detik (misalnya timer TP). Lama pulse sepenuhnya diatur PLC, loker-nx tidak mengirim waktu.
4. Lalu tulis 0 ke coil unlock loker itu saja sebagai ack (FC05, atau FC15 dengan panjang 1). Ack boleh dikirim begitu pulse dimulai. Jangan menunggu lebih dari beberapa detik: perintah di loker-nx kedaluwarsa 15 detik setelah dibuat, dan coil dihapus loker-nx sendiri bila ack tidak datang.
5. Jangan menulis 0 ke blok coil unlock sekaligus (misalnya FC15 panjang 6). Tulisan seperti itu ikut meng-ack loker lain yang baru diminta dan belum diproses, sehingga perintahnya tercatat selesai padahal solenoid tidak menyala.
6. Bila tulisan ack gagal, ulangi tulisan ack. Jangan memicu solenoid lagi selama bit masih 1 dari permintaan yang sama.

### Status pintu (limit switch)

1. Tulis status keenam limit switch ke coil 1000 sampai 1005, nilai 1 = pintu terbuka. Satu FC15 dengan panjang 6 sudah cukup.
2. Tulis setiap siklus polling, atau saat berubah ditambah berkala (misalnya tiap 5 detik). loker-nx melupakan status pintu bila PLC hilang lebih dari 10 detik, dan setelah loker-nx restart. Tulisan berkala mengisinya lagi.
3. Bila kontak limit switch tertutup saat pintu tertutup (bernilai 1 saat pintu tertutup), balik nilainya di PLC sebelum ditulis. Lihat Pertanyaan terbuka.

### LED terpakai

1. Baca coil LED 2000 sampai 2005 dengan FC01 (satu request, panjang 6) di siklus yang sama dengan pembacaan coil unlock.
2. Salin bit ke output: coil 2000 ke Q0.6, 2001 ke Q0.7, 2002 ke Q1.0, 2003 ke Q1.1, 2004 ke Q8.0, 2005 ke Q8.1.
3. loker-nx memperbarui nilai LED paling lambat sekitar 200 ms setelah penyewaan berubah (sewa baru, dilepas, kedaluwarsa, loker dinonaktifkan).
4. Perilaku LED saat koneksi ke loker-nx putus (tahan nilai terakhir atau matikan semua) diputuskan bersama pemilik lokasi. Usulan: matikan LED bila `MB_CLIENT` terus error lebih dari 10 detik.

### Watchdog

Setiap request valid (baca atau tulis) dari IP yang sudah disetujui menjaga PLC tetap online di loker-nx. Tanpa request selama 10 detik, loker-nx menandai PLC offline, tombol Buka ditolak, dan admin mendapat email bila SMTP aktif. Dengan siklus di atas (baca unlock, baca LED, tulis pintu, tiap 200 sampai 500 ms) syarat ini selalu terpenuhi.

## Daftar periksa MB_CLIENT di TIA Portal

1. **Blok data**: buat global DB dengan **Optimized block access dimatikan** (non-optimised). Isi dengan array Bool, misalnya `Unlock : Array[0..7] of Bool`, `Door : Array[0..7] of Bool`, `Led : Array[0..7] of Bool`, `Ack : Array[0..7] of Bool`. `MB_DATA_PTR` menunjuk ke array ini, contoh `P#DB10.DBX0.0 BOOL 6`.
2. **CONNECT**: variabel bertipe `TCON_IP_v4`:
   - `InterfaceId`: hardware identifier interface PROFINET CPU (lihat System constants, biasanya 64).
   - `ID`: connection ID yang unik di CPU, misalnya 1. Semua instance `MB_CLIENT` yang memakai koneksi ini memakai ID yang sama.
   - `ConnectionType`: 16#0B (TCP).
   - `ActiveEstablished`: TRUE (PLC yang membuka koneksi).
   - `RemoteAddress`: IP PC loker-nx, contoh 192.168.20.10.
   - `RemotePort`: 502.
   - `LocalPort`: 0.
3. **Panggil setiap siklus**: `MB_CLIENT` harus dipanggil di setiap siklus OB (misalnya OB1 atau cyclic interrupt), termasuk saat tidak ada request. Tanpa itu koneksi dan status tidak diproses.
4. **Satu job pada satu waktu**: satu instance `MB_CLIENT` hanya menjalankan satu request. Urutkan job dengan state machine (baca unlock, baca LED, tulis pintu, tulis ack bila ada). Bila memakai beberapa instance dengan ID koneksi yang sama, pastikan hanya satu yang REQ aktif pada satu waktu.
5. **Parameter per job**:
   - `MB_MODE`: 0 = baca, 1 = tulis (mode klasik). Versi `MB_CLIENT` yang lebih baru juga punya mode 101 sampai 116 yang memilih function code langsung dan memakai alamat protokol apa adanya. Pilih satu cara dan verifikasi dengan Wireshark.
   - `MB_DATA_ADDR`: alamat awal. Lihat Peringatan di bawah.
   - `MB_DATA_LEN`: 6 untuk blok unlock, pintu, dan LED. 1 untuk ack per loker.
   - `MB_DATA_PTR`: array Bool yang sesuai di DB non-optimised.
6. **REQ**: naikkan REQ untuk memulai job dan tahan sampai `DONE` atau `ERROR`, lalu turunkan. Jangan ubah `MB_MODE`, `MB_DATA_ADDR`, `MB_DATA_LEN`, atau `MB_DATA_PTR` selama `BUSY` = TRUE.
7. **DONE, BUSY, ERROR, STATUS**: `DONE` hanya TRUE satu siklus, jadi tangkap saat itu juga. Saat `ERROR` = TRUE, simpan `STATUS` (16#7xxx = proses berjalan, 16#8xxx = error, arti tiap kode ada di help TIA Portal) dan lanjut ke job berikutnya. Timeout terus menerus biasanya berarti IP belum disetujui di halaman Sistem, unit id tidak dijawab, atau IP dan port salah.
8. **Unit id**: pada banyak versi, unit id diambil dari variabel statis `MB_UNIT_ID` di instance DB `MB_CLIENT` (default sering 255). loker-nx menerima 1 dan 255. Pastikan nilainya terlihat benar di Wireshark.

### Peringatan: konvensi offset MB_DATA_ADDR

Sumber dokumentasi dan contoh tidak seragam soal `MB_DATA_ADDR`. Pada mode klasik, tabel Siemens memetakan coil ke `MB_DATA_ADDR` 1 sampai 9999, sehingga alamat protokol = `MB_DATA_ADDR` dikurangi 1. Pada mode 101 sampai 116, `MB_DATA_ADDR` dikirim apa adanya (mulai dari 0). Contoh di internet ada yang memakai salah satu, dan versi firmware ikut berpengaruh.

| Data | Alamat protokol yang harus terkirim | `MB_DATA_ADDR` bila mode klasik (perkiraan) |
|---|---|---|
| Unlock A01..A06 | 0..5 | 1..6 |
| Pintu A01..A06 | 1000..1005 | 1001..1006 |
| LED A01..A06 | 2000..2005 | 2001..2006 |

Kolom kanan belum diverifikasi pada PLC sungguhan. Wajib dicek di bench dengan Wireshark (filter `mbtcp`) pada PC loker-nx atau port mirror switch:
- Frame baca unlock untuk loker A01 harus membawa alamat protokol **0**.
- Frame tulis pintu untuk loker A01 harus membawa alamat protokol **1000**.
- Frame baca LED untuk loker A01 harus membawa alamat protokol **2000**.

Bila alamatnya bergeser satu, perbaiki `MB_DATA_ADDR` di PLC, bukan peta di loker-nx.

## Pertanyaan terbuka untuk programmer PLC

1. **Polaritas limit switch**: saat pintu tertutup, apakah kontak tertutup (I0.x = 1) atau terbuka (I0.x = 0)? loker-nx mengharapkan coil pintu bernilai 1 = pintu terbuka. Bila input bernilai 1 saat pintu tertutup, PLC membalik nilainya.
2. **I0.6 "ls non7"**: input ini untuk apa? Sekarang tidak dipakai loker-nx.
3. **Q8.0 dan Q8.1**: apakah ini modul ekspansi (signal module) terpisah? Bila ya, pastikan modul terpasang dan alamatnya sesuai di konfigurasi hardware.
4. **Lama pulse solenoid**: berapa detik yang aman untuk solenoid yang dipakai (1 sampai 3 detik)? Nilai ini tinggal di program PLC.
5. **Unit id**: berapa unit id yang benar-benar dikirim `MB_CLIENT` (lihat Wireshark atau halaman Sistem)?
6. **LED saat koneksi putus**: tahan nilai terakhir atau matikan?

## Daftar periksa uji di bench

1. Pastikan PC loker-nx menjalankan gateway dengan `DRIVER=modbus-server` dan IP statisnya sesuai `RemoteAddress` di PLC. Port 502 terbuka di firewall untuk IP PLC.
2. Nyalakan PLC. Di halaman **Sistem**, kartu **Permintaan koneksi PLC**, IP PLC muncul di Menunggu persetujuan beserta unit id. Tekan **Setujui**.
3. Kartu **Koneksi PLC** harus menampilkan PLC online dan Client PLC berisi IP PLC dalam beberapa detik.
4. Jalankan Wireshark dan cek alamat protokol sesuai Peringatan di atas (0, 1000, 2000 untuk A01).
5. Di **Alat uji I/O**, Pulse coil 0. Solenoid Q0.0 harus menyala sesuai pulse PLC, dan coil kembali 0 karena ack PLC. Ulangi untuk coil 1 sampai 5 dan cocokkan dengan Q0.1 sampai Q0.5.
6. Tekan dan lepas limit switch I0.0. Status pintu A01 di dashboard atau di Baca input (alamat 0, mode server) harus berubah antara terbuka dan tertutup. Pastikan terbuka benar-benar berarti pintu terbuka (cek polaritas). Ulangi untuk I0.1 sampai I0.5.
7. Sewakan loker A01 ke akun uji. LED Q0.6 harus menyala dalam sekitar 1 detik. Lepas sewa, LED harus mati. Ulangi untuk loker lain dan cocokkan dengan Q0.7, Q1.0, Q1.1, Q8.0, Q8.1.
8. Nonaktifkan loker kosong dari dashboard. LED-nya tetap mati.
9. Cabut kabel jaringan PLC lebih dari 10 detik. loker-nx harus menampilkan PLC offline, lalu online lagi setelah kabel dipasang tanpa restart apa pun.
10. Uji tombol Buka dari HP untuk tiap loker.
