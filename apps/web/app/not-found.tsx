import Link from "next/link";
import { BackButton } from "@/components/go-back";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-svh items-center bg-background px-4 py-10 text-foreground sm:px-8">
      <div className="mx-auto grid w-full max-w-4xl items-center gap-8 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] md:gap-12">
        {/* A striped locker cell: the "off" state, an address with nothing behind it. */}
        <div
          aria-hidden
          className="flex aspect-[4/5] w-40 flex-col justify-between rounded-xl border border-dashed border-border-strong bg-card hatch p-4 text-muted-foreground md:w-full"
        >
          <span className="font-display text-6xl leading-none font-semibold text-foreground md:text-7xl">
            404
          </span>
          <span className="text-sm font-semibold">Kosong</span>
        </div>
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
            Halaman tidak ditemukan.
          </h1>
          <p className="mt-3 max-w-md leading-relaxed text-muted-foreground">
            Alamatnya mungkin salah ketik, atau halamannya sudah dihapus. Masuk
            lagi untuk membuka dashboard.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild className="h-11">
              <Link href="/login">Ke halaman masuk</Link>
            </Button>
            <BackButton />
          </div>
        </div>
      </div>
    </main>
  );
}
