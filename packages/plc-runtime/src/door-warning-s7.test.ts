import path from "node:path";
import {
  getPlcStatus,
  listDoorWarnings,
  listLockers,
  releaseLockerByAdmin,
  scanBarcode,
} from "@loker/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPlcConfig } from "./config.js";
import { startPlcRuntime } from "./runtime.js";
import { captureLog, fixture } from "./test-support.js";
import { FakeS7Plc } from "./test-support/fake-s7-plc.js";
import { LockerPlcProgram } from "./test-support/locker-plc-program.js";

/**
 * The door open warning end to end: the fake CPU's limit switch opens a door
 * (bit 0 = open), the real runtime reads it over S7, and the warning and the
 * refused scan follow. Time is moved by asking at a later `now`.
 */

const cwd = path.resolve("/srv/loker/apps/web");
const WAIT = { timeout: 5000, interval: 20 };
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function system() {
  const cpu = new FakeS7Plc({ db: 10 });
  const port = await cpu.start(0);
  cleanups.push(() => cpu.stop());
  const plc = new LockerPlcProgram(cpu, { pulseMs: 100 });
  plc.doorSwitch.fill(true);
  plc.run(10);
  cleanups.push(() => plc.halt());
  const f = fixture(new Date());
  const runtime = await startPlcRuntime({
    db: f.db,
    config: loadPlcConfig(
      {
        DRIVER: "s7",
        S7_HOST: "127.0.0.1",
        S7_PORT: String(port),
        S7_TIMEOUT_MS: "300",
        S7_PULSE_MS: "100",
        POLL_MS: "50",
      },
      cwd,
    ),
    log: captureLog(),
    s7Tuning: { minBackoffMs: 50, maxBackoffMs: 200 },
  });
  cleanups.push(() => runtime.stop());
  await vi.waitFor(
    () => expect(getPlcStatus(f.db, new Date()).online).toBe(true),
    WAIT,
  );
  await vi.waitFor(
    () =>
      expect(listLockers(f.db).every((l) => l.door === "closed")).toBe(true),
    WAIT,
  );
  return { ...f, plc };
}

const later = (s: number) => new Date(Date.now() + s * 1000);

describe("door open warning over the fake S7 PLC", () => {
  it("warns after the limit, refuses scans, and clears after the hold", async () => {
    const t = await system();
    expect(releaseLockerByAdmin(t.db, "A01", t.adminId, new Date()).ok).toBe(
      true,
    );
    expect(listDoorWarnings(t.db, later(120))).toEqual([]);

    t.plc.doorSwitch[1] = false;
    await vi.waitFor(
      () =>
        expect(listLockers(t.db).find((l) => l.id === "A02")?.door).toBe(
          "open",
        ),
      WAIT,
    );
    expect(listDoorWarnings(t.db, new Date())).toEqual([]);
    expect(listDoorWarnings(t.db, later(59))).toEqual([]);
    expect(listDoorWarnings(t.db, later(61))).toEqual(["LOKER-02"]);
    const refused = scanBarcode(t.db, t.barcode, "store", "A03", later(61));
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe("door_open");

    // Age the opening by two minutes, as if the door had been left open.
    t.db
      .prepare("UPDATE lockers SET door_open_at = ? WHERE id = 'A02'")
      .run(new Date(Date.now() - 120_000).toISOString());
    expect(listDoorWarnings(t.db, new Date())).toEqual(["LOKER-02"]);

    t.plc.doorSwitch[1] = true;
    await vi.waitFor(
      () =>
        expect(listLockers(t.db).find((l) => l.id === "A02")?.door).toBe(
          "closed",
        ),
      WAIT,
    );
    // Shut, but the hold time (3 s) has not passed: still warned.
    expect(listDoorWarnings(t.db, new Date())).toEqual(["LOKER-02"]);
    expect(listDoorWarnings(t.db, later(4))).toEqual([]);
    expect(scanBarcode(t.db, t.barcode, "store", "A03", later(4)).ok).toBe(
      true,
    );
  });
});
