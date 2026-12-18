"use client";

import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Shown in place of the monitor or the personal view when loading fails. */
export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div
      role="alert"
      className="max-w-xl overflow-hidden rounded-xl border bg-card"
    >
      <div className="flex items-start gap-3 border-b border-alert-ink/20 bg-alert px-5 py-4 text-alert-ink sm:px-6">
        <TriangleAlert aria-hidden className="mt-0.5 size-6 shrink-0" />
        <h1 className="font-display text-2xl font-semibold">
          Data loker gagal dimuat
        </h1>
      </div>
      <div className="px-5 py-5 sm:px-6">
        <p className="text-muted-foreground">
          Server tidak bisa membaca database loker saat ini. Muat lagi. Jika
          tetap gagal, periksa log server
          {error.digest ? (
            <>
              {" "}
              dan cari kode{" "}
              <code className="font-mono text-foreground">{error.digest}</code>
            </>
          ) : null}
          .
        </p>
        <Button type="button" className="mt-5 h-11" onClick={reset}>
          Muat lagi
        </Button>
      </div>
    </div>
  );
}
