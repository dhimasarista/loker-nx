"use client";

import { useState } from "react";
import type { MonitorData } from "@/lib/server/monitor-data";
import { cn } from "@/lib/utils";

/**
 * A line that arrives after the page loaded slides in once; the lines that
 * were already there at load stay still. Skipped under reduced motion.
 */
export function ActivityList({
  items,
  className,
}: {
  items: MonitorData["activity"];
  className?: string;
}) {
  const [initial] = useState(() => new Set(items.map((item) => item.id)));
  // "16 Des 16:15" is wider than "16:15"; one width keeps the verbs aligned.
  const withDate = items.some((item) => item.time.length > 5);
  return (
    <ol className={cn("divide-y", className)}>
      {items.map((item) => (
        <li
          key={item.id}
          className={cn(
            "flex items-baseline gap-4 py-2 leading-snug",
            !initial.has(item.id) &&
              "motion-safe:animate-in motion-safe:duration-300 motion-safe:fade-in-0 motion-safe:slide-in-from-top-1",
          )}
        >
          <span
            className={cn(
              "shrink-0 text-sm whitespace-nowrap text-muted-foreground tabular-nums",
              withDate ? "w-[11ch]" : "w-[5ch]",
            )}
          >
            {item.time}
          </span>
          <span>{item.text}</span>
        </li>
      ))}
    </ol>
  );
}
