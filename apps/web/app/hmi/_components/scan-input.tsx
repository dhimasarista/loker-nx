"use client";

import { useEffect, useRef } from "react";

/**
 * Receives the USB scanner, which types the code and Enter like a keyboard.
 * Visually hidden but always focused while the scan prompt is on screen:
 * focus comes back on blur, on any tap, and when the tab is shown again.
 * inputMode none keeps an on-screen keyboard from popping up.
 */
export function ScanInput({
  busy,
  onScan,
}: {
  busy: boolean;
  onScan: (code: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const focus = () => ref.current?.focus({ preventScroll: true });
    const onVisible = () => {
      if (document.visibilityState === "visible") focus();
    };
    focus();
    document.addEventListener("pointerdown", focus);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", focus);
    return () => {
      document.removeEventListener("pointerdown", focus);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", focus);
    };
  }, []);

  return (
    <input
      ref={ref}
      aria-label="Barcode"
      inputMode="none"
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      className="pointer-events-none absolute top-0 left-0 size-px opacity-0"
      onBlur={() => {
        // Let a tap on a button finish first, then take focus back.
        window.setTimeout(() => ref.current?.focus({ preventScroll: true }), 0);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        const input = e.currentTarget;
        const code = input.value.trim();
        input.value = "";
        if (busy || code.length === 0) return;
        onScan(code);
      }}
    />
  );
}
