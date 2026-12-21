import { notifyChange, type Database } from "@loker/core";
import { loadPlcConfig } from "@loker/plc-runtime/config";
import { startPlcRuntime, type PlcRuntime } from "@loker/plc-runtime";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useMemoryDb } from "@/test/helpers";
import { setDb } from "./db";
import { createEventStream } from "./sse";
import { FakeS7Plc } from "../../../../packages/plc-runtime/src/test-support/fake-s7-plc";
import { LockerPlcProgram } from "../../../../packages/plc-runtime/src/test-support/locker-plc-program";

/**
 * Door change on the (fake) PLC -> S7 read -> debounce -> loop -> database ->
 * in-process signal -> SSE chunk, over real TCP, at the production poll of
 * 200 ms. Debounce is 0 here: the debounce time is added on top by design.
 * LATENCY_TRANSITIONS=50 LATENCY_REPORT=1 prints the numbers.
 */
const TRANSITIONS = Number(process.env.LATENCY_TRANSITIONS ?? 20);
const POLL_MS = 200;
const decoder = new TextDecoder();

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  setDb(undefined);
});

async function rig(db: Database) {
  const cpu = new FakeS7Plc({ db: 10 });
  const port = await cpu.start(0);
  cleanups.push(() => cpu.stop());
  const plc = new LockerPlcProgram(cpu, { pulseMs: 100 });
  plc.doorSwitch.fill(true);
  plc.run(5);
  cleanups.push(() => plc.halt());
  const runtime: PlcRuntime = await startPlcRuntime({
    db,
    config: loadPlcConfig(
      {
        DRIVER: "s7",
        S7_HOST: "127.0.0.1",
        S7_PORT: String(port),
        S7_DOOR_DEBOUNCE_MS: "0",
        POLL_MS: String(POLL_MS),
      },
      path.resolve("/srv/loker/apps/web"),
    ),
    log: { info() {}, warn() {}, error() {} },
  });
  cleanups.push(() => runtime.stop());
  return { plc };
}

function percentile(sorted: number[], p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
}

describe("PLC to SSE latency", () => {
  it(
    "pushes a door change to the stream well inside half a second",
    { timeout: 120_000 },
    async () => {
      const db = useMemoryDb(6);
      const { plc } = await rig(db);
      const controller = new AbortController();
      cleanups.push(() => controller.abort());
      const stream = createEventStream({
        db,
        lastEventId: null,
        signal: controller.signal,
        // Long poll: only the in-process signal can deliver in time.
        pollMs: 60_000,
        pingMs: 60_000,
      });
      const reader = stream.getReader();
      let seen = 0;
      let arrivedAt = 0;
      const pump = (async () => {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) return;
          const text = decoder.decode(chunk.value);
          const doors = text.match(/event: door/g)?.length ?? 0;
          if (doors > 0) {
            seen += doors;
            arrivedAt = performance.now();
          }
        }
      })();
      await vi.waitFor(() => expect(seen).toBe(0), { timeout: 2000 });
      await new Promise((r) => setTimeout(r, 600));

      const samples: number[] = [];
      for (let i = 0; i < TRANSITIONS; i++) {
        // Random phase against the 200 ms poll.
        await new Promise((r) => setTimeout(r, 150 + Math.random() * 250));
        const before = seen;
        const slot = i % 6;
        const startedAt = performance.now();
        plc.doorSwitch[slot] = !plc.doorSwitch[slot];
        await vi.waitFor(() => expect(seen).toBeGreaterThan(before), {
          timeout: 3000,
          interval: 5,
        });
        samples.push(arrivedAt - startedAt);
      }
      controller.abort();
      await pump.catch(() => undefined);
      notifyChange();

      const sorted = [...samples].sort((a, b) => a - b);
      const median = percentile(sorted, 0.5);
      const max = sorted.at(-1)!;
      if (process.env.LATENCY_REPORT) {
        process.stderr.write(
          `PLC->SSE latency over ${sorted.length} transitions: median ${median.toFixed(0)} ms, p90 ${percentile(sorted, 0.9).toFixed(0)} ms, max ${max.toFixed(0)} ms, min ${sorted[0]!.toFixed(0)} ms
`,
        );
      }
      expect(median).toBeLessThan(400);
      expect(max).toBeLessThan(800);
    },
  );
});
