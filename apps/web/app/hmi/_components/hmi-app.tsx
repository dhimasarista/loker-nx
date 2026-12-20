"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { hmiScanAction } from "@/lib/actions/hmi-actions";
import type { HmiScanReply } from "@/lib/server/hmi-scan";
import type { HmiStatus } from "@/lib/server/hmi-status";
import { cn } from "@/lib/utils";
import { HelpOverlay } from "./help-overlay";
import {
  HELP_MS,
  POLL_MS,
  canSubmit,
  createHmiReducer,
  initialHmiState,
  timeoutFor,
  type HmiEvent,
  type HmiState,
} from "./hmi-flow";
import { BUTTON_SECONDARY, TEXT, TopBar } from "./hmi-parts";
import {
  ChooseScreen,
  ErrorScreen,
  HomeScreen,
  ResultScreen,
  ScanScreen,
} from "./hmi-screens";
import { ScanInput } from "./scan-input";
import { useKiosk } from "./use-kiosk";

const reducer = createHmiReducer();

/** A poll slower than this counts as failed, so the offline badge shows. */
const POLL_TIMEOUT_MS = 2_500;
/** The scan waits at most this long for the server. */
const SCAN_TIMEOUT_MS = 10_000;

const NO_CONNECTION: HmiScanReply = {
  ok: false,
  kind: "error",
  message: "Tidak terhubung ke server",
  hint: "Coba lagi sebentar lagi. Kalau masih gagal, tekan Bantuan.",
};

function isStatus(value: unknown): value is HmiStatus {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<HmiStatus>;
  return Array.isArray(v.lockers) && typeof v.help?.title === "string";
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

/** Polls the public status route; recovers by itself after a failure. */
function useStatusPoll(onStatus: (s: HmiStatus) => void, onFail: () => void) {
  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/hmi/lockers", {
        cache: "no-store",
        signal: AbortSignal.timeout(POLL_TIMEOUT_MS),
      });
      const body: unknown = res.ok ? await res.json() : null;
      if (isStatus(body)) onStatus(body);
      else onFail();
    } catch {
      onFail();
    }
  }, [onStatus, onFail]);

  useEffect(() => {
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  return refresh;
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

export function HmiApp({ initial }: { initial: HmiStatus }) {
  const [state, dispatch] = useReducer(
    reducer,
    initial.lockers,
    initialHmiState,
  );
  const [help, setHelp] = useState(initial.help);
  const stateRef = useRef(state);
  const inFlight = useRef(false);
  useKiosk();

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const onStatus = useCallback((status: HmiStatus) => {
    dispatch({ type: "lockers", lockers: status.lockers });
    setHelp(status.help);
  }, []);
  const onFail = useCallback(() => dispatch({ type: "offline" }), []);
  const refresh = useStatusPoll(onStatus, onFail);
  useScreenTimers(state, dispatch);

  const onScan = useCallback(
    async (code: string) => {
      const current = stateRef.current;
      if (inFlight.current || !canSubmit(current)) return;
      if (current.screen.name !== "scan") return;
      const { intent, lockerId } = current.screen;
      inFlight.current = true;
      dispatch({ type: "submit" });
      let reply: HmiScanReply;
      try {
        reply = await withTimeout(
          hmiScanAction(code, intent, lockerId),
          SCAN_TIMEOUT_MS,
        );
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
  const cancel = () => dispatch({ type: "cancel" });
  const openHelp = () => dispatch({ type: "help_open" });

  return (
    <main
      className="flex h-full flex-col gap-[3dvh] p-[3dvh] pt-[1.5dvh]"
      onContextMenu={(e) => e.preventDefault()}
    >
      <TopBar online={state.online}>
        {screen.name === "home" ? (
          <button
            type="button"
            onClick={openHelp}
            className={cn(BUTTON_SECONDARY, TEXT.small, "h-[max(48px,9dvh)]")}
          >
            Bantuan
          </button>
        ) : null}
      </TopBar>
      {screen.name === "home" ? (
        <HomeScreen
          lockers={state.lockers}
          onStore={() => dispatch({ type: "store" })}
          onRetrieve={() => dispatch({ type: "retrieve" })}
        />
      ) : null}
      {screen.name === "choose" ? (
        <ChooseScreen
          lockers={state.lockers}
          selectedId={screen.selectedId}
          notice={screen.notice}
          onSelect={(id) => dispatch({ type: "select", id })}
          onConfirm={() => dispatch({ type: "confirm" })}
          onCancel={cancel}
        />
      ) : null}
      {screen.name === "scan" ? (
        <>
          <ScanScreen
            intent={screen.intent}
            lockerLabel={screen.lockerLabel}
            pending={screen.pending}
            onCancel={cancel}
          />
          <ScanInput busy={screen.pending} onScan={(c) => void onScan(c)} />
        </>
      ) : null}
      {screen.name === "result" ? (
        <ResultScreen outcome={screen.outcome} onDone={cancel} />
      ) : null}
      {screen.name === "error" ? (
        <ErrorScreen
          message={screen.message}
          hint={screen.hint}
          onBack={cancel}
          onHelp={openHelp}
        />
      ) : null}
      {state.help ? (
        <HelpOverlay
          help={help}
          onClose={() => dispatch({ type: "help_close" })}
        />
      ) : null}
    </main>
  );
}
