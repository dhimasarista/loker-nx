# @loker/web

Web fullstack loker-nx: UI pengguna dan admin, API, auth. Berasal dari starter `archmage-blackcorp-next-starter` (Next.js 16, React 19, Tailwind v4, shadcn/ui).

Dua halaman: `/login` (masuk dan daftar) dan `/app/dashboard` (pengguna, plus bagian admin untuk role admin). Kontrak HTTP, cookie, dan SSE ada di `docs/superpowers/specs/2026-12-05-runtime-contract.md`.

## Menjalankan

Dari root repo:

```bash
pnpm install
pnpm nx run-many -t build -p @loker/core @loker/signed-token @loker/contracts
pnpm dev                                   # nx run @loker/web:dev
pnpm nx run-many -t typecheck lint test build -p @loker/web
```

Konfigurasi lewat environment (lihat `.env.example`, salin ke `.env.local`). Di development, `PRESENCE_SECRET` punya nilai bawaan khusus dev; di production wajib diisi (minimal 32 karakter). Set `PUBLIC_BASE_URL` ke alamat yang bisa dibuka HP. Database default `data/loker.db` di root repo, dibuat dan diisi loker contoh saat pertama dibuka.

## Rute

```
app/
  (auth)/login/            masuk dan daftar (Server Actions), ?next=
  app/dashboard/           dashboard pengguna dan admin
  api/lockers/[id]/unlock  POST buka pintu (sesi, origin, presence, rate limit)
  api/commands/[id]        status perintah buka
  api/events               SSE dashboard
lib/server/                modul server: db, env, sesi, presence, SSE, handler
lib/actions/               Server Actions (auth, loker, admin)
proxy.ts                   alihkan /app/* ke /login bila tanpa cookie sesi
```

Semua logika domain ada di `@loker/core`; web tidak menulis SQL. Tes: `pnpm nx run @loker/web:test` (vitest, database in-memory).
