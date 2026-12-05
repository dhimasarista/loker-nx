import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AdminData } from "@/lib/server/dashboard-data";
import { AdminLockersTable } from "./admin-lockers-table";
import { AdminUsersTable } from "./admin-users-table";
import { AuditTable } from "./audit-table";
import { CreateLockerForm } from "./create-locker-form";

export function AdminPanel({
  data,
  currentUserId,
}: {
  data: AdminData;
  currentUserId: string;
}) {
  const userOptions = data.users.map((user) => ({
    id: user.id,
    label: `${user.name} (${user.email})`,
  }));

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold">Admin</h2>
      <Tabs defaultValue="lockers" className="gap-4">
        <TabsList>
          <TabsTrigger value="lockers">Loker</TabsTrigger>
          <TabsTrigger value="users">Pengguna</TabsTrigger>
          <TabsTrigger value="audit">Audit</TabsTrigger>
        </TabsList>
        <TabsContent value="lockers" className="space-y-6">
          <div className="rounded-xl border bg-card shadow-xs">
            <AdminLockersTable lockers={data.lockers} users={userOptions} />
          </div>
          <CreateLockerForm />
        </TabsContent>
        <TabsContent value="users">
          <div className="rounded-xl border bg-card shadow-xs">
            <AdminUsersTable users={data.users} currentUserId={currentUserId} />
          </div>
        </TabsContent>
        <TabsContent value="audit">
          <div className="rounded-xl border bg-card shadow-xs">
            <AuditTable entries={data.audit} />
          </div>
        </TabsContent>
      </Tabs>
    </section>
  );
}
