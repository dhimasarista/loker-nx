"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { hmiScanAction } from "@/lib/actions/hmi-actions";
import type { HmiScanReply } from "@/lib/server/hmi-scan";
import type { HmiLockerCell } from "@loker/core";
import type { HmiHelp } from "@/lib/server/hmi-status";
import { cn } from "@/lib/utils";
import { HelpOverlay } from "./help-overlay";
import {
  HELP_MS,
  POLL_MS,
  canSubmit,
  hmiReducer,
  initialHmiState,
  isDoorWarning,
  timeoutFor,
  type HmiEvent,
  type HmiState,
} from "./hmi-flow";
import { BUTTON_SECONDARY, TEXT, TopBar } from "./hmi-parts";
import {
  DoorWarningScreen,
  ErrorScreen,
  FullScreen,
  HomeScreen,
  ResultScreen,
  ScanScreen,
} from "./hmi-screens";
import { ScanInput } from "./scan-input";
import { useKiosk } from "./use-kiosk";

/** A poll slower than this counts as failed, so the offline badge shows. */
const POLL_TIMEOUT_MS = 2_500;
/** The scan waits at most this long for the server. */
const SCAN_TIMEOUT_MS = 10_000;

/** The Bantuan texts change rarely; refreshed this often. */
const HELP_POLL_MS = 30_000;

const NO_CONNECTION: HmiScanReply = {
  ok: false,
  code: "internal",
  message: "Koneksi ke sistem terputus, mencoba lagi",
  hint: "Coba lagi sebentar lagi. Kalau masih gagal, tekan Bantuan.",
  chooseAgain: false,
};

type LockerPoll = {
  readonly lockers: HmiLockerCell[];
  readonly doorWarning: string[];
};

function lockersOf(value: unknown): LockerPoll | null {
  if (typeof value !== "object" || value === null) return null;
  const { lockers, doorWarning } = value as {
    lockers?: unknown;
    doorWarning?: unknown;
  };
  if (!Array.isArray(lockers)) return null;
  return {
    lockers: lockers as HmiLockerCell[],
    doorWarning: Array.isArray(doorWarning)
      ? doorWarning.filter((l): l is string => typeof l === "string")
      : [],
  };
}

function isHelp(value: unknown): value is HmiHelp {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<HmiHelp>;
  return typeof v.title === "string" && Array.isArray(v.lines);
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(POLL_TIMEOUT_MS),
  });
  return res.ok ? ((await res.json()) as unknown) : null;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        window.clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/** Polls the public locker route; recovers by itself after a failure. */
