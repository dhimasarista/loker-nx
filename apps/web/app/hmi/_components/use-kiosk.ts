"use client";

import { useEffect } from "react";

/**
 * Kiosk behaviour for the HMI screen: keep the display awake where the
 * Screen Wake Lock API exists, and block the long-press menu and pinch or
 * ctrl+wheel zoom, which only get a touch screen into a state nobody can undo.
 */
export function useKiosk(): void {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let disposed = false;

    const requestLock = async () => {
      if (!("wakeLock" in navigator)) return;
      if (document.visibilityState !== "visible" || lock) return;
      try {
        const sentinel = await navigator.wakeLock.request("screen");
        if (disposed) {
          await sentinel.release();
          return;
        }
        lock = sentinel;
        sentinel.addEventListener("release", () => {
          lock = null;
        });
      } catch (error) {
        // Refused (battery saver, no user gesture yet): the OS sleep setting
        // then applies, which docs/hmi.md says to switch off.
        console.warn("[hmi] wake lock unavailable", error);
      }
    };

    const onVisible = () => void requestLock();
    const block = (event: Event) => event.preventDefault();
    const blockZoomWheel = (event: WheelEvent) => {
      if (event.ctrlKey) event.preventDefault();
    };
    const blockPinch = (event: TouchEvent) => {
      if (event.touches.length > 1) event.preventDefault();
    };

    void requestLock();
    document.addEventListener("visibilitychange", onVisible);
    // A first tap counts as the user gesture some browsers want.
    document.addEventListener("pointerdown", onVisible);
    document.addEventListener("contextmenu", block);
    document.addEventListener("gesturestart", block);
    document.addEventListener("wheel", blockZoomWheel, { passive: false });
    document.addEventListener("touchmove", blockPinch, { passive: false });
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("pointerdown", onVisible);
      document.removeEventListener("contextmenu", block);
      document.removeEventListener("gesturestart", block);
      document.removeEventListener("wheel", blockZoomWheel);
      document.removeEventListener("touchmove", blockPinch);
      void lock?.release();
    };
  }, []);
}
