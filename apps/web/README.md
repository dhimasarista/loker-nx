# @loker/web

Web fullstack loker-nx: UI pengguna dan admin, API, auth. Berasal dari starter `archmage-blackcorp-next-starter` (Next.js 16, React 19, Tailwind v4, shadcn/ui).

Status Fase 0: login, registrasi, dan dashboard masih UI saja. Auth dan database masuk di Fase 2.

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
  (auth)/login/      masuk
  (auth)/register/   daftar
  app/dashboard/     dashboard pengguna
  app/settings/      pengaturan (layout saja)
components/
  ui/                output shadcn, ubah lewat CLI
  auth/              kerangka halaman auth
```
