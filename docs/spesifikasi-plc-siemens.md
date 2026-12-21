# Spesifikasi program PLC Siemens untuk loker-nx

> **Digantikan, Modbus tidak dipakai lagi.** Digantikan oleh [spesifikasi-s7-plc.md](spesifikasi-s7-plc.md)** (transport S7, PUT/GET), yang menggantikan juga peta register v2. Riwayat di bawah tetap berlaku sebagai catatan.
>
> **Tidak berlaku lagi sejak 2026-12-20.** Peta coil (v1) ini sudah digantikan peta dua register 16-bit (v2) di [spesifikasi-register-plc.md](spesifikasi-register-plc.md), dan server loker-nx tidak lagi melayani coil v1 (`MODBUS_SERVER_DOOR_OFFSET` dan `MODBUS_SERVER_LED_OFFSET` dihapus). Dokumen ini disimpan hanya sebagai riwayat. Jangan membuat program PLC dari dokumen ini.

Dokumen ini untuk programmer PLC. Isinya alamat Modbus, ketentuan yang wajib diikuti program PLC, dan langkah uji di bangku (bench) untuk lokasi dengan 6 loker dan PLC Siemens S7-1200 atau S7-1500 (TIA Portal). Spesifikasi ini ditetapkan dari sisi loker-nx; program PLC menyesuaikan.

## Tujuan

PC loker-nx menyimpan data pemakaian loker dan perintah buka. PLC menggerakkan solenoid, membaca limit switch pintu, dan menyalakan LED tiap loker. Keduanya bertukar data lewat Modbus TCP:

- PLC membaca permintaan buka dari loker-nx, memicu solenoid, lalu memberi ack.
- PLC menulis status pintu (limit switch) ke loker-nx.
- PLC membaca status "terpakai" tiap loker dari loker-nx dan menyalinnya ke LED.

## Koneksi

| Hal | Nilai |
|---|---|
| Peran | loker-nx = Modbus TCP server. PLC = client, memakai instruksi `MB_CLIENT` |
| Alamat server | IP statis PC loker-nx di jaringan PLC (contoh `192.168.20.10`, nilai sebenarnya dari tim IT lokasi) |
| Port | TCP 502 |
| Unit id | PLC wajib mengirim unit id 1. Unit id 255 masih diterima sebagai cadangan. Unit id lain tidak dijawab sama sekali (PLC akan melihat timeout) |
| Persetujuan | Koneksi pertama dari IP PLC harus disetujui admin di halaman **Sistem**, kartu **Permintaan koneksi PLC**. Sebelum disetujui, loker-nx tidak menjawab request apa pun dan PLC melihat timeout |
| Watchdog | PLC dianggap online selama ada request valid dalam 10 detik terakhir. Polling tiap 200 sampai 500 ms sudah cukup menjaga status online |

Unit id yang terlihat dari PLC tercatat di halaman Sistem saat menunggu persetujuan, sehingga nilai yang benar-benar dikirim bisa langsung dicek.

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

I0.6 ("ls non7") tidak dipakai loker-nx dan diabaikan. Q8.0 dan Q8.1 sepenuhnya urusan PLC (termasuk bila itu modul ekspansi); bagi loker-nx, LED loker 5 dan 6 tetap coil LED 2004 dan 2005.

## Tabel alamat Modbus

Semua alamat di tabel ini adalah alamat protokol Modbus, yaitu angka yang benar-benar terkirim di frame, mulai dari 0. Alamat ini tetap dan tidak berubah mengikuti PLC. Semua data bertipe coil (bit).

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
| Coil unlock 0 sampai 5 | loker-nx menulis 1, PLC menulis 0 (ack) | Baca FC01, ack dengan FC05 per loker | 1 = ada permintaan buka. PLC menulis 0 setelah pulse solenoid selesai |
| Coil pintu 1000 sampai 1005 | PLC | Tulis FC05 atau FC15 | 1 = pintu TERBUKA, 0 = pintu tertutup |
| Coil LED 2000 sampai 2005 | loker-nx | Baca FC01 | 1 = loker sedang dipakai, 0 = kosong atau nonaktif |

Catatan:
- PLC menulis 1 ke coil unlock diabaikan. Hanya loker-nx yang membuat permintaan buka.
- PLC menulis ke coil LED diabaikan. Nilainya selalu milik loker-nx.
- Alamat di luar tabel dibaca 0. Tulisan ke sana diterima tanpa exception dan tidak berpengaruh.
- Status pintu juga bisa dibaca balik dengan FC02 atau FC04 di alamat 1000 sampai 1005, hanya untuk diagnosa.

## Ketentuan yang ditetapkan

Program PLC wajib mengikuti ketentuan berikut.

