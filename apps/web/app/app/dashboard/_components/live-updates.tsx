"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Listens to /api/events and re-renders the server components whenever the
 * snapshot changes or a door event arrives. Only the very first snapshot is
 * skipped (the page was rendered from the same data); after a reconnect the
 * snapshot triggers a refresh so missed changes show up.
 */
export function LiveUpdates() {
  const router = useRouter();

  useEffect(() => {
    const source = new EventSource("/api/events");
    let seenFirstSnapshot = false;
    const onSnapshot = () => {
      if (!seenFirstSnapshot) {
        seenFirstSnapshot = true;
        return;
      }
      router.refresh();
    };
    const onDoor = () => router.refresh();
    source.addEventListener("snapshot", onSnapshot);
    source.addEventListener("door", onDoor);
    return () => source.close();
  }, [router]);

  return null;
}
