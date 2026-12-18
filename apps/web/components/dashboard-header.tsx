"use client";

import { LogOut } from "lucide-react";
import Link from "next/link";
import { ModeToggle } from "@/components/mode-toggle";
import { Logo } from "@/components/logo";
import { PlcStatus } from "@/components/plc-status";
import { Button } from "@/components/ui/button";
import { useWallMode } from "@/components/use-wall-mode";
import { logoutAction } from "@/lib/actions/auth-actions";
import { initials, type Identity } from "@/lib/identity";
import { ROLE_LABEL } from "@/lib/labels";

/**
 * Utility bar: the compact profile and Keluar. On phones it also carries the
 * logo, the PLC status and the theme button, which live in the rail on
 * wider screens.
 */
export function DashboardHeader({ user }: { user: Identity }) {
  const wall = useWallMode(user.role);
  if (wall) return null;

  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b bg-background px-4 sm:px-6 md:justify-end lg:px-10">
      <Link
        href="/app/dashboard"
        className="flex min-h-11 items-center rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none md:hidden"
      >
        <Logo className="text-2xl" />
      </Link>

      <div className="flex items-center gap-2 sm:gap-4">
        <div className="flex items-center gap-2 md:hidden">
          <PlcStatus layout="header" />
          <ModeToggle />
        </div>
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden
            className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-semibold text-primary-foreground"
          >
            {initials(user.name)}
          </span>
          <span className="hidden min-w-0 flex-col leading-tight sm:flex">
            <span className="max-w-[14rem] truncate text-sm font-semibold">
              {user.name}
            </span>
            <span className="max-w-[14rem] truncate text-xs text-muted-foreground">
              {ROLE_LABEL[user.role]} · {user.email}
            </span>
          </span>
          <span className="sr-only sm:hidden">
            Masuk sebagai {user.name}, {ROLE_LABEL[user.role]}
          </span>
        </div>
        <form action={logoutAction}>
          <Button type="submit" variant="outline" className="h-10">
            <LogOut aria-hidden />
            <span>Keluar</span>
          </Button>
        </form>
      </div>
    </header>
  );
}