1. **Polaritas pintu: coil pintu 1 = pintu TERBUKA.** Bila kontak limit switch tertutup saat pintu tertutup (input bernilai 1 saat pintu tertutup), PLC membalik nilai input di program sebelum menulisnya. Alasan: loker-nx dan semua driver lain memakai arti yang sama, jadi peta tidak bergantung pada jenis kontak yang dipasang.
2. **I0.6 dan Q8.x.** I0.6 tidak dipakai dan diabaikan. Q8.0 dan Q8.1 urusan PLC; coil LED 2004 dan 2005 tetap untuk loker A05 dan A06. Alasan: loker-nx hanya mengenal alamat Modbus, bukan alamat I/O fisik PLC.
3. **Pulse solenoid tetap 2 detik, dimiliki PLC.** Saat coil unlock berubah dari 0 ke 1, PLC menyalakan solenoid loker itu selama 2 detik (misalnya timer TP), lalu menulis 0 ke coil unlock loker itu sebagai ack. Coil yang naik ke 1 lagi setelah ack adalah permintaan baru dan memicu pulse baru. Selama bit masih 1 dari permintaan yang sama, solenoid tidak dipicu ulang; bila tulisan ack gagal, yang diulang hanya tulisan ack. Alasan: loker-nx tidak mengirim waktu pulse, dan perintah kedaluwarsa 15 detik setelah dibuat, jadi 2 detik memberi ruang yang cukup untuk ack.
4. **Unit id 1.** Isi unit id di instance DB `MB_CLIENT` (variabel statis `MB_UNIT_ID` atau namanya di versi yang dipakai) dengan 1. Unit id 255 masih diterima sebagai cadangan, unit id lain diabaikan. Alasan: loker-nx menjawab `MODBUS_UNIT_ID=1`, dan 255 adalah konvensi Modbus TCP untuk "tanpa unit id".
5. **Alamat protokol tetap.** A01 unlock = 0, pintu = 1000, LED = 2000, dan seterusnya sesuai tabel. Programmer menyesuaikan `MB_DATA_ADDR` dengan konvensi offset `MB_MODE` yang dipakai, lalu membuktikannya dengan Wireshark saat uji bangku. Alasan: konvensi offset berbeda antar mode dan versi `MB_CLIENT`, sedangkan alamat di frame adalah satu-satunya yang dibaca loker-nx.
6. **Function code.** Ack unlock wajib FC05 (write single coil) per loker, tidak pernah blok FC15. Status pintu boleh FC05 atau FC15. Alasan: FC15 yang menulis 0 ke blok coil unlock ikut meng-ack loker lain yang baru diminta dan belum diproses, sehingga perintahnya tercatat selesai padahal solenoid tidak menyala.
7. **LED.** PLC menyalin coil LED ke output pada setiap pembacaan yang berhasil: 2000 ke Q0.6, 2001 ke Q0.7, 2002 ke Q1.0, 2003 ke Q1.1, 2004 ke Q8.0, 2005 ke Q8.1. Bila tidak ada pembacaan berhasil selama 10 detik, PLC mematikan keenam LED. Alasan: 10 detik sama dengan batas online di loker-nx, jadi LED tidak menampilkan status lama saat koneksi putus.

## Perilaku program PLC

### Siklus polling

Setiap 200 sampai 500 ms, berurutan:
1. Baca coil unlock 0 sampai 5 dengan FC01 (satu request, panjang 6). Proses edge sesuai Ketentuan 3.
2. Baca coil LED 2000 sampai 2005 dengan FC01 (satu request, panjang 6). Salin ke output sesuai Ketentuan 7.
3. Tulis status keenam limit switch ke coil 1000 sampai 1005 (FC15 panjang 6, atau FC05 per loker), dengan polaritas sesuai Ketentuan 1.
4. Bila ada ack yang menunggu, tulis 0 ke coil unlock loker itu dengan FC05.

Status pintu ditulis setiap siklus. loker-nx melupakan status pintu bila PLC hilang lebih dari 10 detik dan setelah loker-nx restart; tulisan tiap siklus mengisinya lagi.

### Watchdog

Setiap request valid (baca atau tulis) dari IP yang sudah disetujui menjaga PLC tetap online di loker-nx. Tanpa request selama 10 detik, loker-nx menandai PLC offline, scan di HMI dan tombol Buka ditolak, dan admin mendapat email bila SMTP aktif. Siklus di atas selalu memenuhi syarat ini.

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
4. **Satu job pada satu waktu**: satu instance `MB_CLIENT` hanya menjalankan satu request. Urutkan job dengan state machine sesuai Siklus polling. Bila memakai beberapa instance dengan ID koneksi yang sama, pastikan hanya satu yang REQ aktif pada satu waktu.
5. **Parameter per job**:
   - `MB_MODE`: pilih mode yang menghasilkan FC01 untuk baca, FC05 untuk ack, dan FC05 atau FC15 untuk pintu. Versi `MB_CLIENT` yang lebih baru punya mode 101 sampai 116 yang memilih function code langsung; mode klasik (0 = baca, 1 = tulis) belum tentu menghasilkan FC05.
   - `MB_DATA_ADDR`: disesuaikan agar alamat protokol di frame sama dengan tabel (Ketentuan 5).
   - `MB_DATA_LEN`: 6 untuk blok unlock, pintu, dan LED. 1 untuk ack per loker.
   - `MB_DATA_PTR`: array Bool yang sesuai di DB non-optimised.
