# @loker/web

Web fullstack loker-nx: UI pengguna dan admin, API, auth. Berasal dari starter `archmage-blackcorp-next-starter` (Next.js 16, React 19, Tailwind v4, shadcn/ui).

Halaman utama: `/login` (masuk dan daftar), `/app/dashboard` (Status untuk pengguna: barcode Code 128, cara pakai, loker dan tahapnya; monitor untuk admin), `/app/account`, `/app/admin` (Kelola) dan `/app/system` (Sistem). Layar HMI di lokasi ada di `/hmi` (lihat `docs/hmi.md`). Kontrak HTTP, cookie, dan SSE ada di `docs/superpowers/specs/2026-12-05-runtime-contract.md`.

## Menjalankan

Dari root repo:

```bash
pnpm install
pnpm nx run-many -t build -p @loker/core @loker/contracts @loker/mailer @loker/plc-runtime
pnpm dev                                   # nx run @loker/web:dev
pnpm nx run-many -t typecheck lint test build -p @loker/web
```

Konfigurasi lewat environment (lihat `.env.example`, salin ke `.env.local`). Tidak ada secret yang wajib; di production `ADMIN_PASSWORD` tidak boleh berisi contoh. Set `PUBLIC_BASE_URL` ke alamat yang bisa dibuka HP (tautan lupa password). Database default `data/loker.db` di root repo, dibuat dan diisi enam loker saat pertama dibuka.

## Rute

```
app/
  (auth)/login/            masuk dan daftar (Server Actions), ?next=
  app/dashboard/           Status pengguna (barcode, loker) atau monitor admin
  app/account/             akun, barcode, ganti password
  app/admin/               Kelola: loker, pengguna (barcode baru), audit
  app/system/              Sistem: koneksi PLC, peta register, alat uji I/O
  api/lockers/[id]/unlock  POST buka pintu, khusus admin (sesi, origin; tanpa rate limit)
  api/commands/[id]        status perintah buka
  api/events               SSE dashboard
lib/server/                modul server: db, env, sesi, SSE, handler
lib/actions/               Server Actions (auth, akun, admin, PLC)
proxy.ts                   alihkan /app/* ke /login bila tanpa cookie sesi
```

Semua logika domain ada di `@loker/core`; web tidak menulis SQL. Tes: `pnpm nx run @loker/web:test` (vitest, database in-memory).
