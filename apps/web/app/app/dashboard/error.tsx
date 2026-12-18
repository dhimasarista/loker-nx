"use client";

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
    <div role="alert" className="max-w-xl rounded-xl border bg-card p-6">
      <h1 className="font-display text-2xl font-semibold">
        Data loker gagal dimuat
      </h1>
      <p className="mt-2 text-muted-foreground">
        Server tidak bisa membaca database loker saat ini. Coba muat lagi. Jika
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
      <Button type="button" className="mt-5" onClick={reset}>
        Muat lagi
      </Button>
    </div>
  );
}
