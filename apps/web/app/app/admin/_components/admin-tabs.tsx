"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ADMIN_TABS, type AdminTab } from "@/lib/admin-tabs";

const LABELS: Readonly<Record<AdminTab, string>> = {
  lockers: "Loker",
  users: "Pengguna",
  audit: "Audit",
};

/**
 * The tab lives in the URL (?tab=), so a refresh or a shared link lands on
 * the same table, and only that tab's rows are ever read from the database.
 * The tab highlights at once; the panel shows "Memuat" until the server has
 * rendered it.
 */
export function AdminTabs({
  active,
  children,
}: {
  active: AdminTab;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [selected, setSelected] = useState(active);
  const [seenActive, setSeenActive] = useState(active);
  const [, startTransition] = useTransition();

  if (active !== seenActive) {
    setSeenActive(active);
    setSelected(active);
  }

  const select = (value: string) => {
    const tab = value as AdminTab;
    setSelected(tab);
    const href = tab === "lockers" ? pathname : `${pathname}?tab=${tab}`;
    startTransition(() => router.replace(href, { scroll: false }));
  };

  return (
    <Tabs value={selected} onValueChange={select} className="gap-4">
      <TabsList>
        {ADMIN_TABS.map((tab) => (
          <TabsTrigger
            key={tab}
            value={tab}
            className="max-sm:h-11 max-sm:px-4"
          >
            {LABELS[tab]}
          </TabsTrigger>
        ))}
      </TabsList>
      {ADMIN_TABS.map((tab) => (
        <TabsContent key={tab} value={tab} className="space-y-6">
          {tab === active ? (
            children
          ) : (
            <p role="status" className="p-6 text-sm text-muted-foreground">
              Memuat...
            </p>
          )}
        </TabsContent>
      ))}
    </Tabs>
  );
}
