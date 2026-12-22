"use client";

import { Menu, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import {
  isActive,
  itemsFor,
  NavLink,
  ThemeButton,
} from "@/components/app-sidebar";
import { useRail } from "@/components/rail-context";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import type { Identity } from "@/lib/identity";
import { usePathname } from "next/navigation";

/**
 * The menu button in the header: on a wide screen it narrows or widens the
 * rail, on a phone it opens the menu drawer.
 */
export function RailToggle() {
  const { open, toggle, drawerOpen, setDrawerOpen } = useRail();
  const DesktopIcon = open ? PanelLeftClose : PanelLeftOpen;
  const desktopLabel = open ? "Ciutkan menu" : "Lebarkan menu";

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="hidden size-10 md:inline-flex"
        onClick={toggle}
        aria-expanded={open}
        aria-label={desktopLabel}
        title={desktopLabel}
      >
        <DesktopIcon aria-hidden className="size-5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-10 md:hidden"
        onClick={() => setDrawerOpen(true)}
        aria-expanded={drawerOpen}
        aria-haspopup="dialog"
        data-rail-drawer-button
        aria-label="Buka menu"
        title="Buka menu"
      >
        <Menu aria-hidden className="size-5" />
      </Button>
    </>
  );
}

/** Phone drawer with the same destinations as the rail. */
export function MobileMenu({ role }: { role: Identity["role"] }) {
  const { drawerOpen, setDrawerOpen } = useRail();
  const pathname = usePathname();

  return (
    <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
      <SheetContent
        side="left"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          document
            .querySelector<HTMLElement>("[data-rail-drawer-button]")
            ?.focus();
        }}
        className="w-72 gap-0 border-hero-border bg-hero p-0 text-hero-foreground md:hidden"
      >
        <SheetTitle className="px-5 pt-5 pb-1 text-hero-foreground">
          Menu
        </SheetTitle>
        <SheetDescription className="sr-only">
          Pilih halaman yang ingin dibuka.
        </SheetDescription>
        <nav aria-label="Menu" className="flex flex-col gap-1.5 p-3">
          {itemsFor(role).map((item) => (
            <NavLink
              key={item.url}
              item={item}
              active={isActive(pathname, item.url)}
              row
              className="h-12 justify-start"
              onNavigate={() => setDrawerOpen(false)}
            />
          ))}
        </nav>
        <div className="mt-auto border-t border-hero-border p-3">
          <ThemeButton row />
        </div>
      </SheetContent>
    </Sheet>
  );
}
