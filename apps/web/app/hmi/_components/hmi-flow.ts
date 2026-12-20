import type { HmiLockerCell } from "@loker/core";
import type { HmiScanOutcome, HmiScanReply } from "@/lib/server/hmi-scan";

/**
 * Screen flow of the public HMI as a pure reducer. Timers are events: the
 * component starts one timer per screen (see timeoutFor) and dispatches
 * `timeout` with the screen's seq, so a timer from an earlier screen is
 * ignored. Randomness is injected for the locker pre-selection.
 */

export const POLL_MS = 3_000;
export const SCAN_IDLE_MS = 15_000;
export const CHOOSE_IDLE_MS = 30_000;
export const RESULT_MS = 8_000;
export const HELP_MS = 60_000;

export type ScanIntent = "store" | "retrieve";

export type Screen =
  | { readonly name: "home" }
  /** selectedId null with no available locker means "all in use". */
  | {
      readonly name: "choose";
      readonly selectedId: string | null;
      readonly notice: string | null;
    }
  | {
      readonly name: "scan";
      readonly intent: ScanIntent;
      readonly lockerId: string | null;
      readonly lockerLabel: string | null;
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
  /** False after a failed status poll, until the next one succeeds. */
  readonly online: boolean;
};

export type HmiEvent =
  | { readonly type: "lockers"; readonly lockers: readonly HmiLockerCell[] }
  | { readonly type: "offline" }
  | { readonly type: "store" }
  | { readonly type: "retrieve" }
  | { readonly type: "select"; readonly id: string }
  | { readonly type: "confirm" }
  | { readonly type: "cancel" }
  | { readonly type: "submit" }
  | { readonly type: "reply"; readonly reply: HmiScanReply }
  | { readonly type: "timeout"; readonly seq: number }
  | { readonly type: "help_open" }
  | { readonly type: "help_close" }
  | { readonly type: "help_timeout"; readonly seq: number };

/** Returns an integer in [0, max). */
export type RandomIndex = (max: number) => number;

export const defaultRandom: RandomIndex = (max) =>
  Math.floor(Math.random() * max);

export function initialHmiState(lockers: readonly HmiLockerCell[]): HmiState {
  return {
    screen: { name: "home" },
    seq: 0,
    help: false,
    helpSeq: 0,
    lockers,
    online: true,
  };
}

export function availableLockers(
  lockers: readonly HmiLockerCell[],
): HmiLockerCell[] {
  return lockers.filter((l) => l.state === "available");
}

/** Keeps a still-available choice, otherwise picks a new one at random. */
export function preselect(
  lockers: readonly HmiLockerCell[],
  current: string | null,
  random: RandomIndex,
): string | null {
  const free = availableLockers(lockers);
  if (current && free.some((l) => l.id === current)) return current;
  if (free.length === 0) return null;
  const index = Math.min(free.length - 1, Math.max(0, random(free.length)));
  return free[index]!.id;
}

/** "Loker A03" reads as "A03": the cell already says it is a locker. */
export function shortLabel(label: string): string {
  const short = label.replace(/^loker\s+/i, "").trim();
  return short.length > 0 ? short : label;
}

export function instructionFor(action: HmiScanOutcome["action"]): string {
  return action === "retrieve"
    ? "Ambil barangmu, lalu tutup pintu."
    : "Taruh barangmu, lalu tutup pintu.";
}

/** How long the current screen may stay before `timeout`; null = forever. */
export function timeoutFor(screen: Screen): number | null {
  switch (screen.name) {
    case "home":
      return null;
    case "choose":
      return CHOOSE_IDLE_MS;
    case "scan":
      return screen.pending ? null : SCAN_IDLE_MS;
    case "result":
    case "error":
      return RESULT_MS;
  }
}

export function canSubmit(state: HmiState): boolean {
  return state.screen.name === "scan" && !state.screen.pending;
}

function go(state: HmiState, screen: Screen): HmiState {
  return { ...state, screen, seq: state.seq + 1 };
}

