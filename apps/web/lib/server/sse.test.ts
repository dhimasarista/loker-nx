import {
  appendEvent,
  applyDoorStates,
  notifyChange,
  type Database,
} from "@loker/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { plcUp, useMemoryDb } from "@/test/helpers";
import { setDb } from "./db";
import { createEventStream, formatSse, parseLastEventId } from "./sse";

const decoder = new TextDecoder();

/** Reads chunks until `done(text)` holds or the stream ends. */
async function readUntil(
  stream: ReadableStream<Uint8Array>,
  done: (text: string) => boolean,
): Promise<string> {
  const reader = stream.getReader();
  let text = "";
  try {
    while (!done(text)) {
      const chunk = await reader.read();
      if (chunk.done) break;
      text += decoder.decode(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  return text;
}

function open(db: Database, lastEventId: number | null, pingMs = 60_000) {
  const controller = new AbortController();
  const stream = createEventStream({
    db,
    lastEventId,
    signal: controller.signal,
    pollMs: 10,
    pingMs,
  });
  return { stream, controller };
}

describe("formatSse / parseLastEventId", () => {
  it("formats an event with and without id", () => {
    expect(formatSse("snapshot", { a: 1 })).toBe(
      'event: snapshot\ndata: {"a":1}\n\n',
    );
    expect(formatSse("door", { b: 2 }, 7)).toBe(
      'id: 7\nevent: door\ndata: {"b":2}\n\n',
    );
  });

  it("accepts only non-negative integers", () => {
    expect(parseLastEventId(new Headers({ "last-event-id": "42" }))).toBe(42);
    expect(parseLastEventId(new Headers({ "last-event-id": "-1" }))).toBeNull();
    expect(parseLastEventId(new Headers({ "last-event-id": "x" }))).toBeNull();
    expect(parseLastEventId(new Headers())).toBeNull();
  });
});

describe("createEventStream", () => {
  let db: Database;

  beforeEach(() => {
    db = useMemoryDb();
    plcUp(db);
  });
  afterEach(() => setDb(undefined));

  it("sends a snapshot on connect, then door events as they arrive", async () => {
    const { stream, controller } = open(db, null);
    const first = await readUntil(stream, (t) => t.includes("event: snapshot"));
    expect(first).toContain("retry: 3000");
    expect(first).toContain('"lockers":[');
    expect(first).not.toContain("plcAddress");

    const id = appendEvent(
      db,
      { lockerId: "A01", kind: "door_open" },
      new Date(),
    );
    const next = await readUntil(stream, (t) => t.includes("event: door"));
    expect(next).toContain(`id: ${id}\nevent: door`);
    expect(next).toContain('"kind":"door_open"');
    controller.abort();
  });

  it("replays events after Last-Event-ID", async () => {
    const first = appendEvent(
      db,
      { lockerId: "A01", kind: "door_open" },
      new Date(),
    );
    const second = appendEvent(
      db,
      { lockerId: "A01", kind: "door_closed" },
      new Date(),
    );
    const { stream, controller } = open(db, first);
    const text = await readUntil(stream, (t) => t.includes(`id: ${second}`));
    expect(text).not.toContain(`id: ${first}\n`);
    controller.abort();
  });

  it("re-sends the snapshot only when it changes", async () => {
    const { stream, controller } = open(db, null);
    await readUntil(stream, (t) => t.includes("event: snapshot"));
    appendEvent(db, { lockerId: null, kind: "plc_offline" }, new Date());
    const text = await readUntil(stream, (t) => t.includes("event: door"));
    expect(text).not.toContain("event: snapshot");
    controller.abort();
  });

  it("pushes a change at once when the PLC loop signals it, without waiting for the poll", async () => {
    const controller = new AbortController();
    const stream = createEventStream({
      db,
      lastEventId: null,
      signal: controller.signal,
      pollMs: 600_000,
      pingMs: 600_000,
    });
    await readUntil(stream, (t) => t.includes("event: snapshot"));
    const startedAt = Date.now();
    applyDoorStates(db, [{ lockerId: "A01", door: "open" }], new Date());
    notifyChange();
    const text = await readUntil(
      stream,
      (t) => t.includes("event: door") && t.includes("event: snapshot"),
    );
    expect(Date.now() - startedAt).toBeLessThan(500);
    expect(text).toContain('"kind":"door_open"');
    controller.abort();
  });

  it("does not send twice when a signal and the poll both see the same change", async () => {
    const { stream, controller } = open(db, null);
    await readUntil(stream, (t) => t.includes("event: snapshot"));
    appendEvent(db, { lockerId: "A01", kind: "door_open" }, new Date());
    notifyChange();
    notifyChange();
    const reader = stream.getReader();
    let text = "";
    const deadline = Date.now() + 150;
    while (Date.now() < deadline) {
      const next = await Promise.race([
        reader.read(),
        new Promise<null>((r) => setTimeout(() => r(null), 50)),
      ]);
      if (next && !next.done) text += decoder.decode(next.value);
    }
    reader.releaseLock();
    expect(text.match(/event: door/g)).toHaveLength(1);
    controller.abort();
  });

  it("stops listening for signals when the stream ends", async () => {
    const { stream, controller } = open(db, null);
    await readUntil(stream, (t) => t.includes("event: snapshot"));
    controller.abort();
    expect(() => notifyChange()).not.toThrow();
  });

  it("pings and closes when the request aborts", async () => {
    const { stream, controller } = open(db, null, 15);
    const text = await readUntil(stream, (t) => t.includes(": ping"));
    expect(text).toContain(": ping\n\n");
    controller.abort();
    const rest = await readUntil(stream, () => false);
    expect(typeof rest).toBe("string");
  });

  it("closes immediately for an already aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();
    const stream = createEventStream({
      db,
      lastEventId: 0,
      signal: controller.signal,
    });
    const text = await readUntil(stream, () => false);
    expect(text).toContain("event: snapshot");
  });

  it("stops polling when the consumer cancels", async () => {
    const { stream } = open(db, null);
    await stream.cancel();
    expect(stream.locked).toBe(false);
  });
});
