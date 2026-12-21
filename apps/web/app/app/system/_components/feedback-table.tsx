"use client";

import type { ExtraFeedbackInfo } from "@loker/core";
import { useEffect, useState } from "react";
import { StatusChip } from "@/components/app/status-chip";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime } from "@/lib/labels";

const REFRESH_MS = 2000;

type View = {
  readonly online: boolean;
  readonly entries: readonly ExtraFeedbackInfo[];
};

const KIND_LABEL: Readonly<Record<ExtraFeedbackInfo["kind"], string>> = {
  info: "Info",
  fault: "Fault",
  heartbeat: "Heartbeat",
  done: "Done (ack)",
};

function Value({ entry }: { entry: ExtraFeedbackInfo }) {
  if (entry.active === null) {
    return <span className="text-muted-foreground">Unknown</span>;
  }
  if (entry.kind === "fault") {
    return entry.active ? (
      <StatusChip tone="alert">Fault</StatusChip>
    ) : (
      <StatusChip tone="ok">OK</StatusChip>
    );
  }
  return (
    <StatusChip tone={entry.active ? "use" : "neutral"}>
      {entry.active ? "Active" : "Inactive"}
    </StatusChip>
  );
}

/** Live, read-only values of the extra feedback signals; refreshed every 2 s. */
export function FeedbackTable({ initial }: { initial: View }) {
  const [view, setView] = useState<View>(initial);

  useEffect(() => {
    let stopped = false;
    const load = async () => {
      try {
        const response = await fetch("/api/system/feedback", {
          cache: "no-store",
        });
        if (!response.ok || stopped) return;
        setView((await response.json()) as View);
      } catch {
        // Keep the last values; the next refresh tries again.
      }
    };
    const timer = setInterval(() => void load(), REFRESH_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, []);

  if (view.entries.length === 0) {
    return (
      <p className="p-4 text-sm text-muted-foreground">
        No extra feedback signals are configured, or the PLC link has not
        reported them yet.
      </p>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="px-4 sm:px-5">Signal</TableHead>
          <TableHead>Address</TableHead>
          <TableHead>Kind</TableHead>
          <TableHead>Locker</TableHead>
          <TableHead>Value</TableHead>
          <TableHead>Last change</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {view.entries.map((entry) => (
          <TableRow key={entry.address}>
            <TableCell className="px-4 sm:px-5">
              <div className="font-medium">{entry.label}</div>
              <div className="text-xs text-muted-foreground">{entry.key}</div>
            </TableCell>
            <TableCell className="font-mono">{entry.address}</TableCell>
            <TableCell>{KIND_LABEL[entry.kind]}</TableCell>
            <TableCell>{entry.locker ?? "-"}</TableCell>
            <TableCell>
              <Value entry={entry} />
            </TableCell>
            <TableCell>
              {entry.changedAt === null
                ? "No change seen"
                : formatDateTime(new Date(entry.changedAt).toISOString())}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
