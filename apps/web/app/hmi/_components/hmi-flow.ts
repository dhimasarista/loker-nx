import type { HmiLockerCell } from "@loker/core";
import type { HmiScanOutcome, HmiScanReply } from "@/lib/server/hmi-scan";

/**
 * Screen flow of the public HMI as a pure reducer. Timers are events: the
 * component starts one timer per screen (see timeoutFor) and dispatches
 * `timeout` with the screen's seq, so a timer from an earlier screen is
 * ignored. Simpan never picks a locker here: the server assigns a random
 * available one when the barcode is scanned.
 */

export const POLL_MS = 1_000;
export const SCAN_IDLE_MS = 15_000;
export const RESULT_MS = 8_000;
export const HELP_MS = 60_000;

export type ScanIntent = "store" | "retrieve";

export type Screen =
  | { readonly name: "home" }
  /** Simpan tapped while the last poll showed no available locker. */
  | { readonly name: "full" }
  | {
      readonly name: "scan";
      readonly intent: ScanIntent;
      readonly pending: boolean;
    }
  | { readonly name: "result"; readonly outcome: HmiScanOutcome }
  | {
      readonly name: "error";
      readonly message: string;
      readonly hint: string | null;
    };

export type HmiState = {
  readonly screen: Screen;
  /** Bumped on every screen change; timers carry it. */
  readonly seq: number;
  readonly help: boolean;
  readonly helpSeq: number;
  readonly lockers: readonly HmiLockerCell[];
  /**
   * Labels of lockers whose door stays open. While not empty the HMI is
   * locked: only the warning screen shows and nothing can be started.
   */
  readonly doorWarning: readonly string[];
  /** False after a failed status poll, until the next one succeeds. */
  readonly online: boolean;
};

export type HmiEvent =
  | {
      readonly type: "lockers";
      readonly lockers: readonly HmiLockerCell[];
      /** Absent = no warning (a server without the field). */
      readonly doorWarning?: readonly string[];
    }
  | { readonly type: "offline" }
  | { readonly type: "store" }
  | { readonly type: "retrieve" }
  | { readonly type: "cancel" }
  | { readonly type: "submit" }
  | { readonly type: "reply"; readonly reply: HmiScanReply }
  | { readonly type: "timeout"; readonly seq: number }
  | { readonly type: "help_open" }
  | { readonly type: "help_close" }
  | { readonly type: "help_timeout"; readonly seq: number };

export function initialHmiState(
  lockers: readonly HmiLockerCell[],
  doorWarning: readonly string[] = [],
): HmiState {
  return {
    screen: { name: "home" },
    seq: 0,
    help: false,
    helpSeq: 0,
    lockers,
    doorWarning,
    online: true,
  };
}

export function hasAvailableLocker(lockers: readonly HmiLockerCell[]): boolean {
  return lockers.some((l) => l.state === "available");
}

/** "LOKER-03" and "Loker A03" read as "03" and "A03": the cell already says it is a locker. */
export function shortLabel(label: string): string {
  const short = label.replace(/^loker[\s-]+/i, "").trim();
  return short.length > 0 ? short : label;
}

/** How long the current screen may stay before `timeout`; null = forever. */
export function timeoutFor(screen: Screen): number | null {
  switch (screen.name) {
    case "home":
      return null;
    case "scan":
      return screen.pending ? null : SCAN_IDLE_MS;
    case "full":
    case "result":
    case "error":
      return RESULT_MS;
  }
}

export function isDoorWarning(state: HmiState): boolean {
  return state.doorWarning.length > 0;
}

export function canSubmit(state: HmiState): boolean {
  return (
    !isDoorWarning(state) &&
    state.screen.name === "scan" &&
    !state.screen.pending
  );
}

function go(state: HmiState, screen: Screen): HmiState {
  return { ...state, screen, seq: state.seq + 1 };
}

const HOME: Screen = { name: "home" };

function onStore(state: HmiState): HmiState {
  if (isDoorWarning(state)) return state;
  if (state.screen.name !== "home") return state;
  if (!hasAvailableLocker(state.lockers)) return go(state, { name: "full" });
  return go(state, { name: "scan", intent: "store", pending: false });
}

function onReply(state: HmiState, reply: HmiScanReply): HmiState {
  if (state.screen.name !== "scan" || !state.screen.pending) return state;
  if (reply.ok) return go(state, { name: "result", outcome: reply.outcome });
  return go(state, {
    name: "error",
    message: reply.message,
    hint: reply.hint,
  });
}

function onTimeout(state: HmiState, seq: number): HmiState {
  if (seq !== state.seq) return state;
  if (timeoutFor(state.screen) === null) return state;
  return go(state, HOME);
}

/**
 * A warning that starts drops whatever the user was doing (a scan in flight
 * included: its reply is ignored) and closes Bantuan, so when the doors are
 * shut the screen is Home again.
 */
function onLockers(
  state: HmiState,
  lockers: readonly HmiLockerCell[],
  doorWarning: readonly string[],
): HmiState {
  const next = { ...state, lockers, doorWarning, online: true };
  if (doorWarning.length === 0 || isDoorWarning(state)) return next;
  return go({ ...next, help: false }, HOME);
}

export function hmiReducer(state: HmiState, event: HmiEvent): HmiState {
  switch (event.type) {
    case "lockers":
      return onLockers(state, event.lockers, event.doorWarning ?? []);
    case "offline":
      return state.online ? { ...state, online: false } : state;
    case "store":
      return onStore(state);
    case "retrieve":
      if (isDoorWarning(state) || state.screen.name !== "home") return state;
      return go(state, { name: "scan", intent: "retrieve", pending: false });
    case "cancel":
      if (state.screen.name === "home") return state;
      if (state.screen.name === "scan" && state.screen.pending) return state;
      return go(state, HOME);
    case "submit":
      if (!canSubmit(state) || state.screen.name !== "scan") return state;
      return { ...state, screen: { ...state.screen, pending: true } };
    case "reply":
      return onReply(state, event.reply);
    case "timeout":
      return onTimeout(state, event.seq);
    case "help_open":
      if (state.help || isDoorWarning(state)) return state;
      return { ...state, help: true, helpSeq: state.helpSeq + 1 };
    case "help_close":
      return state.help ? { ...state, help: false } : state;
    case "help_timeout":
      if (!state.help || event.seq !== state.helpSeq) return state;
      return { ...state, help: false };
  }
}
