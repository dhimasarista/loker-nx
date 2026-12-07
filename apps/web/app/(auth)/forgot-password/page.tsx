import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { ForgotPasswordForm } from "./forgot-password-form";

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  return (
    <AuthShell
      title="Lupa password"
      description="Masukkan email akunmu. Kami kirim tautan untuk membuat password baru."
    >
      <ForgotPasswordForm />
      <p className="mt-4 text-center text-sm text-muted-foreground">
        <Link href="/login" className="underline-offset-4 hover:underline">
          Kembali ke halaman masuk
        </Link>
      </p>
    </AuthShell>
  );
}
