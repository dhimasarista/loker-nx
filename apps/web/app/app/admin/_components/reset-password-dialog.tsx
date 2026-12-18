"use client";

import { startTransition, useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { resetUserPasswordAction } from "@/lib/actions/admin-actions";
import { IDLE_STATE } from "@/lib/action-state";
import type { TempPasswordState } from "@/lib/server/account-service";

/**
 * Two steps in one dialog: confirm, then show the temporary password once.
 * Closing the dialog forgets it; a new reset is the only way to see one again.
 */
export function ResetPasswordDialog({
  userId,
  email,
}: {
  userId: string;
  email: string;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [state, dispatch, pending] = useActionState<
    TempPasswordState,
    FormData
  >(resetUserPasswordAction, IDLE_STATE);
  const [shownFor, setShownFor] = useState<TempPasswordState | null>(null);
  const issued = state.status === "issued" && shownFor !== state ? state : null;

  const reset = () => {
    const formData = new FormData();
    formData.set("userId", userId);
    setCopied(false);
    startTransition(() => dispatch(formData));
  };

  const close = (next: boolean) => {
    setOpen(next);
    if (!next) setShownFor(state);
  };

  const copy = async () => {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.tempPassword);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          Reset password
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reset password {email}</DialogTitle>
          <DialogDescription>
            {issued
              ? "Berikan password sementara ini ke pengguna. Password hanya tampil sekali dan wajib diganti saat masuk."
              : "Sistem membuat password sementara. Pengguna dikeluarkan dari semua perangkat dan harus mengganti password saat masuk berikutnya."}
          </DialogDescription>
        </DialogHeader>
        {issued ? (
          <div className="grid gap-2">
            <code className="rounded-md border bg-muted px-3 py-2 text-center font-mono text-lg tracking-wider select-all">
              {issued.tempPassword}
            </code>
            <Button type="button" variant="outline" onClick={() => void copy()}>
              {copied ? "Tersalin" : "Salin"}
            </Button>
          </div>
        ) : null}
        {state.status === "error" ? (
          <p role="alert" className="text-sm text-destructive">
            {state.message}
          </p>
        ) : null}
        <DialogFooter>
          {issued ? (
            <Button type="button" onClick={() => close(false)}>
              Selesai
            </Button>
          ) : (
            <Button type="button" onClick={reset} disabled={pending}>
              {pending ? "Memproses..." : "Buat password sementara"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
