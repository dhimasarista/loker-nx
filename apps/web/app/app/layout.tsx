import { AppSidebar } from "@/components/app-sidebar";
import { DashboardHeader } from "@/components/dashboard-header";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { requireUser } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  const identity = { name: user.name, email: user.email, role: user.role };

  return (
    <SidebarProvider>
      <AppSidebar user={identity} />
      <SidebarInset className="min-w-0 bg-zinc-50 dark:bg-zinc-950/50">
        <DashboardHeader user={identity} />
        <main className="mx-auto h-full w-full flex-1 overflow-hidden p-4 sm:p-8">
          {children}
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
