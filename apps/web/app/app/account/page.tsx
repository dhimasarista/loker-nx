import { KeyRound } from "lucide-react";
import { BarcodeCard } from "@/components/app/barcode-card";
import { PageHeader } from "@/components/app/page-header";
import { StatusChip } from "@/components/app/status-chip";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { initials } from "@/lib/identity";
import { ROLE_LABEL, formatDateTime } from "@/lib/labels";
import { requireUser } from "@/lib/server/session";
import { ChangePasswordForm } from "./change-password-form";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await requireUser();

  return (
    <div className="space-y-6 lg:space-y-8">
      <PageHeader
        title="Akun"
        description="Data akun, barcode, dan password."
      />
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
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:items-stretch">
        <section
          aria-label="Profil"
          className="overflow-hidden rounded-xl border bg-card"
        >
          <div className="flex items-center gap-4 border-b bg-inset px-4 py-5 sm:px-5">
            <span
              aria-hidden
              className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-primary font-display text-xl font-semibold text-primary-foreground"
            >
              {initials(user.name)}
            </span>
            <div className="min-w-0">
              <p className="font-display text-xl font-semibold break-words">
                {user.name}
              </p>
              <StatusChip tone="neutral" className="mt-1">
                {ROLE_LABEL[user.role]}
              </StatusChip>
            </div>
          </div>
          <dl className="divide-y">
            {user.nim ? (
              <div className="grid gap-1 px-4 py-3 sm:px-5">
                <dt className="text-sm text-muted-foreground">NIM</dt>
                <dd className="break-all tabular-nums">{user.nim}</dd>
              </div>
            ) : null}
            {user.email ? (
              <div className="grid gap-1 px-4 py-3 sm:px-5">
                <dt className="text-sm text-muted-foreground">Email</dt>
                <dd className="break-all">{user.email}</dd>
              </div>
            ) : null}
            <div className="grid gap-1 px-4 py-3 sm:px-5">
              <dt className="text-sm text-muted-foreground">Terdaftar</dt>
              <dd className="tabular-nums">{formatDateTime(user.createdAt)}</dd>
            </div>
          </dl>
        </section>
        <ChangePasswordForm />
      </div>
      <div className="lg:max-w-xl">
        <BarcodeCard barcode={user.barcode} name={user.name} />
      </div>
    </div>
  );
}
