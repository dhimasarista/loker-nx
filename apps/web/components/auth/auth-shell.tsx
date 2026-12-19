import Link from "next/link";
import { CircuitDecor } from "@/components/auth/circuit-decor";
import { Logo } from "@/components/logo";

type AuthShellProps = {
  title: string;
  description: React.ReactNode;
  children: React.ReactNode;
};

/**
 * One centred card on the dark hero ground, in both themes. The wiring in the
 * corners is decoration and only shows from the md breakpoint up.
 */
export function AuthShell({ title, description, children }: AuthShellProps) {
  return (
    <main className="relative grid min-h-svh place-items-center overflow-hidden bg-hero px-4 py-8 text-hero-foreground">
      <CircuitDecor />
      <div className="relative w-full max-w-md rounded-2xl border border-hero-border bg-hero-raised p-6 sm:p-8">
        <Link
          href="/login"
          className="mx-auto flex size-12 items-center justify-center rounded-xl border border-hero-border bg-hero outline-none focus-visible:ring-2 focus-visible:ring-hero-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-hero-raised"
        >
          <Logo variant="mark" className="text-2xl" />
        </Link>
        <h1 className="mt-5 text-center font-display text-2xl font-semibold tracking-tight">
          {title}
        </h1>
        <div className="mt-2 text-center text-sm text-hero-muted">
          {description}
        </div>
        <div className="mt-6">{children}</div>
      </div>
    </main>
  );
}
