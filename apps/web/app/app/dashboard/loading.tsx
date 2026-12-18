import { Skeleton } from "@/components/ui/skeleton";

const TILES = Array.from({ length: 12 }, (_, i) => i);

/** Static blocks in the shape of the page; no pulse, the wait is short. */
export default function DashboardLoading() {
  return (
    <div className="space-y-6" aria-busy="true">
      <p role="status" className="text-muted-foreground">
        Memuat data loker...
      </p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {TILES.slice(0, 4).map((i) => (
          <Skeleton key={i} className="h-28 animate-none rounded-xl" />
        ))}
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-2 rounded-xl bg-hero p-4">
        {TILES.map((i) => (
          <Skeleton
            key={i}
            className="h-24 animate-none rounded-xl bg-hero-raised"
          />
        ))}
      </div>
    </div>
  );
}
