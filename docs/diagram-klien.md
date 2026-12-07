# Sistem Loker: diagram alur

Ringkasan cara kerja sistem loker untuk dibaca bersama klien. Semua diagram memakai Mermaid dan bisa ditempel ke GitHub, Notion, atau [mermaid.live](https://mermaid.live).

## 1. Gambaran sistem

Semua perangkat lunak berjalan di satu PC di lokasi. Pengguna memakai HP masing-masing lewat Wi-Fi lokasi; tidak perlu internet.

```mermaid
flowchart LR
    subgraph Pengguna
        HP["HP pengguna<br/>(browser)"]
    end

    subgraph Lokasi["PC di lokasi"]
        WEB["Aplikasi web<br/>login, pemesanan,<br/>tombol Buka"]
        DB[("Database")]
        GW["Gateway<br/>penghubung ke PLC"]
        KIOSK["Layar kiosk<br/>status loker + QR"]
    end

    subgraph Loker["Lemari loker"]
        PLC["PLC"]
        SOL["Kunci solenoid"]
        SEN["Sensor pintu"]
    end

    ADMIN["Admin"]
    MAIL["Server email"]

    HP -- "Wi-Fi lokasi" --> WEB
    KIOSK --> WEB
    WEB <--> DB
    GW <--> DB
    GW -- "Modbus" --> PLC
    PLC --> SOL
    SEN --> PLC
    WEB -. "lupa password,<br/>alert gateway mati" .-> MAIL
    GW -. "alert PLC offline" .-> MAIL
    MAIL -.-> ADMIN
```

## 2. Alur pengguna

```mermaid
flowchart TD
    A([Mulai]) --> B{Sudah punya akun?}
    B -- Belum --> C[Daftar dengan<br/>email dan password]
    B -- Sudah --> D[Masuk]
    C --> E[Dashboard]
    D --> E
    E --> F[Pilih loker yang tersedia<br/>dan lama pakai]
    F --> G[Loker tercatat<br/>atas nama pengguna]
    G --> H[Datang ke lokasi]
    H --> I[Pindai QR di layar kiosk]
    I --> J[Tekan Buka di HP]
    J --> K[Pintu terbuka<br/>beberapa detik]
    K --> L[Simpan atau ambil barang,<br/>tutup pintu]
    L --> M{Masih dipakai?}
    M -- Ya --> H
    M -- Tidak --> N[Tekan Lepas]
    M -- Masa pakai habis --> O[Loker dilepas otomatis]
    N --> P([Loker tersedia lagi])
    O --> P
```

## 3. Saat tombol Buka ditekan

Pintu hanya terbuka bila semua pemeriksaan lolos. Pemindaian QR membuktikan pengguna benar-benar berada di depan loker.

```mermaid
sequenceDiagram
    autonumber
    actor U as Pengguna
    participant K as Layar kiosk
    participant W as Aplikasi web
    participant G as Gateway
    participant P as PLC dan loker

    U->>K: Pindai QR dengan HP
    K-->>U: Tanda "di lokasi" berlaku 10 menit
    U->>W: Tekan Buka
    W->>W: Periksa login, tanda di lokasi,<br/>pemilik loker, perangkat online
    alt Ada pemeriksaan yang gagal
        W-->>U: Ditolak beserta alasannya
    else Semua lolos
        W->>G: Perintah buka loker (berlaku 15 detik)
        G->>P: Aktifkan kunci loker
        P-->>G: Sensor: pintu terbuka
        G-->>W: Perintah selesai
        W-->>U: "Pintu terbuka"
        P-->>G: Sensor: pintu tertutup
        G-->>W: Status pintu diperbarui
    end
```

## 4. Status loker

```mermaid
stateDiagram-v2
    [*] --> Tersedia
    Tersedia --> Dipakai: Pengguna memesan<br/>atau admin menetapkan
    Dipakai --> Tersedia: Pengguna melepas
    Dipakai --> Tersedia: Masa pakai habis
    Dipakai --> Tersedia: Admin melepas paksa
    Tersedia --> Nonaktif: Admin menonaktifkan<br/>(rusak, perawatan)
    Nonaktif --> Tersedia: Admin mengaktifkan
```

## 5. Yang dikerjakan admin

```mermaid
flowchart LR
    ADM([Admin]) --> L[Loker]
    ADM --> U[Pengguna]
    ADM --> AU[Audit]
    ADM --> S[Sistem]

    L --> L1[Tambah loker]
    L --> L2[Tetapkan ke pengguna]
    L --> L3[Lepas paksa]
    L --> L4[Nonaktifkan<br/>atau aktifkan]

    U --> U1[Jadikan admin]
    U --> U2[Reset password dengan<br/>password sementara]
    U --> U3[Nonaktifkan akun]

    AU --> AU1[Siapa membuka loker apa,<br/>kapan, hasilnya]

    S --> S1[Status koneksi PLC]
    S --> S2[Peta alamat PLC per loker]
    S --> S3[Uji kunci dan sensor<br/>saat pemasangan]
```

## 6. Saat terjadi gangguan

```mermaid
flowchart TD
    X{Gangguan} --> P1[PLC tidak menjawab:<br/>kabel lepas<br/>atau PLC mati]
    X --> P2[Gateway berhenti]
    X --> P3[Listrik padam]
    X --> P4[Pengguna lupa password]

    P1 --> R1[Tombol Buka ditolak sementara<br/>layar menampilkan<br/>perangkat offline]
    R1 --> A1[Email ke admin bila<br/>lebih dari 1 menit]
    A1 --> F1[Sambung kembali,<br/>sistem pulih sendiri,<br/>email pemberitahuan pulih]

    P2 --> R2[Tombol Buka<br/>ditolak sementara]
    R2 --> A2[Email ke admin bila<br/>lebih dari 1 menit]
    A2 --> F2[Service menyala<br/>ulang otomatis]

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
    K3[Keputusan:<br/>lama pakai maksimal,<br/>perpanjangan, pembayaran,<br/>kunci fail-safe<br/>atau fail-secure] --> T3[Disesuaikan di aplikasi]
    T1 --> T4[Uji di lokasi:<br/>cabut kabel, restart PC,<br/>listrik padam]
    T2 --> T4
    T3 --> T4
    T4 --> T5([Serah terima])
```
