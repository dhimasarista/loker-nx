"use client";

import { LogOut } from "lucide-react";
import * as React from "react";
import { ModeToggle } from "@/components/mode-toggle";
import { Button } from "@/components/ui/button";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { useWallMode } from "@/components/use-wall-mode";
import { logoutAction } from "@/lib/actions/auth-actions";
import { initials, type Identity } from "@/lib/identity";
import { cn } from "@/lib/utils";

const SCROLL_THRESHOLD_PX = 20;

export function DashboardHeader({ user }: { user: Identity }) {
  const [scrolled, setScrolled] = React.useState(false);
  const wall = useWallMode(user.role);

  React.useEffect(() => {
    const handleScroll = () =>
      setScrolled(window.scrollY > SCROLL_THRESHOLD_PX);
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  if (wall) return null;

  return (
    <header
      className={cn(
        "sticky top-0 z-50 flex h-20 shrink-0 items-center justify-between px-4 transition-all duration-300 sm:px-8",
        scrolled
          ? "mt-0 border-b border-border bg-background/80 shadow-xs backdrop-blur-md"
          : "mt-2 border-b-0 bg-transparent",
      )}
    >
      <SidebarTrigger className="text-muted-foreground hover:text-foreground" />

      <div className="flex items-center gap-3 sm:gap-6">
        <div className="hidden sm:block">
          <ModeToggle />
        </div>
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
            {initials(user.name)}
          </div>
          <div className="hidden flex-col text-sm md:flex">
            <span className="leading-none font-semibold text-foreground">
              {user.name}
            </span>
            <span className="mt-1 text-xs text-muted-foreground">
              {user.email}
            </span>
          </div>
        </div>
        <form action={logoutAction}>
          <Button type="submit" variant="outline" size="sm">
            <LogOut className="h-4 w-4" />
            <span>Keluar</span>
          </Button>
        </form>
      </div>
    </header>
  );
}
