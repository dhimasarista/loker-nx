"use client";

import {
  Cpu,
  LayoutGrid,
  Moon,
  SlidersHorizontal,
  Sun,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "@/components/logo";
import { useWallMode } from "@/components/use-wall-mode";
import type { Identity } from "@/lib/identity";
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

function itemsFor(role: Identity["role"]): readonly NavItem[] {
  return MENU.filter((item) => !item.adminOnly || role === "admin");
}

function isActive(pathname: string, url: string): boolean {
  return pathname === url || pathname.startsWith(`${url}/`);
}

/** Icon over label; the active item is a filled light block on the dark rail. */
function NavLink({
  item,
  active,
  className,
}: {
  item: NavItem;
  active: boolean;
  className?: string;
}) {
  return (
    <Link
      href={item.url}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex flex-col items-center justify-center gap-1 rounded-lg text-xs font-medium transition-colors",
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

function ThemeButton() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const current = theme === "system" ? resolvedTheme : theme;
  const dark = current === "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(dark ? "light" : "dark")}
      className={cn(
        "flex w-[4.5rem] flex-col items-center gap-1 rounded-lg py-2.5 text-xs font-medium text-hero-muted transition-colors hover:bg-hero-raised hover:text-hero-foreground",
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

/** Desktop navigation: a narrow dark rail on md and up. */
export function AppSidebar({ user }: { user: Identity }) {
  const pathname = usePathname();
  const wall = useWallMode(user.role);
  if (wall) return null;

  return (
    <div className="hidden w-[5.5rem] shrink-0 border-r border-hero-border bg-hero md:block">
      <nav
        aria-label="Menu utama"
        className="sticky top-0 flex h-svh flex-col items-center gap-6 py-4 text-hero-foreground"
      >
        <Link
          href="/app/dashboard"
          aria-label="Loker, ke dashboard"
          className={cn(
            "flex size-11 items-center justify-center rounded-lg",
            RAIL_FOCUS,
          )}
        >
          <Logo variant="mark" className="text-4xl" />
        </Link>
        <ul className="flex flex-col gap-1.5">
          {itemsFor(user.role).map((item) => (
            <li key={item.url}>
              <NavLink
                item={item}
                active={isActive(pathname, item.url)}
                className="w-[4.5rem] py-2.5"
              />
            </li>
          ))}
        </ul>
        <div className="mt-auto">
          <ThemeButton />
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
