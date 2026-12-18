"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useTransition } from "react";
import { buildTableHref, type TablePatch } from "@/lib/table-params";

/**
 * Moves the table by rewriting the URL with router.replace: no reload, the
 * server component renders the new page, and refresh() from the live stream
 * keeps reading the same query string.
 */
export function useTableNav() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();

  const go = useCallback(
    (patch: TablePatch) => {
      const href = buildTableHref(pathname, searchParams, patch);
      startTransition(() => router.replace(href, { scroll: false }));
    },
    [pathname, router, searchParams],
  );

  return { go, pending };
}
