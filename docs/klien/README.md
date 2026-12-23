# Dokumen klien SIMAS LOKER

Sumber dokumentasi sistem untuk klien (bahasa Indonesia, A4, sekitar 22 halaman). Isinya ditulis dari dokumen dan kode di repositori ini. Tidak ada alamat jaringan internal, nama domain, akun, atau kredensial di dalamnya.

## Membangun ulang PDF

Satu perintah dari root repo:

```bash
python docs/klien/build.py
```

Hasilnya `dist-klien/SIMAS-LOKER-Dokumentasi-Klien.pdf`. Folder `dist-klien/` ada di `.gitignore`, PDF tidak di-commit.

Syarat:

- Google Chrome atau Microsoft Edge versi 131 ke atas (header dan nomor halaman memakai CSS margin box). Bila browser tidak ditemukan otomatis, isi variabel lingkungan `CHROME` dengan path `chrome.exe` atau `msedge.exe`.
- Python 3 dengan paket `pypdf` (`pip install pypdf`).

Skrip membangun dua putaran: putaran pertama mencari halaman tiap bab, putaran kedua mengisi nomor halaman di daftar isi.

## Isi folder

| Berkas | Fungsi |
|---|---|
| `dokumen-klien.html` | Sumber dokumen (satu berkas HTML dengan CSS cetak) |
| `build.py` | Pembuat PDF |
| `img/*.svg`, `img/*.mmd` | Diagram hasil render dan sumber Mermaid-nya |
| `img/arsitektur-klien.svg` | Gambar arsitektur yang disederhanakan untuk klien (digambar langsung sebagai SVG) |
| `img/mermaid-config-*.json` | Konfigurasi render Mermaid |

## Memperbarui isi

1. Ubah `dokumen-klien.html`. Perbarui versi, tanggal, dan SHA commit sumber di halaman judul bila isinya mengikuti kode yang baru.
2. Jalankan perintah build di atas, lalu periksa PDF halaman demi halaman.
3. Jangan menulis klaim yang belum terbukti. Status pembuktian PLC mengikuti `docs/spesifikasi-s7-plc.md` bagian 14.

## Memperbarui diagram

Diagram berasal dari blok Mermaid di `docs/flowchart.md`. Perubahan dibanding aslinya: baris `autonumber` dihapus dari dua diagram urutan (agar nomor tidak menimpa teks), dan label diagram `gambaran` disederhanakan ke istilah dokumen klien ("Web + Server (NextJS + NodeJS)"). Render dengan mermaid-cli versi lama:

```bash
npx -y @mermaid-js/mermaid-cli@11.4.0 -i docs/klien/img/gambaran.mmd -o docs/klien/img/gambaran.svg -c docs/klien/img/mermaid-config-flow.json -b white
```

Diagram urutan (`alur-simpan`, `alur-ambil`) memakai `mermaid-config-sequence.json`. Bila mmdc tidak bisa memakai Chromium bawaan, berikan `-p puppeteer.json` berisi `{"executablePath": "<path chrome.exe>", "args": ["--no-sandbox"]}`.

| Berkas | Blok di `docs/flowchart.md` |
|---|---|
| `gambaran` | bagian 1 |
| `alur-simpan` | bagian 2 |
| `alur-ambil` | bagian 3 |
| `admin-buka-lepas` | bagian 4 |
| `status-loker` | bagian 5.1 |
| `status-pintu` | bagian 5.2 |
| `pintu-terbuka-lama` | bagian 6.2 |
