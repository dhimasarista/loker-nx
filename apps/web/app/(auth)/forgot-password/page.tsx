import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotPasswordForm } from "./forgot-password-form";

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  return (
    <AuthShell
      title="Lupa password"
      description="Masukkan email akunmu. Kami kirim tautan untuk membuat password baru. Akun yang hanya memakai NIM: hubungi admin."
    >
      <ForgotPasswordForm />
      <p className="mt-2 text-center text-sm text-hero-muted">
        <Link
          href="/login"
          className="inline-flex min-h-11 items-center underline-offset-4 hover:text-hero-foreground hover:underline"
        >
          Kembali ke halaman masuk
        </Link>
      </p>
    </AuthShell>
  );
}
