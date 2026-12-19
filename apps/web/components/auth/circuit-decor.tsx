/**
 * Faint wiring in the four corners of the auth screens, running toward the
 * card. It echoes the PLC wiring the product controls. Decorative only:
 * hidden from assistive tech and from phones, no glow and no animation.
 */
function Corner({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 420 340"
      width={420}
      height={340}
      fill="none"
      className={`absolute text-hero-border ${className}`}
    >
      {/* Chip with three pin stubs on the screen edge. */}
      <rect
        x="8"
        y="40"
        width="96"
        height="48"
        rx="8"
        fill="var(--color-hero-raised)"
        stroke="currentColor"
      />
      <path d="M0 52H8M0 64H8M0 76H8" stroke="currentColor" />
      {/* Wire: out of the chip, a node, then a bend toward the card. */}
      <path
        d="M104 64H121M127 64H300L340 104V230L380 270"
        stroke="currentColor"
      />
      <rect x="121" y="61" width="6" height="6" fill="var(--color-hero-edge)" />
    </svg>
  );
}

export function CircuitDecor() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 hidden overflow-hidden md:block"
    >
      <Corner className="top-[10%] left-0" />
      <Corner className="top-[10%] right-0 -scale-x-100" />
      <Corner className="bottom-[10%] left-0 -scale-y-100" />
      <Corner className="right-0 bottom-[10%] -scale-100" />
    </div>
  );
}
