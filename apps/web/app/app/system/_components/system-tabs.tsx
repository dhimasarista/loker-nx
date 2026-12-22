"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SYSTEM_TABS, type SystemTab } from "@/lib/system-tabs";

const LABELS: Readonly<Record<SystemTab, string>> = {
  connection: "Koneksi PLC",
  lockers: "Loker",
  test: "Uji PLC",
  help: "Bantuan HMI",
};

/**
 * One group per tab, the tab in the URL (?tab=) so a refresh or a link lands
 * on the same group. Switching is a client navigation (no full reload); only
 * the open tab is rendered by the server.
 */
export function SystemTabs({
  active,
  children,
}: {
  active: SystemTab;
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
    const tab = value as SystemTab;
    setSelected(tab);
    const href = tab === "connection" ? pathname : `${pathname}?tab=${tab}`;
    startTransition(() => router.replace(href, { scroll: false }));
  };

  return (
    <Tabs value={selected} onValueChange={select} className="gap-4">
      <div className="max-w-full overflow-x-auto">
        <TabsList>
          {SYSTEM_TABS.map((tab) => (
            <TabsTrigger
              key={tab}
              value={tab}
              className="max-sm:h-11 max-sm:px-4"
            >
              {LABELS[tab]}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {SYSTEM_TABS.map((tab) => (
        <TabsContent key={tab} value={tab} className="min-w-0 space-y-6">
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
