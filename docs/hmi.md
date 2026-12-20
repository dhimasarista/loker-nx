# HMI loker

HMI adalah layar publik di dekat loker. Pengguna memakainya untuk menyimpan dan mengambil barang dengan barcode pribadi mereka, tanpa login dan tanpa ponsel. Layarnya monitor 7 inci biasa yang menjalankan browser dalam mode fullscreen, tersambung ke PC lokasi (PC yang menjalankan web Loker).

URL: `http://<IP-PC>:3000/hmi`, misalnya `http://192.168.1.10:3000/hmi`.

## Alur di layar

- **Simpan**: pilih loker (satu loker kosong sudah dipilihkan secara acak, pengguna boleh mengetuk loker kosong lain), lalu scan barcode. Loker terbuka. Setelah pintu ditutup lagi, door sensor melaporkan pintu tertutup dan loker terkunci atas nama pengguna itu.
- **Ambil**: langsung scan barcode. Loker milik pengguna terbuka. Setelah pintu ditutup lagi, loker kembali kosong.
- **Bantuan**: menampilkan kontak petugas yang diisi admin. Tertutup otomatis setelah 60 detik.

Tidak ada batas waktu pemakaian. Layar scan kembali ke Home setelah 15 detik tanpa scan, layar pilih loker setelah 30 detik, layar hasil dan pesan error setelah 8 detik. Status loker di Home diperbarui setiap 3 detik.

Layar hanya menampilkan label loker, statusnya, dan nama depan pengguna setelah scan berhasil. Email, barcode, dan nama lengkap tidak pernah tampil.

## Resolusi

Layout dibuat untuk 800x480 dan 1024x600 landscape, tanpa scroll. Di 1280x720 atau monitor desktop tampilannya membesar dan tetap utuh. Monitor portrait tidak didukung.

## Menjalankan fullscreen di monitor HMI

Pakai Microsoft Edge atau Google Chrome dalam kiosk mode, yang membuka halaman fullscreen tanpa address bar, tab, atau tombol close.

1. Coba dulu dari Command Prompt di PC yang terhubung ke monitor HMI:

   ```bat
   "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --kiosk http://192.168.1.10:3000/hmi --edge-kiosk-type=fullscreen --no-first-run
   ```

   Untuk Chrome:

   ```bat
   "C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk http://192.168.1.10:3000/hmi --no-first-run
   ```

   Kalau browser berjalan di PC yang sama dengan server, `http://localhost:3000/hmi` juga bisa.

2. Supaya terbuka otomatis setelah PC menyala, buat shortcut startup:
   - Tekan `Win + R`, ketik `shell:startup`, Enter.
   - Klik kanan di folder itu, **New > Shortcut**, isi target dengan perintah di langkah 1 (lengkap dengan path browser dan URL), beri nama misalnya `Loker HMI`.
   - Tutup semua jendela Edge atau Chrome lain sebelum mencoba, karena browser yang sudah terbuka bisa mengabaikan flag `--kiosk`.

3. Matikan sleep dan screen off: **Settings > System > Power & battery > Screen and sleep**, set semua ke **Never**. Halaman juga meminta Screen Wake Lock dari browser, tapi itu tidak menggantikan pengaturan Windows.

4. Monitor sentuh dengan layar 7 inci kadang dianggap tablet oleh Windows. Kalau keyboard on-screen muncul, matikan **Settings > Time & language > Typing > Touch keyboard > Show the touch keyboard when there's no keyboard attached**.

Keluar dari kiosk mode: `Alt + F4`.

## USB barcode scanner

Scanner harus bekerja sebagai **keyboard wedge** (USB HID keyboard): saat membaca barcode, scanner "mengetik" kodenya lalu menekan **Enter**. Hampir semua scanner USB murah sudah begini secara default. Kalau suffix-nya Tab atau tidak ada, ubah ke Enter (CR) dengan barcode konfigurasi di manual scanner.

