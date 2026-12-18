"use client";

import { TriangleAlert } from "lucide-react";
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
    <div className="max-w-2xl overflow-hidden rounded-xl border bg-card">
      <div className="flex items-start gap-3 border-b border-alert-ink/20 bg-alert px-5 py-4 text-alert-ink sm:px-6">
        <TriangleAlert aria-hidden className="mt-0.5 size-6 shrink-0" />
        <h2 className="font-display text-2xl font-semibold tracking-tight">
          Layar ini gagal dimuat.
        </h2>
      </div>
      <div className="px-5 py-5 sm:px-6">
        <p className="max-w-md leading-relaxed text-muted-foreground">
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
          <Button onClick={reset} className="h-11">
            Muat ulang
          </Button>
          <Button variant="outline" asChild className="h-11">
            <Link href="/app/dashboard">Ke dashboard</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
