import Link from "next/link";
import Image from "next/image";

type AuthShellProps = {
  title: string;
  description: string;
  children: React.ReactNode;
};

export function AuthShell({ title, description, children }: AuthShellProps) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted/30 p-6 md:p-10">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <Link
          href="/"
          className="flex items-center gap-3 self-center font-medium"
        >
          <Image
            src="/assets/logo.svg"
            alt="Logo Loker"
            width={36}
            height={36}
            className="h-9 w-9 object-contain"
          />
          <span className="text-xl leading-none font-bold tracking-tight">
            Loker
          </span>
        </Link>
        <div className="rounded-xl border border-border/50 bg-card text-card-foreground shadow-xs">
          <div className="flex flex-col space-y-1.5 p-6 pb-4">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
          <div className="p-6 pt-0">{children}</div>
        </div>
      </div>
    </div>
  );
}
