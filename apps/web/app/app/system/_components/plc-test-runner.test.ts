import { describe, expect, it } from "vitest";
import type { IoInput, IoResult } from "./io-client";
import {
  LIVE_SLOTS,
  runAllTests,
  splitLive,
  summarize,
  type TestTarget,
} from "./plc-test-runner";

/** A tiny PLC: store lights the lamp, take clears it; doors never move. */
function fakePlc(options: { lampOnOpen?: boolean; openDoors?: number[] } = {}) {
  const lamps = Array<boolean>(LIVE_SLOTS).fill(false);
  const doors = Array<boolean>(LIVE_SLOTS).fill(false);
  for (const d of options.openDoors ?? []) doors[d] = true;
  const sent: IoInput[] = [];
  const run = async (input: IoInput): Promise<IoResult> => {
    sent.push(input);
    if (input.kind === "write_coil") {
      if (options.lampOnOpen !== false) lamps[input.address] = true;
      return { ok: true, values: [] };
    }
    if (input.kind === "pulse_take") {
      lamps[input.address] = false;
      return { ok: true, values: [] };
    }
    return { ok: true, values: [...doors, ...lamps] };
  };
  return { run, sent, lamps };
}

const sleep = async () => undefined;
const target = (
  slot: number,
  status: TestTarget["status"] = "available",
): TestTarget => ({
  id: `A0${slot + 1}`,
  label: `LOKER-0${slot + 1}`,
  slot,
  status,
});

describe("splitLive", () => {
  it("splits doors and lamps and rejects a short answer", () => {
    const values = [
      ...[true, false, false, false, false, false],
      ...[false, true, false, false, false, false],
    ];
    expect(splitLive(values)).toEqual({
      doors: values.slice(0, 6),
      lamps: values.slice(6),
    });
    expect(splitLive([true])).toBeNull();
  });
});

describe("runAllTests", () => {
  it("passes an empty locker and leaves the lamp off", async () => {
    const plc = fakePlc();
    const [result] = await runAllTests({ run: plc.run, sleep }, [target(0)]);
    expect(result?.skipped).toBeNull();
    expect(result?.checks.every((c) => c.passed)).toBe(true);
    expect(plc.lamps[0]).toBe(false);
    expect(plc.sent.map((s) => s.kind)).toEqual([
      "read_live",
      "write_coil",
      "read_live",
      "pulse_take",
      "read_live",
    ]);
  });

  it("skips lockers in use, disabled or open, sending no pulse", async () => {
    const plc = fakePlc({ openDoors: [2] });
    const results = await runAllTests({ run: plc.run, sleep }, [
      target(0, "assigned"),
      target(1, "disabled"),
      target(2),
    ]);
    expect(results.map((r) => r.skipped)).toEqual([
      "Sedang dipakai",
      "Nonaktif",
      "Pintu sedang terbuka",
    ]);
    expect(plc.sent.filter((s) => s.kind !== "read_live")).toEqual([]);
    expect(summarize(results)).toEqual({ passed: 0, failed: 0, skipped: 3 });
  });

  it("fails the lamp check but still sends take so nothing stays lit", async () => {
    const plc = fakePlc({ lampOnOpen: false });
    const [result] = await runAllTests({ run: plc.run, sleep }, [target(1)]);
    const failed = result?.checks.filter((c) => !c.passed) ?? [];
    expect(failed.map((c) => c.name)).toEqual(["Lampu menyala setelah buka"]);
    expect(plc.sent.some((s) => s.kind === "pulse_take")).toBe(true);
    expect(summarize(result ? [result] : [])).toEqual({
      passed: 0,
      failed: 1,
      skipped: 0,
    });
  });

  it("reports a refused open and a PLC read failure", async () => {
    const refusing = async (input: IoInput): Promise<IoResult> =>
      input.kind === "write_coil"
        ? { ok: false, message: "PLC menolak perintah" }
        : { ok: true, values: Array<boolean>(12).fill(false) };
    const [refused] = await runAllTests({ run: refusing, sleep }, [target(0)]);
    expect(refused?.checks.find((c) => c.name === "Buka pintu")).toMatchObject({
      passed: false,
      note: "PLC menolak perintah",
    });
    const down = async (): Promise<IoResult> => ({
      ok: false,
      message: "PLC tidak menjawab",
    });
    const [offline] = await runAllTests({ run: down, sleep }, [target(0)]);
    expect(offline?.checks).toEqual([
      { name: "Bacaan PLC", passed: false, note: "PLC tidak menjawab" },
    ]);
  });
});
