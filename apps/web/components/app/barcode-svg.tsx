"use client";

import JsBarcode from "jsbarcode";
import { useEffect, useRef } from "react";

/**
 * The user's static code as Code 128, drawn by jsbarcode into an SVG.
 * Black bars on white in both themes: scanners need the contrast, on screen
 * and on paper. The code in text sits below, outside the SVG, so it stays
 * selectable and is what a screen reader reads.
 */
export function BarcodeSvg({ value }: { value: string }) {
  const ref = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    try {
      JsBarcode(svg, value, {
        format: "CODE128",
        displayValue: false,
        width: 2,
        height: 88,
        margin: 12,
        background: "#FFFFFF",
        lineColor: "#000000",
      });
      svg.style.display = "";
    } catch {
      // Not encodable (never for an issued code): the text below still works.
      svg.style.display = "none";
    }
  }, [value]);

  return (
    <svg
      ref={ref}
      aria-hidden
      className="mx-auto block h-auto w-full max-w-[22rem]"
    />
  );
}
