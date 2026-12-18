"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";

/**
 * A monitor figure. When the number changes after the first render it slides
 * in once (skipped under reduced motion); the value on screen at page load
 * never moves.
 */
export function FigureValue({
  value,
  className,
}: {
  value: string;
  className?: string;
}) {
  const [first] = useState(value);
  return (
    <span
      key={value}
      className={cn(
        "inline-block",
        value !== first &&
          "motion-safe:animate-in motion-safe:duration-300 motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2",
        className,
      )}
    >
      {value}
    </span>
  );
}
