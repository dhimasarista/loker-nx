"use client";

import { usePathname, useSearchParams } from "next/navigation";
import type { Identity } from "@/lib/identity";

/**
 * True on the admin monitor in wall mode (/app/dashboard?wall=1), where the
 * sidebar and header step aside so the lockers fill the screen.
 */
export function useWallMode(role: Identity["role"]): boolean {
  const pathname = usePathname();
  const params = useSearchParams();
  return (
    role === "admin" &&
    pathname === "/app/dashboard" &&
    params.get("wall") === "1"
  );
}
