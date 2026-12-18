import { cn } from "@/lib/utils";

const WIDTH = 100;
const HEIGHT = 32;
/** Room at the top so the highest point is not clipped by the stroke. */
const HEADROOM = 3;

type SparklineProps = {
  values: readonly number[];
  kind?: "line" | "bars";
  className?: string;
};

function scaleY(value: number, max: number): number {
  const usable = HEIGHT - HEADROOM;
  return HEIGHT - (max === 0 ? 0 : (value / max) * usable);
}

/**
 * A trend at a glance, drawn in currentColor so it takes the card's ink.
 * Decorative for assistive tech (aria-hidden): the card states the same
 * series in words or a hidden table.
 */
export function Sparkline({
  values,
  kind = "line",
  className,
}: SparklineProps) {
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const step = WIDTH / (values.length - 1);

  if (kind === "bars") {
    const slot = WIDTH / values.length;
    const bar = Math.max(1, slot * 0.6);
    return (
      <svg
        aria-hidden
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        className={cn("block h-full w-full", className)}
      >
        <rect
          x={0}
          y={HEIGHT - 1}
          width={WIDTH}
          height={1}
          fill="currentColor"
          opacity={0.35}
        />
        {values.map((v, i) => {
          if (v === 0) return null;
          const y = scaleY(v, max);
          return (
            <rect
              key={i}
              x={i * slot + (slot - bar) / 2}
              y={y}
              width={bar}
              height={HEIGHT - y}
              fill="currentColor"
            />
          );
        })}
      </svg>
    );
  }

  const points = values.map((v, i) => `${i * step},${scaleY(v, max)}`);
  const line = `M${points.join(" L")}`;
  const area = `${line} L${WIDTH},${HEIGHT} L0,${HEIGHT} Z`;
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      className={cn("block h-full w-full", className)}
    >
      <path d={area} fill="currentColor" opacity={0.14} />
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
