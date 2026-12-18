"use client";

import { useLiveChannel } from "@/components/live-channel";
import {
  PLC_INDICATOR_WORD,
  plcIndicator,
  plcIndicatorLabel,
  type PlcIndicator,
} from "@/lib/plc-indicator";
import { cn } from "@/lib/utils";

/** Where the dot sits: expanded rail, collapsed rail, or the phone header. */
export type PlcStatusLayout = "row" | "stack" | "header";

/**
 * The dot marks a real state (PLC answering or not), so it is solid with no
 * glow or pulse. On the rail it uses the cell tone (the rail is the dark hero
 * surface in both themes); in the phone header, which sits on the page, it
 * uses the solid tone of the same family. The words carry the state too:
 * written out on the expanded rail, "PLC" plus screen-reader text elsewhere.
 */
export function PlcStatusView({
  state,
  layout,
}: {
  state: PlcIndicator;
  layout: PlcStatusLayout;
}) {
  const label = plcIndicatorLabel(state);
  const onRail = layout !== "header";
  const tone =
    state === "online"
      ? onRail
        ? "bg-ok-cell"
        : "bg-ok-solid"
      : onRail
        ? "bg-alert-cell"
        : "bg-alert-solid";
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      title={label}
      data-plc={state}
      className={cn(
        "flex items-center font-medium",
        layout === "row" && "h-11 w-full gap-3 px-3 text-sm text-hero-muted",
        layout === "stack" &&
          "w-[4.5rem] flex-col gap-1 py-2.5 text-xs text-hero-muted",
        layout === "header" && "min-h-11 gap-1.5 text-xs",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "flex shrink-0 items-center justify-center",
          layout === "header" ? "size-2.5" : "size-5",
        )}
      >
        <span className={cn("size-2.5 rounded-full", tone)} />
      </span>
      <span>
        PLC
        <span className={layout === "row" ? undefined : "sr-only"}>
          {` ${PLC_INDICATOR_WORD[state]}`}
        </span>
      </span>
    </div>
  );
}

/** Follows the shared live stream; unknown (red) while the stream is lost. */
export function PlcStatus({ layout }: { layout: PlcStatusLayout }) {
  const { status, plcOnline } = useLiveChannel();
  return (
    <PlcStatusView state={plcIndicator(status, plcOnline)} layout={layout} />
  );
}
