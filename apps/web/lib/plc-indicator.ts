/**
 * "retrying" starts the moment the stream fails; it becomes "lost" only if
 * the stream is still down a short while later.
 */
export type LiveStatus = "connecting" | "open" | "retrying" | "lost";

export type PlcIndicator = "online" | "offline" | "unknown";

export const PLC_INDICATOR_WORD: Record<PlcIndicator, string> = {
  online: "online",
  offline: "offline",
  unknown: "tidak diketahui",
};

export function plcIndicatorLabel(state: PlcIndicator): string {
  return `PLC ${PLC_INDICATOR_WORD[state]}`;
}

/**
 * Without the live stream the PLC state is unknown, never green. While the
 * stream connects or retries, the last known value stands.
 */
export function plcIndicator(
  live: LiveStatus,
  plcOnline: boolean,
): PlcIndicator {
  if (live === "lost") return "unknown";
  return plcOnline ? "online" : "offline";
}

/** `plc.online` from a raw SSE snapshot payload; null when it is not there. */
export function plcOnlineOf(raw: string): boolean | null {
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null) return null;
    const plc = (data as { plc?: unknown }).plc;
    if (typeof plc !== "object" || plc === null) return null;
    const online = (plc as { online?: unknown }).online;
    return typeof online === "boolean" ? online : null;
  } catch {
    return null;
  }
}
