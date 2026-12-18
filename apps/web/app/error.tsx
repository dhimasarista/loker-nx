"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-svh items-center bg-background px-4 py-10 text-foreground sm:px-8">
      <div className="mx-auto w-full max-w-2xl overflow-hidden rounded-xl border bg-card">
        <div className="flex items-start gap-3 border-b border-alert-ink/20 bg-alert px-5 py-4 text-alert-ink sm:px-6">
          <TriangleAlert aria-hidden className="mt-1 size-6 shrink-0" />
          <h1 className="font-display text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
            Halaman gagal dimuat.
          </h1>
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
              <Link href="/login">Ke halaman masuk</Link>
            </Button>
          </div>
        </div>
      </div>
    </main>
  );
}
