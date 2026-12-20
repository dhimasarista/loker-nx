# Sistem Loker: diagram alur

Ringkasan cara kerja sistem loker untuk dibaca bersama klien. Semua diagram memakai Mermaid dan bisa ditempel ke GitHub, Notion, atau [mermaid.live](https://mermaid.live).

## 1. Gambaran sistem

Semua perangkat lunak berjalan di satu PC di lokasi; tidak perlu internet. Pengguna mendaftar dan melihat barcode-nya di HP lewat Wi-Fi lokasi. Pintu loker dibuka dengan menscan barcode itu di layar HMI di depan lemari.

```mermaid
flowchart LR
    subgraph Pengguna
        HP["HP pengguna<br/>(browser)"]
    end

    subgraph Stasiun["Di depan lemari"]
        HMI["Layar HMI<br/>Simpan / Ambil"]
        SCAN["Scanner barcode USB"]
    end

    subgraph Lokasi["PC di lokasi"]
        WEB["Aplikasi loker-nx (satu proses)<br/>daftar, barcode, scan,<br/>koneksi PLC"]
        DB[("Database")]
    end

    subgraph Loker["Lemari loker"]
        PLC["PLC"]
        SOL["Kunci solenoid"]
        SEN["Sensor pintu"]
    end

    ADMIN["Admin"]
    MAIL["Server email"]

    HP -- "Wi-Fi lokasi" --> WEB
    SCAN --> HMI
    HMI -- "halaman web /hmi" --> WEB
    WEB <--> DB
    WEB <-- "S7 (PUT/GET)" --> PLC
    PLC --> SOL
    SEN --> PLC
    WEB -. "lupa password,<br/>alert PLC offline" .-> MAIL
    MAIL -.-> ADMIN
```

## 2. Alur pengguna

Tidak ada pemesanan dan tidak ada batas waktu. Satu barcode tetap per pengguna, dua kali scan per pemakaian.

```mermaid
flowchart TD
    A([Mulai]) --> B{Sudah punya akun?}
    B -- Belum --> C[Daftar dengan<br/>email dan password]
    B -- Sudah --> D[Masuk]
    C --> E[Halaman Status:<br/>barcode, bisa dicetak]
    D --> E
    E --> F[Di layar HMI:<br/>pilih Simpan,<br/>pilih loker kosong]
    F --> G[Scan barcode]
    G --> H[Pintu terbuka]
    H --> I[Taruh barang,<br/>tutup pintu]
    I --> J[Barang tersimpan]
    J --> K[Kembali kapan saja:<br/>pilih Ambil, scan barcode]
    K --> L[Pintu yang sama terbuka]
    L --> M[Ambil barang,<br/>tutup pintu]
    M --> N([Loker tersedia lagi])
```

## 3. Saat barcode discan

Loker hanya dibuka bila barcode dikenal dan PLC sedang terhubung. Tahap pemakaian berpindah saat sensor melaporkan pintu tertutup, bukan saat tombol ditekan.

```mermaid
sequenceDiagram
    autonumber
    actor U as Pengguna
    participant H as Layar HMI
    participant W as Aplikasi web
    participant G as Koneksi PLC<br/>(di aplikasi yang sama)
    participant P as PLC dan loker

    U->>H: Pilih Simpan dan loker, scan barcode
    H->>W: Kode barcode, Simpan, loker pilihan
    W->>W: Periksa barcode, akun aktif,<br/>loker masih kosong, perangkat online
    alt Ada pemeriksaan yang gagal
        W-->>H: Ditolak beserta alasannya
    else Semua lolos
        W->>W: Loker tercatat atas nama pengguna<br/>(tahap menyimpan)
        W->>G: Perintah buka loker (berlaku 15 detik)
        G->>P: Aktifkan kunci loker
        W-->>H: "Pintu terbuka"
        P-->>G: Sensor: pintu terbuka
        P-->>G: Sensor: pintu tertutup
        G->>W: Tahap menjadi tersimpan
    end
    Note over U,P: Ambil berjalan sama: scan, pintu terbuka (tahap mengambil),<br/>pintu tertutup, loker dilepas.
```

## 4. Status loker

```mermaid
stateDiagram-v2
    [*] --> Tersedia
    Tersedia --> Menyimpan: Scan Simpan
    Menyimpan --> Tersimpan: Pintu tertutup
    Menyimpan --> Menyimpan: Scan Simpan lagi<br/>(pintu dibuka ulang)
    Menyimpan --> Mengambil: Scan Ambil<br/>(batal menyimpan)
    Tersimpan --> Mengambil: Scan Ambil
    Mengambil --> Tersedia: Pintu tertutup
    Menyimpan --> Tersedia: Admin melepas paksa
    Tersimpan --> Tersedia: Admin melepas paksa
    Mengambil --> Tersedia: Admin melepas paksa
    Tersedia --> Nonaktif: Admin menonaktifkan<br/>(rusak, perawatan)
    Nonaktif --> Tersedia: Admin mengaktifkan
```

Menyimpan, Tersimpan, dan Mengambil adalah tahap dari status Dipakai. Pintu yang tidak pernah tertutup menahan tahapnya; monitor menampilkannya di Perlu perhatian sampai pintu ditutup atau admin melepas paksa.

## 5. Yang dikerjakan admin

```mermaid
flowchart LR
    ADM([Admin]) --> L[Loker]
    ADM --> U[Pengguna]
    ADM --> AU[Audit]
    ADM --> S[Sistem]

    L --> L1[Tambah loker<br/>maksimal 6]
    L --> L2[Buka pintu]
    L --> L3[Lepas paksa]
    L --> L4[Nonaktifkan<br/>atau aktifkan]

    U --> U1[Jadikan admin]
    U --> U2[Reset password dengan<br/>password sementara]
    U --> U3[Nonaktifkan akun]
    U --> U4[Barcode baru bila<br/>yang lama hilang]

    AU --> AU1[Siapa membuka loker apa,<br/>kapan, hasilnya]

    S --> S1[Status koneksi PLC]
    S --> S2[Peta alamat PLC per loker]
    S --> S3[Uji kunci dan sensor<br/>saat pemasangan]
```

## 6. Saat terjadi gangguan

```mermaid
flowchart TD
    X{Gangguan} --> P1[PLC tidak menjawab:<br/>kabel lepas<br/>atau PLC mati]
    X --> P2[Aplikasi di PC berhenti]
    X --> P3[Listrik padam]
    X --> P4[Pengguna lupa password]
    X --> P5[Pintu tidak ditutup]

    P5 --> R5[Loker tampil di<br/>Perlu perhatian]
    R5 --> F6[Tutup pintu, atau admin<br/>melepas paksa]

    P1 --> R1[Scan ditolak sementara,<br/>layar menampilkan<br/>perangkat offline]
    R1 --> A1[Email ke admin bila<br/>lebih dari 1 menit]
    A1 --> F1[Sambung kembali,<br/>sistem pulih sendiri,<br/>email pemberitahuan pulih]

    P2 --> R2[Web dan scan di HMI<br/>tidak bisa dipakai sementara]
    R2 --> F2[Service menyala<br/>ulang otomatis]

    P3 --> R3[Pintu mengikuti<br/>perilaku kunci,<br/>pelepas darurat manual]
    R3 --> F3[Listrik kembali:<br/>PC dan sistem<br/>menyala sendiri]

    P4 --> R4{Email aktif?}
    R4 -- Ya --> F4[Tautan atur ulang<br/>lewat email,<br/>berlaku 30 menit]
    R4 -- Tidak --> F5[Admin memberi<br/>password sementara,<br/>pengguna wajib menggantinya]
```

## 7. Yang masih perlu dari pihak klien

```mermaid
flowchart LR
    K1[Peta alamat PLC final<br/>dari programmer PLC] --> T1[Isi lewat halaman Sistem]
    K2[Konfirmasi cara kerja kunci:<br/>timer solenoid di PLC,<br/>sensor ON saat pintu terbuka] --> T2[Uji di meja dengan PLC asli]
    K3[Keputusan:<br/>pembayaran,<br/>kunci fail-safe<br/>atau fail-secure] --> T3[Disesuaikan di aplikasi]
    T1 --> T4[Uji di lokasi:<br/>cabut kabel, restart PC,<br/>listrik padam]
    T2 --> T4
    T3 --> T4
    T4 --> T5([Serah terima])
```
