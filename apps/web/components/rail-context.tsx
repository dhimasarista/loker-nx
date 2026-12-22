"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { RAIL_COOKIE } from "@/lib/rail";

const YEAR_SECONDS = 60 * 60 * 24 * 365;

type RailState = {
  /** Desktop rail: true = icons with labels, false = icons only. */
  readonly open: boolean;
  readonly toggle: () => void;
  /** Phone drawer. */
  readonly drawerOpen: boolean;
  readonly setDrawerOpen: (next: boolean) => void;
};

const RailContext = createContext<RailState | null>(null);

/**
 * Holds the menu state for the header button, the rail and the phone drawer.
 * The rail choice is kept in a cookie that the layout reads on the server, so
 * a reload does not flip it.
 */
export function RailProvider({
  initialOpen,
  children,
}: {
  initialOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(initialOpen);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const toggle = useCallback(() => {
    setOpen((current) => {
      const next = !current;
      document.cookie = `${RAIL_COOKIE}=${next ? "open" : "closed"}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`;
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({ open, toggle, drawerOpen, setDrawerOpen }),
    [open, toggle, drawerOpen],
  );
  return <RailContext.Provider value={value}>{children}</RailContext.Provider>;
}

export function useRail(): RailState {
  const value = useContext(RailContext);
  if (!value) throw new Error("useRail needs a RailProvider");
  return value;
}
