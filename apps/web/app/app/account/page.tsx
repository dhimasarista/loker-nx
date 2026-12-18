import { KeyRound } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ROLE_LABEL, formatDateTime } from "@/lib/labels";
import { requireUser } from "@/lib/server/session";
import { ChangePasswordForm } from "./change-password-form";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await requireUser();

  return (
    <div className="space-y-8">
      <PageHeader title="Akun" description="Data akun dan password." />
      {user.mustChangePassword ? (
        <Alert variant="destructive">
          <KeyRound />
          <AlertTitle>Ganti password dulu</AlertTitle>
          <AlertDescription>
            Password kamu direset oleh admin. Buat password baru sebelum memakai
            loker.
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="grid gap-8 lg:grid-cols-2 lg:items-start">
        <dl className="grid gap-3 rounded-xl border bg-card p-4 shadow-xs">
          <div className="grid gap-1 sm:grid-cols-[8rem_1fr]">
            <dt className="text-sm text-muted-foreground">Nama</dt>
            <dd className="text-sm">{user.name}</dd>
          </div>
          <div className="grid gap-1 sm:grid-cols-[8rem_1fr]">
            <dt className="text-sm text-muted-foreground">Email</dt>
            <dd className="text-sm break-all">{user.email}</dd>
          </div>
          <div className="grid gap-1 sm:grid-cols-[8rem_1fr]">
            <dt className="text-sm text-muted-foreground">Peran</dt>
            <dd className="text-sm">{ROLE_LABEL[user.role]}</dd>
          </div>
          <div className="grid gap-1 sm:grid-cols-[8rem_1fr]">
            <dt className="text-sm text-muted-foreground">Terdaftar</dt>
            <dd className="text-sm">{formatDateTime(user.createdAt)}</dd>
          </div>
        </dl>
        <ChangePasswordForm />
      </div>
    </div>
  );
}