const HOME: Screen = { name: "home" };

/** The locker just refused as taken is greyed until the next poll says otherwise. */
function markUsed(
  lockers: readonly HmiLockerCell[],
  id: string | null,
): HmiLockerCell[] {
  return lockers.map((l) =>
    l.id === id && l.state === "available" ? { ...l, state: "used" } : l,
  );
}

function onLockers(
  state: HmiState,
  lockers: readonly HmiLockerCell[],
  random: RandomIndex,
): HmiState {
  const next = { ...state, lockers, online: true };
  if (state.screen.name !== "choose") return next;
  const selectedId = preselect(lockers, state.screen.selectedId, random);
  if (selectedId === state.screen.selectedId) return next;
  return { ...next, screen: { ...state.screen, selectedId } };
}

function onReply(
  state: HmiState,
  reply: HmiScanReply,
  random: RandomIndex,
): HmiState {
  if (state.screen.name !== "scan" || !state.screen.pending) return state;
  if (reply.ok) return go(state, { name: "result", outcome: reply.outcome });
  if (reply.kind === "taken" && state.screen.intent === "store") {
    const lockers = markUsed(state.lockers, state.screen.lockerId);
    return go(
      { ...state, lockers },
      {
        name: "choose",
        selectedId: preselect(lockers, null, random),
        notice: reply.message,
      },
    );
  }
  return go(state, {
    name: "error",
    message: reply.message,
    hint: reply.hint,
  });
}

function onConfirm(state: HmiState): HmiState {
  if (state.screen.name !== "choose") return state;
  const id = state.screen.selectedId;
  const locker = state.lockers.find(
    (l) => l.id === id && l.state === "available",
  );
  if (!locker) return state;
  return go(state, {
    name: "scan",
    intent: "store",
    lockerId: locker.id,
    lockerLabel: locker.label,
    pending: false,
  });
}

function onSelect(state: HmiState, id: string): HmiState {
  if (state.screen.name !== "choose") return state;
  const ok = state.lockers.some((l) => l.id === id && l.state === "available");
  if (!ok) return state;
  return { ...state, screen: { ...state.screen, selectedId: id } };
}

function onTimeout(state: HmiState, seq: number): HmiState {
  if (seq !== state.seq) return state;
  if (timeoutFor(state.screen) === null) return state;
  return go(state, HOME);
}

export function createHmiReducer(random: RandomIndex = defaultRandom) {
  return function hmiReducer(state: HmiState, event: HmiEvent): HmiState {
    switch (event.type) {
      case "lockers":
        return onLockers(state, event.lockers, random);
      case "offline":
        return state.online ? { ...state, online: false } : state;
      case "store":
        if (state.screen.name !== "home") return state;
        return go(state, {
          name: "choose",
          selectedId: preselect(state.lockers, null, random),
          notice: null,
        });
      case "retrieve":
        if (state.screen.name !== "home") return state;
        return go(state, {
          name: "scan",
          intent: "retrieve",
          lockerId: null,
          lockerLabel: null,
          pending: false,
        });
      case "select":
        return onSelect(state, event.id);
      case "confirm":
        return onConfirm(state);
      case "cancel":
        if (state.screen.name === "home") return state;
        if (state.screen.name === "scan" && state.screen.pending) return state;
        return go(state, HOME);
      case "submit":
        if (!canSubmit(state) || state.screen.name !== "scan") return state;
        return { ...state, screen: { ...state.screen, pending: true } };
      case "reply":
        return onReply(state, event.reply, random);
      case "timeout":
        return onTimeout(state, event.seq);
      case "help_open":
        if (state.help) return state;
        return { ...state, help: true, helpSeq: state.helpSeq + 1 };
      case "help_close":
        return state.help ? { ...state, help: false } : state;
      case "help_timeout":
        if (!state.help || event.seq !== state.helpSeq) return state;
        return { ...state, help: false };
    }
  };
}
