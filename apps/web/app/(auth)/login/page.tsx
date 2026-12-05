import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// UI only. Auth is wired up in Fase 2.
export default function LoginPage() {
  return (
    <AuthShell title="Masuk" description="Masuk dengan akun kamu">
      <form>
        <div className="grid gap-4">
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
              autoComplete="current-password"
              required
            />
          </div>
          <Button type="submit" className="mt-2 w-full" asChild>
            <Link href="/app/dashboard">Masuk</Link>
          </Button>
        </div>
        <p className="mt-4 text-center text-sm">
          Belum punya akun?{" "}
          <Link href="/register" className="underline underline-offset-4">
            Daftar
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}
