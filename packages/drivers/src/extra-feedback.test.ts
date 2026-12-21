import { describe, expect, it } from "vitest";
import {
  MAX_EXTRA_SIGNALS,
  applyReading,
  emptyEntries,
  parseExtraSignals,
  signalBytes,
  type ExtraSignal,
} from "./extra-feedback.js";
import { DEFAULT_MERKER_MAP } from "./merker-map.js";

const MAP = DEFAULT_MERKER_MAP;

const signal = (over: Partial<ExtraSignal> = {}): ExtraSignal => ({
  key: "pump",
  label: "Pump",
  byte: 22,
  bit: 0,
  scope: "global",
  kind: "fault",
  activeHigh: true,
  ...over,
});

const text = (...items: Record<string, unknown>[]) => JSON.stringify(items);
const item = (over: Record<string, unknown> = {}) => ({
  key: "pump",
  label: "Pump",
  address: "M22.0",
  scope: "global",
  kind: "fault",
  activeHigh: true,
  ...over,
});

function issuesOf(input: string | null | undefined): string {
  const parsed = parseExtraSignals(input, MAP);
  if (parsed.ok) throw new Error("expected problems");
  return parsed.issues.join(" | ");
}

describe("parseExtraSignals", () => {
  it("is off for blank or missing text", () => {
    for (const blank of [undefined, null, "", "   "]) {
      expect(parseExtraSignals(blank, MAP)).toEqual({ ok: true, signals: [] });
    }
  });

  it("parses a valid list and defaults scope and polarity", () => {
    const parsed = parseExtraSignals(
      JSON.stringify([
        { key: "pump", label: "Pump", address: "M22.3", kind: "fault" },
      ]),
      MAP,
    );
    expect(parsed).toEqual({
      ok: true,
      signals: [
        {
          key: "pump",
          label: "Pump",
          byte: 22,
          bit: 3,
          scope: "global",
          kind: "fault",
          activeHigh: true,
        },
      ],
    });
  });

  it("rejects bad JSON and non lists", () => {
    expect(issuesOf("{")).toMatch(/valid JSON/);
    expect(issuesOf("{}")).toMatch(/must be a list/);
  });

  it("rejects a bad key, label, address, scope, kind and polarity", () => {
    expect(issuesOf(text(item({ key: "Bad Key" })))).toMatch(/slug/);
    expect(issuesOf(text(item({ label: "" })))).toMatch(/label is required/);
    expect(issuesOf(text(item({ address: "M22.8" })))).toMatch(/M22\.0/);
    expect(issuesOf(text(item({ address: "DB1.0" })))).toMatch(/M22\.0/);
    expect(issuesOf(text(item({ scope: "all" })))).toMatch(/scope/);
    expect(issuesOf(text(item({ kind: "alarm" })))).toMatch(/kind/);
    expect(issuesOf(text(item({ activeHigh: "yes" })))).toMatch(/activeHigh/);
  });

  it("rejects the command bytes M10 and M11", () => {
    expect(issuesOf(text(item({ address: "M10.7" })))).toMatch(/command byte/);
    expect(issuesOf(text(item({ address: "M11.0" })))).toMatch(/command byte/);
  });

  it("rejects door and occupied bits but allows the spare bits 6 and 7", () => {
    expect(issuesOf(text(item({ address: "M20.3" })))).toMatch(
      /already in use/,
    );
    expect(issuesOf(text(item({ address: "M21.0" })))).toMatch(
      /already in use/,
    );
    expect(parseExtraSignals(text(item({ address: "M20.6" })), MAP).ok).toBe(
      true,
    );
    expect(parseExtraSignals(text(item({ address: "M21.7" })), MAP).ok).toBe(
      true,
    );
  });

  it("rejects duplicate keys and overlapping addresses", () => {
    const second = item({ address: "M22.1" });
    expect(issuesOf(text(item(), second))).toMatch(/duplicate key/);
    expect(
      issuesOf(text(item(), item({ key: "other", address: "M22.0" }))),
    ).toMatch(/already used by pump/);
  });

  it("gives a per locker signal 6 consecutive bits that must fit one byte", () => {
    const wide = item({ scope: "locker", address: "M22.2" });
    expect(parseExtraSignals(text(wide), MAP).ok).toBe(true);
    expect(issuesOf(text(item({ scope: "locker", address: "M22.3" })))).toMatch(
      /start bit must be 0, 1 or 2/,
    );
    // M22.0..M22.5 collides with a global signal on M22.4.
    expect(
      issuesOf(
        text(
          item({ scope: "locker", address: "M22.0" }),
          item({ key: "x", address: "M22.4" }),
        ),
      ),
    ).toMatch(/already used/);
  });

  it("limits the number of signals", () => {
    const many = Array.from({ length: MAX_EXTRA_SIGNALS + 1 }, (_, i) =>
      item({ key: `s${i}`, address: `M${30 + i}.0` }),
    );
    expect(issuesOf(JSON.stringify(many))).toMatch(/at most 16/);
    expect(
      parseExtraSignals(JSON.stringify(many.slice(0, MAX_EXTRA_SIGNALS)), MAP)
        .ok,
    ).toBe(true);
  });

  it("allows one global heartbeat and one per locker done", () => {
    expect(
      issuesOf(text(item({ kind: "heartbeat", scope: "locker" }))),
    ).toMatch(/heartbeat signal must have scope global/);
    expect(issuesOf(text(item({ kind: "done" })))).toMatch(
      /done signal must have scope locker/,
    );
    expect(
      issuesOf(
        text(
          item({ key: "a", kind: "heartbeat", address: "M22.0" }),
          item({ key: "b", kind: "heartbeat", address: "M22.1" }),
        ),
      ),
    ).toMatch(/only one heartbeat/);
  });
});

