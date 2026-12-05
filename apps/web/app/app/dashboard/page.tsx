import { PageHeader } from "@/components/app/page-header";

export default function DashboardPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Loker kamu akan tampil di sini."
      />

      <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
        Belum ada loker.
      </div>
    </div>
  );
}
