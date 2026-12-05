import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// UI only. Registration is wired up in Fase 2.
export default function RegisterPage() {
  return (
    <AuthShell title="Daftar" description="Buat akun untuk memakai loker">
      <form>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="name">Nama</Label>
            <Input id="name" type="text" autoComplete="name" required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              type="email"
              placeholder="nama@contoh.com"
              autoComplete="email"
              required
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              required
            />
          </div>
          <Button type="submit" className="mt-2 w-full" asChild>
            <Link href="/app/dashboard">Daftar</Link>
          </Button>
        </div>
        <p className="mt-4 text-center text-sm">
          Sudah punya akun?{" "}
          <Link href="/login" className="underline underline-offset-4">
            Masuk
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
