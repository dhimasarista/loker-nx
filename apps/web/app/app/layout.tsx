import { AppSidebar, BottomNav } from "@/components/app-sidebar";
import { DashboardHeader } from "@/components/dashboard-header";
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
    <div className="flex min-h-svh bg-background">
      <AppSidebar user={identity} />
      <div className="flex min-w-0 flex-1 flex-col">
        <DashboardHeader user={identity} />
        <main className="w-full flex-1 px-4 pt-5 pb-28 sm:px-6 md:pb-10 lg:px-10 lg:pt-8">
          {children}
        </main>
      </div>
      <BottomNav user={identity} />
    </div>
  );
}
