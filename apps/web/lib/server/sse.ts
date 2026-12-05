import { latestEventId, listEventsAfter, type Database } from "@loker/core";
import { getDb } from "./db";
import { getEnv } from "./env";
import { buildSnapshot, snapshotKey } from "./snapshot";

export const SSE_POLL_MS = 500;
export const SSE_PING_MS = 15_000;
const RETRY_MS = 3000;

export const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
} as const;

export type EventStreamOptions = {
  readonly db: Database;
  readonly wifiName: string;
  /** Door-event cursor from Last-Event-ID; null starts at the newest event. */
  readonly lastEventId: number | null;
  readonly signal: AbortSignal;
  readonly pollMs?: number;
  readonly pingMs?: number;
  readonly now?: () => Date;
};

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
  const { db, wifiName, signal } = options;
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
          const snapshot = buildSnapshot(db, now(), wifiName);
          const key = snapshotKey(snapshot);
          if (key !== lastKey) {
            lastKey = key;
            send(formatSse("snapshot", snapshot));
          }
          for (const event of listEventsAfter(db, cursor)) {
            cursor = event.id;
            send(formatSse("door", event, event.id));
          }
        } catch (error) {
          // Usually SQLITE_BUSY while the gateway writes; the next tick retries.
          console.error("[loker] SSE tick gagal", error);
        }
      };
      stop = () => {
        if (closed) return;
        closed = true;
        clearInterval(poll);
        clearInterval(ping);
        signal.removeEventListener("abort", onAbort);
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

export function eventStreamResponse(request: Request): Response {
  const stream = createEventStream({
    db: getDb(),
    wifiName: getEnv().WIFI_NAME,
    lastEventId: parseLastEventId(request.headers),
    signal: request.signal,
  });
  return new Response(stream, { headers: SSE_HEADERS });
}
