"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * "retrying" starts the moment the stream fails; it becomes "lost" only if
 * the stream is still down LOST_AFTER_MS later.
 */
export type LiveStatus = "connecting" | "open" | "retrying" | "lost";

/**
 * EventSource retries every 3 s on its own. A single failed attempt during a
 * server restart is not worth alarming anyone, so "lost" waits this long.
 */
const LOST_AFTER_MS = 2500;

/**
 * Listens to /api/events and re-renders the server components whenever the
 * snapshot changes or a door event arrives. By default the very first
 * snapshot is skipped (the page was rendered from the same data); after a
 * reconnect the snapshot triggers a refresh so missed changes show up.
 *
 * `refreshOnConnect` also refreshes on the first snapshot. The wall monitor
 * uses it: a change between the server render and the stream opening (the
 * gateway coming up, say) would otherwise stay hidden until the next change.
 */
export function useLiveUpdates({
  refreshOnConnect = false,
}: { refreshOnConnect?: boolean } = {}): LiveStatus {
  const router = useRouter();
  const [status, setStatus] = useState<LiveStatus>("connecting");

  useEffect(() => {
    const source = new EventSource("/api/events");
    let seenFirstSnapshot = refreshOnConnect;
    let lostTimer: ReturnType<typeof setTimeout> | undefined;

    const onSnapshot = () => {
      if (!seenFirstSnapshot) {
        seenFirstSnapshot = true;
        return;
      }
      router.refresh();
    };
    const onDoor = () => router.refresh();
    source.onopen = () => {
      clearTimeout(lostTimer);
      setStatus("open");
    };
    source.onerror = () => {
      clearTimeout(lostTimer);
      setStatus((current) => (current === "lost" ? current : "retrying"));
      lostTimer = setTimeout(() => {
        if (source.readyState !== EventSource.OPEN) setStatus("lost");
      }, LOST_AFTER_MS);
    };
    source.addEventListener("snapshot", onSnapshot);
    source.addEventListener("door", onDoor);
    return () => {
      clearTimeout(lostTimer);
      source.close();
    };
  }, [router, refreshOnConnect]);

  return status;
}

export function LiveUpdates() {
  useLiveUpdates();
  return null;
}
