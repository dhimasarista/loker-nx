"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useLiveChannel, type LiveStatus } from "@/components/live-channel";

export type { LiveStatus } from "@/components/live-channel";

/**
 * Re-renders the server components whenever the shared /api/events stream
 * (LiveChannelProvider in the app layout) reports a snapshot change or a door
 * event. By default the very first snapshot of the tab is skipped (the page
 * was rendered from the same data); a snapshot after a reconnect refreshes so
 * missed changes show up.
 *
 * `refreshOnConnect` also refreshes on that first snapshot. The wall monitor
 * uses it: a change between the server render and the stream opening (the
 * PLC coming up, say) would otherwise stay hidden until the next change.
 */
export function useLiveUpdates({
  refreshOnConnect = false,
}: { refreshOnConnect?: boolean } = {}): LiveStatus {
  const router = useRouter();
  const { status, subscribe } = useLiveChannel();

  useEffect(
    () =>
      subscribe({
        snapshot: (first) => {
          if (first && !refreshOnConnect) return;
          router.refresh();
        },
        door: () => router.refresh(),
      }),
    [subscribe, router, refreshOnConnect],
  );

  return status;
}

export function LiveUpdates() {
  useLiveUpdates();
  return null;
}
