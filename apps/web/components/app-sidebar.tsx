"use client";

import {
  Cpu,
  LayoutDashboard,
  SlidersHorizontal,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type * as React from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";
import { useWallMode } from "@/components/use-wall-mode";
import { initials, type Identity } from "@/lib/identity";
import { ROLE_LABEL } from "@/lib/labels";

const MENU = [
  {
    title: "Dashboard",
    url: "/app/dashboard",
    icon: LayoutDashboard,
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
] as const;

type AppSidebarProps = React.ComponentProps<typeof Sidebar> & {
  user: Identity;
};

export function AppSidebar({ user, ...props }: AppSidebarProps) {
  const pathname = usePathname();
  const wall = useWallMode(user.role);
  const avatar = initials(user.name);

  if (wall) return null;

  return (
    <Sidebar
      collapsible="icon"
      {...props}
      className="border-r-0 bg-background/50"
    >
      <SidebarHeader className="px-3 pt-5 pb-4 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:p-2">
        <div className="w-full group-data-[collapsible=icon]:hidden">
          <div className="flex items-center gap-3 overflow-hidden rounded-xl border border-border/70 bg-card/70 p-3 shadow-xs">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary">
              <span className="text-xs font-bold text-primary-foreground">
                {avatar}
              </span>
            </div>
            <div className="flex min-w-0 flex-col">
              <span className="block truncate text-sm font-bold text-foreground">
                {user.name}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {user.email}
              </span>
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                {ROLE_LABEL[user.role]}
              </span>
            </div>
          </div>
        </div>
        <div className="mt-1 hidden aspect-square size-10 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary shadow-xs group-data-[collapsible=icon]:flex">
          <span className="text-[10px] font-bold text-primary-foreground">
            {avatar}
          </span>
        </div>
      </SidebarHeader>

      <SidebarContent className="flex scrollbar-none flex-col gap-6 px-2 pb-6">
        <SidebarGroup>
          <SidebarGroupLabel className="mb-2 text-xs font-semibold tracking-wider text-muted-foreground/60 group-data-[collapsible=icon]:hidden">
            MENU
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              {MENU.filter(
                (item) => !item.adminOnly || user.role === "admin",
              ).map((item) => {
                const isActive =
                  pathname === item.url || pathname.startsWith(`${item.url}/`);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={isActive}
                      tooltip={item.title}
                      className={`h-11 px-4 font-medium transition-all group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:!h-12 group-data-[collapsible=icon]:!w-12 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:!px-0 hover:bg-transparent hover:text-foreground ${
                        isActive
                          ? "relative bg-transparent font-semibold text-foreground before:absolute before:top-1/2 before:left-0 before:h-2/3 before:w-1 before:-translate-y-1/2 before:rounded-r-full before:bg-primary"
                          : "bg-transparent text-muted-foreground/80 hover:text-foreground"
                      }`}
                    >
                      <Link href={item.url} className="flex items-center gap-3">
                        <item.icon
                          className={`h-5 w-5 shrink-0 ${isActive ? "text-primary" : "text-muted-foreground/80"}`}
                        />
                        <span className="group-data-[collapsible=icon]:hidden">
                          {item.title}
                        </span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarRail />
    </Sidebar>
  );
}
