"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="rounded-xl border bg-card p-8">
      <h2 className="text-2xl font-bold tracking-tight">
        Layar ini gagal dimuat.
      </h2>
      <p className="mt-3 max-w-md leading-relaxed text-muted-foreground">
        Server mengembalikan error. Muat ulang dulu. Kalau berulang, cari
        {error.digest ? (
          <>
            {" "}
            kode{" "}
            <code className="font-mono text-sm text-foreground">
              {error.digest}
            </code>{" "}
            di
          </>
        ) : (
          " errornya di"
        )}{" "}
        log server.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button onClick={reset}>Muat ulang</Button>
        <Button variant="outline" asChild>
          <Link href="/app/dashboard">Ke dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
