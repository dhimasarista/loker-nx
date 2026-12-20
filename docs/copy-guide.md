# Panduan teks

Aturan suara untuk semua teks yang dilihat pengguna (web, layar HMI, email).

1. Kalimat Indonesia biasa. Istilah teknis tetap Inggris (PLC, coil, heartbeat, log).
2. Sapa pengguna dengan "kamu". Suara netral, tanpa seru, tanpa emoji, tanpa tanda pisah panjang.
3. Setiap pesan error menjawab dua hal: apa yang gagal, dan apa yang dilakukan sekarang.
4. Tombol memakai kata kerja yang spesifik ("Muat ulang", "Simpan password"), bukan "Coba lagi" atau "Lanjut".
5. Judul tidak mengulang logo atau deskripsi di bawahnya.
6. Placeholder jujur ("nama@contoh.com"), tidak memakai nama atau angka karangan.
7. Satu halaman satu bahasa. Halaman untuk pengguna dan Kelola memakai bahasa Indonesia. Halaman Sistem (PLC, Modbus, jaringan) adalah teks teknis admin dan memakai bahasa Inggris; batas "Maksimal 6 loker" tetap ditulis sama seperti pesan dari core.
8. Alur loker memakai kata yang sama di semua layar: **Simpan** dan **Ambil** untuk dua jenis scan, "scan barcode" untuk tindakannya, dan tahap ditulis sebagai kalimat yang menyuruh: "Taruh barangmu dan tutup pintu.", "Barangmu tersimpan di Loker A03. Scan lagi untuk mengambil.", "Ambil barangmu dan tutup pintu." Jangan memakai kata sewa, pesan, masa pakai, atau perpanjang: tidak ada lagi.

## Sebelum dan sesudah (dari perubahan nyata)

| Sebelum | Sesudah |
| --- | --- |
| Something broke while loading this page. | Halaman gagal dimuat. Server mengembalikan error. Muat ulang dulu. Kalau berulang, cari kode X di log server. |
| That page is not in the repo. | Halaman tidak ditemukan. Alamatnya mungkin salah ketik, atau halamannya sudah dihapus. |
| Back to the home page | Ke halaman masuk |
| Loker (judul di bawah logo Loker) | Masuk atau daftar |
| Gagal (alat uji I/O) | PLC menolak perintah tanpa keterangan |
