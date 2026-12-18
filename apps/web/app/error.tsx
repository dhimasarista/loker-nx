"use client";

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
    <main className="reef flex min-h-screen items-center bg-background px-6 text-foreground">
      <div className="mx-auto w-full max-w-3xl">
        <h1 className="font-display text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
          Halaman gagal dimuat.
        </h1>
        <p className="mt-4 max-w-md leading-relaxed text-muted-foreground">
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
        <div className="mt-8 flex flex-wrap gap-3">
          <Button onClick={reset}>Muat ulang</Button>
          <Button variant="outline" asChild>
            <Link href="/login">Ke halaman masuk</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