Cara tes:

1. Buka Notepad di PC tempat scanner dicolok.
2. Scan barcode pengguna. Kode seperti `LKABCD234567` harus muncul, lalu kursor pindah ke baris baru.
3. Kalau kodenya muncul tapi tidak pindah baris, suffix Enter belum aktif. Kalau hurufnya kacau, cek layout keyboard Windows (pakai US).

Scanner dicolok ke PC yang menjalankan browser HMI, bukan ke server (kalau keduanya berbeda).

## Kontak Bantuan

Admin mengisi kontak di **Sistem > HMI help**: judul, nama petugas, telepon, WhatsApp, email, jam layanan, dan satu catatan bebas. Semua teks tampil apa adanya ke pengguna, jadi tulis dalam bahasa Indonesia yang sederhana. Field kosong tidak ditampilkan. Kalau semua kosong, HMI menampilkan "Hubungi petugas di lokasi." Perubahan muncul di HMI dalam beberapa detik tanpa reload. Setiap simpan tercatat di audit log sebagai `help_save`.

Nomor telepon dan WhatsApp tampil sebagai teks besar, bukan link, karena kiosk tidak bisa menelepon.

## /hmi publik, artinya apa

Halaman `/hmi`, route status `/api/hmi/lockers`, dan action scan tidak butuh login, cookie, atau pairing. Siapa pun yang bisa membuka URL itu bisa melihat status loker dan mencoba scan. Barcode-lah yang menjadi kunci: tanpa barcode yang valid, tidak ada loker yang terbuka.

Konsekuensinya:

- **Jangan expose web Loker ke internet publik.** Jalankan hanya di jaringan lokal lokasi. Siapa pun yang tahu barcode seseorang (misalnya dari foto kartu) dan bisa menjangkau server bisa membuka loker orang itu.
- Ada rate limit: 30 scan per menit per IP, 10 percobaan per menit per barcode, dan 120 request status per menit per IP. Barcode yang tidak dikenal dijawab dengan pesan umum "Barcode tidak dikenal".
- Status loker yang tampil tidak memuat nama atau email.
- Rate limit per IP membaca header `X-Forwarded-For`. Tanpa reverse proxy di depan server, header ini bisa diisi sembarangan oleh klien, jadi limit per barcode tetap jadi pengaman utama.

## Troubleshooting

**Badge kuning "Offline, mencoba lagi" di pojok kanan atas.** Browser tidak bisa menjangkau server. Cek service web di PC lokasi jalan, kabel atau Wi-Fi monitor HMI tersambung, dan IP di URL benar. Badge hilang sendiri begitu koneksi kembali, tidak perlu reload.

**"Perangkat loker sedang offline".** Server jalan tapi PLC loop tidak. Cek panel Koneksi PLC di halaman Sistem.

**Scan tidak terbaca di layar "Scan barcode kamu".** Input tersembunyi yang menerima scan kehilangan fokus. Ketuk layar sekali, lalu scan lagi. Kalau tetap tidak bisa, tes scanner di Notepad (lihat di atas). Pastikan tidak ada jendela lain (notifikasi Windows, dialog update) di depan browser.

**Scan masuk tapi selalu "Barcode tidak dikenal".** Cek di Notepad bahwa kode yang diketik scanner sama persis dengan barcode di akun pengguna (layout keyboard selain US bisa mengubah karakter).

**Loker terbuka tapi tidak pernah "selesai" (tetap Terpakai setelah Ambil, atau tidak terkunci setelah Simpan).** Sistem menunggu door sensor melaporkan pintu tertutup. Pastikan pintu benar-benar tertutup rapat, lalu cek input pintu loker itu di **Sistem > I/O test tools**. Kalau sensor tidak pernah berubah, cek kabel sensor dan mapping `doorInput` di register map.

**Layar mati atau masuk sleep.** Atur Screen and sleep ke Never (lihat langkah 3 di atas).
