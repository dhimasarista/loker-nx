"use client";

import { useSyncExternalStore } from "react";

function subscribe(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
}

/**
 * The browser Fullscreen API. Safari on iPhone has none, so `supported`
 * hides the control there instead of showing a button that does nothing.
 * request() must run inside the click handler (a user gesture).
 */
export function useFullscreen() {
  const supported = useSyncExternalStore(
    subscribe,
    () => document.fullscreenEnabled === true,
    () => false,
  );
  const active = useSyncExternalStore(
    subscribe,
    () => document.fullscreenElement !== null,
    () => false,
  );
  const request = () => {
    if (!document.fullscreenEnabled || document.fullscreenElement) return;
    document.documentElement.requestFullscreen().catch(() => {
      // Refused (no gesture, or blocked by policy): wall mode still works.
    });
  };
  const exit = () => {
    if (!document.fullscreenElement) return;
    document.exitFullscreen().catch(() => {
      // Already left, e.g. the viewer pressed Escape first.
    });
  };
  return { supported, active, request, exit };
}