function useLockerPoll(
  onLockers: (poll: LockerPoll) => void,
  onFail: () => void,
) {
  const refresh = useCallback(async () => {
    try {
      const poll = lockersOf(await getJson("/api/hmi/lockers"));
      if (poll) onLockers(poll);
      else onFail();
    } catch {
      onFail();
    }
  }, [onLockers, onFail]);

  useEffect(() => {
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  return refresh;
}

/** Keeps the Bantuan texts fresh on a kiosk that never reloads. */
function useHelpPoll(onHelp: (help: HmiHelp) => void) {
  useEffect(() => {
    const load = async () => {
      try {
        const body = await getJson("/api/hmi/help");
        if (isHelp(body)) onHelp(body);
      } catch {
        // The locker poll already shows the offline badge; the last known
        // texts stay on screen until the next try.
      }
    };
    const timer = window.setInterval(() => void load(), HELP_POLL_MS);
    return () => window.clearInterval(timer);
  }, [onHelp]);
}

/** One timer per screen; a timer from an earlier screen carries an old seq. */
function useScreenTimers(state: HmiState, dispatch: (event: HmiEvent) => void) {
  const ms = timeoutFor(state.screen);
  useEffect(() => {
    if (ms === null) return;
    const seq = state.seq;
    const timer = window.setTimeout(
      () => dispatch({ type: "timeout", seq }),
      ms,
    );
    return () => window.clearTimeout(timer);
  }, [state.seq, ms, dispatch]);

  useEffect(() => {
    if (!state.help) return;
    const seq = state.helpSeq;
    const timer = window.setTimeout(
      () => dispatch({ type: "help_timeout", seq }),
      HELP_MS,
    );
    return () => window.clearTimeout(timer);
  }, [state.help, state.helpSeq, dispatch]);
}

export function HmiApp({
  initialLockers,
  initialDoorWarning,
  initialHelp,
}: {
  initialLockers: readonly HmiLockerCell[];
  initialDoorWarning: readonly string[];
  initialHelp: HmiHelp;
}) {
  const [state, dispatch] = useReducer(hmiReducer, undefined, () =>
    initialHmiState(initialLockers, initialDoorWarning),
  );
  const [help, setHelp] = useState(initialHelp);
  const stateRef = useRef(state);
  const inFlight = useRef(false);
  useKiosk();

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const onLockers = useCallback((poll: LockerPoll) => {
    dispatch({ type: "lockers", ...poll });
  }, []);
  const onFail = useCallback(() => dispatch({ type: "offline" }), []);
  const refresh = useLockerPoll(onLockers, onFail);
  useHelpPoll(setHelp);
  useScreenTimers(state, dispatch);

  const onScan = useCallback(
    async (code: string) => {
      const current = stateRef.current;
      if (inFlight.current || !canSubmit(current)) return;
      if (current.screen.name !== "scan") return;
      const { intent } = current.screen;
      inFlight.current = true;
      dispatch({ type: "submit" });
      let reply: HmiScanReply;
      try {
        reply = await withTimeout(hmiScanAction(code, intent), SCAN_TIMEOUT_MS);
      } catch {
        reply = NO_CONNECTION;
      } finally {
        inFlight.current = false;
      }
      dispatch({ type: "reply", reply });
      void refresh();
    },
    [refresh],
  );

  const screen = state.screen;
  const warning = isDoorWarning(state);
  const cancel = () => dispatch({ type: "cancel" });
  const openHelp = () => dispatch({ type: "help_open" });

  return (
    <main
      className="flex h-full flex-col gap-[3dvh] p-[3dvh] pt-[1.5dvh]"
      onContextMenu={(e) => e.preventDefault()}
    >
      <TopBar online={state.online}>
        {screen.name === "home" && !warning ? (
          <button
            type="button"
            onClick={openHelp}
            className={cn(BUTTON_SECONDARY, TEXT.small, "h-[max(48px,9dvh)]")}
          >
            Bantuan
          </button>
        ) : null}
      </TopBar>
      {warning ? <DoorWarningScreen labels={state.doorWarning} /> : null}
      {!warning && screen.name === "home" ? (
        <HomeScreen
          lockers={state.lockers}
          onStore={() => dispatch({ type: "store" })}
          onRetrieve={() => dispatch({ type: "retrieve" })}
        />
      ) : null}
      {!warning && screen.name === "full" ? <FullScreen onBack={cancel} /> : null}
      {!warning && screen.name === "scan" ? (
        <>
          <ScanScreen
            intent={screen.intent}
            pending={screen.pending}
            onCancel={cancel}
          />
          <ScanInput busy={screen.pending} onScan={(c) => void onScan(c)} />
        </>
      ) : null}
      {!warning && screen.name === "result" ? (
        <ResultScreen outcome={screen.outcome} onDone={cancel} />
      ) : null}
      {!warning && screen.name === "error" ? (
        <ErrorScreen
          message={screen.message}
          hint={screen.hint}
          onBack={cancel}
          onHelp={openHelp}
        />
      ) : null}
      {state.help && !warning ? (
        <HelpOverlay
          help={help}
          onClose={() => dispatch({ type: "help_close" })}
        />
      ) : null}
    </main>
  );
}
