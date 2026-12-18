"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { plcOnlineOf, type LiveStatus } from "@/lib/plc-indicator";

export type { LiveStatus } from "@/lib/plc-indicator";

/**
 * EventSource retries every 3 s on its own. A single failed attempt during a
 * server restart is not worth alarming anyone, so "lost" waits this long.
 */
const LOST_AFTER_MS = 2500;

export type LiveListener = {
  /** `first` is the first snapshot since the tab opened the stream. */
  readonly snapshot?: (first: boolean) => void;
  readonly door?: () => void;
};

type LiveChannel = {
  readonly status: LiveStatus;
  /** From the latest snapshot, or the server-rendered value before one. */
  readonly plcOnline: boolean;
  readonly subscribe: (listener: LiveListener) => () => void;
};

const LiveChannelContext = createContext<LiveChannel | null>(null);

/**
 * One /api/events stream per tab for every page under /app: the rail's PLC
 * dot and the pages that refresh on change share it, so a tab never holds a
 * second stream (each one polls SQLite and counts against the per-user cap).
 * `enabled` is false while the account must change its password, because the
 * stream refuses it; the dot then shows the server-rendered value.
 */
export function LiveChannelProvider({
  initialPlcOnline,
  enabled,
  children,
}: {
  initialPlcOnline: boolean;
  enabled: boolean;
  children: ReactNode;
}) {
  const [status, setStatus] = useState<LiveStatus>("connecting");
  const [plcOnline, setPlcOnline] = useState(initialPlcOnline);
  const listeners = useRef(new Set<LiveListener>());

  const subscribe = useCallback((listener: LiveListener) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const source = new EventSource("/api/events");
    let seenSnapshot = false;
    let lostTimer: ReturnType<typeof setTimeout> | undefined;

    const onSnapshot = (event: MessageEvent<string>) => {
      const online = plcOnlineOf(event.data);
      if (online !== null) setPlcOnline(online);
      const first = !seenSnapshot;
      seenSnapshot = true;
      for (const listener of listeners.current) listener.snapshot?.(first);
    };
    const onDoor = () => {
      for (const listener of listeners.current) listener.door?.();
    };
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
  }, [enabled]);

  const value = useMemo(
    () => ({ status, plcOnline, subscribe }),
    [status, plcOnline, subscribe],
  );
  return (
    <LiveChannelContext.Provider value={value}>
      {children}
    </LiveChannelContext.Provider>
  );
}

export function useLiveChannel(): LiveChannel {
  const channel = useContext(LiveChannelContext);
  if (!channel) {
    throw new Error(
      "useLiveChannel needs LiveChannelProvider (app/app/layout)",
    );
  }
  return channel;
}