describe("byte coalescing and bit split", () => {
  it("lists each byte once, in order of first use", () => {
    const signals = [
      signal({ key: "a", byte: 23, bit: 0 }),
      signal({ key: "b", byte: 22, bit: 0 }),
      signal({ key: "c", byte: 23, bit: 1 }),
      signal({ key: "d", byte: 24, bit: 0, scope: "locker" }),
    ];
    expect(signalBytes(signals)).toEqual([23, 22, 24]);
  });

  it("makes 1 entry for a global and 6 for a per locker signal", () => {
    const entries = emptyEntries([
      signal({ key: "g" }),
      signal({ key: "l", byte: 23, bit: 2, scope: "locker" }),
    ]);
    expect(entries.map((e) => `${e.key} ${e.address} ${e.locker}`)).toEqual([
      "g M22.0 null",
      "l M23.2 1",
      "l M23.3 2",
      "l M23.4 3",
      "l M23.5 4",
      "l M23.6 5",
      "l M23.7 6",
    ]);
    expect(entries.every((e) => e.active === null)).toBe(true);
  });

  it("splits a byte into bits and applies polarity", () => {
    const signals = [
      signal({ key: "high", bit: 0 }),
      signal({ key: "low", bit: 1, activeHigh: false }),
      signal({ key: "l", byte: 23, bit: 0, scope: "locker", kind: "info" }),
    ];
    const read = applyReading(
      signals,
      emptyEntries(signals),
      new Map([
        [22, 0b01],
        [23, 0b000101],
      ]),
      1000,
    );
    const by = (address: string) => read.find((e) => e.address === address)!;
    expect(by("M22.0")).toMatchObject({ raw: true, active: true });
    expect(by("M22.1")).toMatchObject({ raw: false, active: true });
    expect(
      [1, 2, 3, 4, 5, 6].map(
        (n) => read.find((e) => e.key === "l" && e.locker === n)!.raw,
      ),
    ).toEqual([true, false, true, false, false, false]);
    // The first reading is not a change.
    expect(read.every((e) => e.changedAt === null)).toBe(true);
  });

  it("stamps a change only when a bit flips", () => {
    const signals = [signal()];
    const first = applyReading(
      signals,
      emptyEntries(signals),
      new Map([[22, 0]]),
      1000,
    );
    const same = applyReading(signals, first, new Map([[22, 0]]), 2000);
    expect(same[0]!.changedAt).toBeNull();
    const flipped = applyReading(signals, same, new Map([[22, 1]]), 3000);
    expect(flipped[0]).toMatchObject({ active: true, changedAt: 3000 });
    const kept = applyReading(signals, flipped, new Map([[22, 1]]), 4000);
    expect(kept[0]!.changedAt).toBe(3000);
    // Inputs are never mutated.
    expect(first[0]!.changedAt).toBeNull();
  });
});
