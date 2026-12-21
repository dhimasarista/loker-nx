import {
  latestEventId,
  listEventsAfter,
  onChange,
  type Database,
  type StoredEvent,
} from "@loker/core";
import { getDb } from "./db";
import { apiError } from "./http";
import { buildSnapshot, snapshotKey } from "./snapshot";

export const SSE_POLL_MS = 500;
export const SSE_PING_MS = 15_000;
/** A phone needs one stream (two with a stale tab); more is abuse. */
export const MAX_STREAMS_PER_CLIENT = 4;
/** Every stream polls SQLite; this bounds the load whoever opens them. */
export const MAX_STREAMS_TOTAL = 100;
const RETRY_MS = 3000;

export const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
} as const;

export type EventStreamOptions = {
  readonly db: Database;
  /** Door-event cursor from Last-Event-ID; null starts at the newest event. */
  readonly lastEventId: number | null;
  readonly signal: AbortSignal;
  readonly pollMs?: number;
  readonly pingMs?: number;
  readonly now?: () => Date;
  /** Drop event payloads (they carry PLC error text) for non-admins. */
  readonly redact?: boolean;
  /**
   * In-process "the database changed" signal (default: the PLC loop's change
   * bus). A signal runs a tick at once; the poll stays as the fallback.
   */
  readonly subscribe?: (listener: () => void) => () => void;
  /** Called once when the stream ends, however it ends. */
  readonly onClose?: () => void;
};

/** What a non-admin may see of a door event: no payload. */
export function redactEvent(event: StoredEvent): StoredEvent {
  return { ...event, payload: null };
}

export function formatSse(event: string, data: unknown, id?: number): string {
  const idLine = id === undefined ? "" : `id: ${id}\n`;
  return `${idLine}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function parseLastEventId(headers: Headers): number | null {
  const raw = headers.get("last-event-id")?.trim();
  if (!raw || !/^\d{1,15}$/.test(raw)) return null;
  return Number(raw);
}

/**
 * Polls the database: a `snapshot` event whenever the snapshot (minus
 * generatedAt) changes, a `door` event per new events row, `: ping` to keep
 * proxies from closing an idle connection. Stops when the request aborts.
 */
export function createEventStream(
  options: EventStreamOptions,
): ReadableStream<Uint8Array> {
  const { db, signal } = options;
  const now = options.now ?? (() => new Date());
  const encoder = new TextEncoder();
  let stop = () => {};

  return new ReadableStream<Uint8Array>({
    start(controller) {
      let cursor = options.lastEventId ?? latestEventId(db);
      let lastKey = "";
      let closed = false;

      const send = (text: string) => {
        if (!closed) controller.enqueue(encoder.encode(text));
      };
      const tick = () => {
        try {
          const snapshot = buildSnapshot(db, now());
          const key = snapshotKey(snapshot);
          if (key !== lastKey) {
            lastKey = key;
            send(formatSse("snapshot", snapshot));
          }
          for (const event of listEventsAfter(db, cursor)) {
            cursor = event.id;
            const shown = options.redact ? redactEvent(event) : event;
            send(formatSse("door", shown, event.id));
          }
        } catch (error) {
          // Usually SQLITE_BUSY while the PLC loop writes; the next tick retries.
          console.error("[loker] SSE tick gagal", error);
        }
      };
      let queued = false;
      // Signals of one burst (a door change and its command result) share one tick.
      const wake = () => {
        if (closed || queued) return;
        queued = true;
        setImmediate(() => {
          queued = false;
          if (!closed) tick();
        });
      };
      const unsubscribe = (options.subscribe ?? onChange)(wake);
      stop = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        clearInterval(poll);
        clearInterval(ping);
        signal.removeEventListener("abort", onAbort);
        options.onClose?.();
      };
      const onAbort = () => {
        if (closed) return;
        stop();
        controller.close();
      };

      send(`retry: ${RETRY_MS}\n\n`);
      tick();
      const poll = setInterval(tick, options.pollMs ?? SSE_POLL_MS);
      const ping = setInterval(
        () => send(": ping\n\n"),
        options.pingMs ?? SSE_PING_MS,
      );
      if (signal.aborted) onAbort();
      else signal.addEventListener("abort", onAbort);
    },
    cancel() {
      stop();
    },
  });
}

const openStreams = new Map<string, number>();
let totalStreams = 0;

/** Reserves a slot for `client`; null when its share or the total is used up. */
export function acquireStream(client: string): (() => void) | null {
  const mine = openStreams.get(client) ?? 0;
  if (mine >= MAX_STREAMS_PER_CLIENT || totalStreams >= MAX_STREAMS_TOTAL) {
    return null;
  }
  openStreams.set(client, mine + 1);
  totalStreams++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    totalStreams--;
    const left = (openStreams.get(client) ?? 1) - 1;
    if (left <= 0) openStreams.delete(client);
    else openStreams.set(client, left);
  };
}

export type StreamAccess = {
  /** Who the per-client cap counts against: the user id. */
  readonly client: string;
  /** Admins may resume from Last-Event-ID; users start now. */
  readonly mayReplay: boolean;
  readonly redact: boolean;
};

export function eventStreamResponse(
  request: Request,
  access: StreamAccess,
): Response {
  const release = acquireStream(access.client);
  if (!release) {
    return apiError("rate_limited", "Terlalu banyak koneksi terbuka");
  }
  const stream = createEventStream({
    db: getDb(),
    lastEventId: access.mayReplay ? parseLastEventId(request.headers) : null,
    signal: request.signal,
    redact: access.redact,
    onClose: release,
  });
  return new Response(stream, { headers: SSE_HEADERS });
}
