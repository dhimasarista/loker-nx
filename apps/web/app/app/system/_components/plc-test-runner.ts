import type { IoInput, IoResult } from "./io-client";

/** Slots 0..5: the six lockers of the cabinet. */
export const LIVE_SLOTS = 6;
/** The PLC ignores commands while its solenoid pulse runs (about 2 s). */
export const SETTLE_MS = 3000;

export type LiveReading = {
  /** Index = slot. true = open. */
  readonly doors: readonly boolean[];
  /** Index = slot. true = lamp lit. */
  readonly lamps: readonly boolean[];
};

/** A read_live answer is the door bits followed by the lamp bits. */
export function splitLive(values: readonly boolean[]): LiveReading | null {
  if (values.length !== LIVE_SLOTS * 2) return null;
  return {
    doors: values.slice(0, LIVE_SLOTS),
    lamps: values.slice(LIVE_SLOTS),
  };
}

export type TestTarget = {
  readonly id: string;
  readonly label: string;
  readonly slot: number;
  /** "assigned" lockers belong to a user and are never tested. */
  readonly status: "available" | "assigned" | "disabled";
};

export type CheckResult = {
  readonly name: string;
  readonly passed: boolean;
  readonly note: string;
};

export type LockerTestResult = {
  readonly lockerId: string;
  readonly label: string;
  /** Set when the locker was left out; checks is empty then. */
  readonly skipped: string | null;
  readonly checks: readonly CheckResult[];
};

export type TestDeps = {
  readonly run: (input: IoInput) => Promise<IoResult>;
  readonly sleep: (ms: number) => Promise<void>;
  readonly onProgress?: (text: string) => void;
};

async function readLive(
  deps: TestDeps,
): Promise<{ reading: LiveReading } | { error: string }> {
  const result = await deps.run({
    kind: "read_live",
    address: 0,
    count: LIVE_SLOTS,
  });
  if (!result.ok) return { error: result.message };
  const reading = splitLive(result.values);
  return reading ? { reading } : { error: "Bacaan PLC tidak lengkap" };
}

function pass(name: string, note = "Lulus"): CheckResult {
  return { name, passed: true, note };
}

function fail(name: string, note: string): CheckResult {
  return { name, passed: false, note };
}

async function lampCheck(
  deps: TestDeps,
  slot: number,
  expected: boolean,
  name: string,
): Promise<CheckResult> {
  await deps.sleep(SETTLE_MS);
  const live = await readLive(deps);
  if ("error" in live) return fail(name, live.error);
  const lit = live.reading.lamps[slot] === true;
  return lit === expected
    ? pass(name)
    : fail(name, expected ? "Lampu tidak menyala" : "Lampu tidak mati");
}

/**
 * Safe order for one empty, closed locker: read, open (which also lights the
 * lamp), check the lamp, then always take (lamp off) so nothing stays lit.
 * Only PLC pulses are sent; the locker rows in the database are not touched.
 */
async function testOne(
  deps: TestDeps,
  target: TestTarget,
): Promise<LockerTestResult> {
  const base = { lockerId: target.id, label: target.label };
  const skip = (why: string): LockerTestResult => ({
    ...base,
    skipped: why,
    checks: [],
  });
  if (target.status === "assigned") return skip("Sedang dipakai");
  if (target.status === "disabled") return skip("Nonaktif");
  if (target.slot < 0 || target.slot >= LIVE_SLOTS) {
    return skip("Slot di luar 0 sampai 5");
  }

  const start = await readLive(deps);
  if ("error" in start) {
    return {
      ...base,
      skipped: null,
      checks: [fail("Bacaan PLC", start.error)],
    };
  }
  if (start.reading.doors[target.slot]) return skip("Pintu sedang terbuka");
  const checks: CheckResult[] = [pass("Bacaan pintu", "Pintu tertutup")];

  deps.onProgress?.(`${target.label}: buka pintu`);
  const open = await deps.run({ kind: "write_coil", address: target.slot });
  checks.push(open.ok ? pass("Buka pintu") : fail("Buka pintu", open.message));
  if (open.ok) {
    checks.push(
      await lampCheck(deps, target.slot, true, "Lampu menyala setelah buka"),
    );
  }

  // Always try to leave the lamp off, even when an earlier check failed.
  deps.onProgress?.(`${target.label}: matikan lampu`);
  await deps.sleep(open.ok ? 0 : SETTLE_MS);
  const take = await deps.run({ kind: "pulse_take", address: target.slot });
  checks.push(
    take.ok
      ? pass("Perintah matikan lampu")
      : fail("Perintah matikan lampu", take.message),
  );
  if (take.ok) {
    checks.push(await lampCheck(deps, target.slot, false, "Lampu mati"));
  }
  return { ...base, skipped: null, checks };
}

/** One locker after another; the PLC runs one command at a time anyway. */
export async function runAllTests(
  deps: TestDeps,
  targets: readonly TestTarget[],
): Promise<LockerTestResult[]> {
  const results: LockerTestResult[] = [];
  for (const target of targets) {
    results.push(await testOne(deps, target));
  }
  return results;
}

export function summarize(results: readonly LockerTestResult[]): {
  readonly passed: number;
  readonly failed: number;
  readonly skipped: number;
} {
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  for (const r of results) {
    if (r.skipped !== null) skipped++;
    else if (r.checks.every((c) => c.passed)) passed++;
    else failed++;
  }
  return { passed, failed, skipped };
}