6. **REQ**: naikkan REQ untuk memulai job dan tahan sampai `DONE` atau `ERROR`, lalu turunkan. Jangan ubah `MB_MODE`, `MB_DATA_ADDR`, `MB_DATA_LEN`, atau `MB_DATA_PTR` selama `BUSY` = TRUE.
7. **DONE, BUSY, ERROR, STATUS**: `DONE` hanya TRUE satu siklus, jadi tangkap saat itu juga (dipakai juga sebagai tanda "pembacaan LED berhasil" untuk Ketentuan 7). Saat `ERROR` = TRUE, simpan `STATUS` (16#7xxx = proses berjalan, 16#8xxx = error, arti tiap kode ada di help TIA Portal) dan lanjut ke job berikutnya. Timeout terus menerus biasanya berarti IP belum disetujui di halaman Sistem, unit id bukan 1 atau 255, atau IP dan port salah.
8. **Unit id**: isi 1 di instance DB `MB_CLIENT` (Ketentuan 4).

### Konvensi offset MB_DATA_ADDR

Pada mode klasik, tabel Siemens memetakan coil ke `MB_DATA_ADDR` 1 sampai 9999, sehingga alamat protokol = `MB_DATA_ADDR` dikurangi 1. Pada mode 101 sampai 116, `MB_DATA_ADDR` dikirim apa adanya (mulai dari 0). Sumber lain dan versi firmware bisa berbeda, jadi kolom kanan hanya perkiraan.

| Data | Alamat protokol yang harus terkirim | `MB_DATA_ADDR` bila mode klasik (perkiraan) |
|---|---|---|
| Unlock A01..A06 | 0..5 | 1..6 |
| Pintu A01..A06 | 1000..1005 | 1001..1006 |
| LED A01..A06 | 2000..2005 | 2001..2006 |

Bila alamat di frame bergeser satu, yang diperbaiki adalah `MB_DATA_ADDR` di PLC, bukan peta di loker-nx.

## Perlu dicek di bangku

Tiga hal ini tidak bisa dipastikan dari sisi loker-nx dan dibuktikan dengan Wireshark (filter `mbtcp`) di PC loker-nx atau port mirror switch:

1. **Unit id yang benar-benar dikirim `MB_CLIENT`**: harus 1 (255 masih diterima).
2. **Offset alamat**: frame baca unlock A01 membawa alamat protokol **0**, frame tulis pintu A01 membawa **1000**, frame baca LED A01 membawa **2000**.
3. **Function code**: ack unlock terkirim sebagai FC05 dengan panjang satu coil, bukan FC15.

## Daftar periksa uji di bangku

1. Pastikan service `loker-web` di PC loker-nx berjalan dengan `DRIVER=modbus-server` di `apps\web\.env` (server Modbus berjalan di dalam service itu) dan IP statis PC sesuai `RemoteAddress` di PLC. Port 502 terbuka di firewall hanya untuk IP PLC (`harden.ps1 -ModbusServerPort 502 -PlcAddress <IP PLC>`).
2. Nyalakan PLC. Di halaman **Sistem**, kartu **Permintaan koneksi PLC**, IP PLC muncul di Menunggu persetujuan beserta unit id (harus 1). Tekan **Setujui**.
3. Kartu **Koneksi PLC** harus menampilkan PLC online dan Client PLC berisi IP PLC dalam beberapa detik.
4. Jalankan Wireshark dan cek ketiga hal di Perlu dicek di bangku.
5. Di **Alat uji I/O**, Pulse coil 0. Solenoid Q0.0 harus menyala 2 detik, lalu coil kembali 0 karena ack PLC. Ulangi untuk coil 1 sampai 5 dan cocokkan dengan Q0.1 sampai Q0.5.
6. Tekan dan lepas limit switch I0.0. Status pintu A01 di dashboard atau di Baca input (alamat 0, mode server) harus berubah antara terbuka dan tertutup, dengan terbuka benar-benar berarti pintu terbuka. Ulangi untuk I0.1 sampai I0.5.
7. Pakai loker A01 dengan akun uji (scan Simpan di HMI). LED Q0.6 harus menyala dalam sekitar 1 detik. Lepas loker itu (scan Ambil dan tutup pintu, atau Lepas di Kelola), LED harus mati. Ulangi untuk loker lain dan cocokkan dengan Q0.7, Q1.0, Q1.1, Q8.0, Q8.1.
8. Nonaktifkan loker kosong dari dashboard. LED-nya tetap mati.
9. Cabut kabel jaringan PLC lebih dari 10 detik. Keenam LED harus mati, loker-nx menampilkan PLC offline, lalu keduanya pulih setelah kabel dipasang tanpa restart apa pun.
10. Uji tombol Buka dari HP untuk tiap loker.
