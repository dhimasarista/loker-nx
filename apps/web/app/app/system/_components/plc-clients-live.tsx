"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Permintaan baru dari PLC tidak lewat stream snapshot, jadi kartu ini menyegarkan diri. */
const REFRESH_MS = 5000;

export function PlcClientsLive() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
