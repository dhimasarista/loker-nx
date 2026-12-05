# @loker/web

Web fullstack loker-nx: UI pengguna dan admin, API, auth. Berasal dari starter `archmage-blackcorp-next-starter` (Next.js 16, React 19, Tailwind v4, shadcn/ui).

Web hanya dua halaman: `/login` (masuk dan daftar) dan `/app/dashboard`. Keduanya masih UI saja sampai Fase 2. Auth dan database masuk di Fase 2.

## Menjalankan

Dari root repo:

```bash
pnpm install
pnpm dev                           # nx run @loker/web:dev
pnpm nx run @loker/web:build
```

## Rute

```
app/
  (auth)/login/      masuk dan daftar (dua tab)
  app/dashboard/     dashboard pengguna
components/
  ui/                output shadcn, ubah lewat CLI
  auth/              kerangka halaman auth
```
