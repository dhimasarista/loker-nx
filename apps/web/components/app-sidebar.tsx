"use client";

import {
  Cpu,
  LayoutGrid,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  SlidersHorizontal,
  Sun,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/logo";
import { useWallMode } from "@/components/use-wall-mode";
import type { Identity } from "@/lib/identity";
import { RAIL_COOKIE } from "@/lib/rail";
import { cn } from "@/lib/utils";

type NavItem = {
  readonly title: string;
  readonly url: string;
  /** Grid = the locker map, sliders = settings, CPU = the PLC side, person = own account. */
  readonly icon: LucideIcon;
  readonly adminOnly: boolean;
};

const MENU: readonly NavItem[] = [
  {
    title: "Dashboard",
    url: "/app/dashboard",
    icon: LayoutGrid,
    adminOnly: false,
  },
  {
    title: "Kelola",
    url: "/app/admin",
    icon: SlidersHorizontal,
    adminOnly: true,
  },
  { title: "Sistem", url: "/app/system", icon: Cpu, adminOnly: true },
  { title: "Akun", url: "/app/account", icon: UserRound, adminOnly: false },
];

const RAIL_FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-hero-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-hero";

/** Users land on their barcode and locker status; admins on the monitor. */
function itemsFor(role: Identity["role"]): readonly NavItem[] {
  return MENU.filter((item) => !item.adminOnly || role === "admin").map(
    (item) =>
      role !== "admin" && item.url === "/app/dashboard"
        ? { ...item, title: "Status" }
        : item,
  );
}

function isActive(pathname: string, url: string): boolean {
  return pathname === url || pathname.startsWith(`${url}/`);
}

const YEAR_SECONDS = 60 * 60 * 24 * 365;

/**
 * Icon over label (collapsed rail, bottom bar) or icon beside label
 * (expanded rail); the active item is a filled light block on the dark rail.
 */
function NavLink({
  item,
  active,
  row = false,
  className,
}: {
  item: NavItem;
  active: boolean;
  row?: boolean;
  className?: string;
}) {
  return (
    <Link
      href={item.url}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center justify-center rounded-lg font-medium transition-colors",
        row ? "gap-3 px-3 text-sm" : "flex-col gap-1 text-xs",
        RAIL_FOCUS,
        active
          ? "bg-hero-foreground text-hero"
          : "text-hero-muted hover:bg-hero-raised hover:text-hero-foreground",
        className,
      )}
    >
      <item.icon aria-hidden className="size-5" strokeWidth={2.25} />
      {item.title}
    </Link>
  );
}

function ThemeButton({ row }: { row: boolean }) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const current = theme === "system" ? resolvedTheme : theme;
  const dark = current === "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(dark ? "light" : "dark")}
      className={cn(
        "flex items-center rounded-lg font-medium text-hero-muted transition-colors hover:bg-hero-raised hover:text-hero-foreground",
        row
          ? "h-11 w-full gap-3 px-3 text-sm"
          : "w-[4.5rem] flex-col gap-1 py-2.5 text-xs",
        RAIL_FOCUS,
      )}
    >
      <Sun aria-hidden className="size-5 dark:hidden" strokeWidth={2.25} />
      <Moon
        aria-hidden
        className="hidden size-5 dark:block"
        strokeWidth={2.25}
      />
      <span>
        Tema<span className="sr-only">, ganti ke tema lain</span>
      </span>
    </button>
  );
}

/**
 * Desktop navigation on md and up: a dark rail the user can collapse to icons
 * (5.5rem) or expand to icons with labels (15rem). The choice is kept in a
 * cookie so a reload does not flip it.
 */
export function AppSidebar({
  user,
  initialOpen,
}: {
  user: Identity;
  initialOpen: boolean;
}) {
  const pathname = usePathname();
  const wall = useWallMode(user.role);
  const [open, setOpen] = useState(initialOpen);
  if (wall) return null;

  function toggle() {
    const next = !open;
    setOpen(next);
    document.cookie = `${RAIL_COOKIE}=${next ? "open" : "closed"}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`;
  }

  const ToggleIcon = open ? PanelLeftClose : PanelLeftOpen;
  return (
    <div
      className={cn(
        "hidden shrink-0 border-r border-hero-border bg-hero transition-[width] duration-200 motion-reduce:transition-none md:block",
        open ? "w-60" : "w-[5.5rem]",
      )}
    >
      <nav
        aria-label="Menu utama"
        className={cn(
          "sticky top-0 flex h-svh flex-col gap-6 py-4 text-hero-foreground",
          open ? "px-3" : "items-center",
        )}
      >
        <div
          className={cn(
            "flex items-center",
            open ? "justify-between pl-2" : "flex-col gap-3",
          )}
        >
          <Link
            href="/app/dashboard"
            aria-label="SIMAS LOKER, ke dashboard"
            className={cn(
              "flex h-11 items-center justify-center rounded-lg",
              open ? "px-1" : "size-11",
              RAIL_FOCUS,
            )}
          >
            <Logo
              variant={open ? "word" : "mark"}
              className={open ? "text-2xl" : "text-4xl"}
            />
          </Link>
          <button
            type="button"
            onClick={toggle}
            aria-expanded={open}
            aria-label={open ? "Ciutkan menu" : "Lebarkan menu"}
            className={cn(
              "flex size-11 items-center justify-center rounded-lg text-hero-muted transition-colors hover:bg-hero-raised hover:text-hero-foreground",
              RAIL_FOCUS,
            )}
          >
            <ToggleIcon aria-hidden className="size-5" strokeWidth={2.25} />
          </button>
        </div>
        <ul className={cn("flex flex-col gap-1.5", open && "w-full")}>
          {itemsFor(user.role).map((item) => (
            <li key={item.url}>
              <NavLink
                item={item}
                active={isActive(pathname, item.url)}
                row={open}
                className={
                  open ? "h-11 w-full justify-start" : "w-[4.5rem] py-2.5"
                }
              />
            </li>
          ))}
        </ul>
        <div className={cn("mt-auto flex flex-col gap-1.5", open && "w-full")}>
          <ThemeButton row={open} />
        </div>
      </nav>
    </div>
  );
}

/**
 * Phone navigation: the same two to four destinations in a bottom bar, one
 * thumb tap away. The page reserves its height (pb-24 on main).
 */
export function BottomNav({ user }: { user: Identity }) {
  const pathname = usePathname();
  const wall = useWallMode(user.role);
  if (wall) return null;
  const items = itemsFor(user.role);

  return (
    <nav
      aria-label="Menu utama"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-hero-border bg-hero px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] text-hero-foreground md:hidden"
    >
      <ul
        className="grid gap-1.5"
        style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}
      >
        {items.map((item) => (
          <li key={item.url}>
            <NavLink
              item={item}
              active={isActive(pathname, item.url)}
              className="min-h-14 w-full py-1.5"
            />
          </li>
        ))}
      </ul>
    </nav>
  );
}
