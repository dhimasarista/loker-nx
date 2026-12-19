import Link from "next/link";
import { Logo } from "@/components/logo";

type AuthShellProps = {
  title: string;
  description: string;
  children: React.ReactNode;
};

/**
 * Split screen: the dark hero half carries the product,
 * the form sits on the page background. On phones the hero is a short band.
 */
export function AuthShell({ title, description, children }: AuthShellProps) {
  return (
    <div className="grid min-h-svh grid-rows-[auto_1fr] bg-background lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:grid-rows-1">
      <aside className="flex flex-col gap-6 bg-hero px-4 py-5 text-hero-foreground sm:px-8 lg:justify-between lg:px-12 lg:py-12">
        <Link
          href="/login"
          className="flex min-h-11 w-fit items-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-hero-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-hero"
        >
          <Logo className="text-3xl lg:text-5xl" />
        </Link>
        <p className="-mt-2 text-hero-muted lg:hidden">
          Pilih loker dan buka pintunya dari HP.
        </p>
        <div className="hidden max-w-md lg:block">
          <p className="font-display text-4xl leading-tight font-semibold xl:text-5xl">
            Pilih loker dan buka pintunya dari HP.
          </p>
          <p className="mt-4 text-lg text-hero-muted">
            Pindai QR di layar kiosk, masuk dengan akunmu, lalu pakai loker yang
            kosong selama yang kamu perlukan.
          </p>
        </div>
      </aside>
      <main className="flex items-start justify-center px-4 py-8 sm:px-8 sm:py-12 lg:items-center">
        <div className="w-full max-w-md">
          <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
            {title}
          </h1>
          <p className="mt-2 text-muted-foreground">{description}</p>
          <div className="mt-6 rounded-xl border bg-card p-4 sm:p-6">
            {children}
          </div>
        </div>
      </main>
    </div>
  );
}
