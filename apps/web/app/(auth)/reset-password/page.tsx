import { isPasswordResetUsable } from "@loker/core";
import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { dbReady } from "@/lib/server/db";
import { ResetPasswordForm } from "./reset-password-form";

export const dynamic = "force-dynamic";

type ResetPasswordPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps) {
  const raw = (await searchParams).t;
  const token = (Array.isArray(raw) ? raw[0] : raw) ?? "";
  const usable =
    token.length > 0 &&
    isPasswordResetUsable(await dbReady(), token, new Date());

  return (
    <AuthShell
      title="Password baru"
      description="Buat password baru untuk akunmu."
    >
      {usable ? (
        <ResetPasswordForm token={token} />
      ) : (
        <Alert variant="destructive">
          <AlertDescription>
            <p>
              Tautan tidak berlaku atau sudah dipakai. Minta tautan baru dari
              halaman{" "}
              <Link href="/forgot-password" className="underline">
                lupa password
              </Link>
              .
            </p>
          </AlertDescription>
        </Alert>
      )}
    </AuthShell>
  );
}
