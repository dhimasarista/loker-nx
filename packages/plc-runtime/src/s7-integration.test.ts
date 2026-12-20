import path from "node:path";
import {
  getPlcLinkInfo,
  getPlcStatus,
  listLockers,
  releaseLockerByAdmin,
  scanBarcode,
} from "@loker/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPlcConfig } from "./config.js";
import { startPlcRuntime, type PlcRuntime } from "./runtime.js";
import { captureLog, command, fixture } from "./test-support.js";
import { FakeS7Plc } from "./test-support/fake-s7-plc.js";
import { LockerPlcProgram } from "./test-support/locker-plc-program.js";

/**
 * End to end over real TCP on 127.0.0.1: the real runtime (loop, driver
 * manager, S7 driver, nodes7 link) on an in-memory SQLite database talks
 * S7comm to the fake CPU, whose data block is scanned by a JS port of
 * FB_LokerLogic (docs/plc/loker-plc.scl). Times are shortened: pulse
 * 100 ms, PLC_HB every 50 ms, watchdogs a few hundred ms.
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
  const plc = new LockerPlcProgram(cpu, {
    pulseMs: 100,
    hbHalfMs: 50,
    linkTimeoutMs: 300,
  });
  plc.run(10);
  cleanups.push(() => plc.halt());
  const f = fixture(new Date());
  const log = captureLog();
  const runtime: PlcRuntime = await startPlcRuntime({
    db: f.db,
    config: loadPlcConfig(
      {
        DRIVER: "s7",
        S7_HOST: "127.0.0.1",
        S7_PORT: String(port),
        S7_TIMEOUT_MS: "300",
        POLL_MS: "50",
      },
      cwd,
    ),
    log,
    s7Tuning: { heartbeatMs: 400, minBackoffMs: 50, maxBackoffMs: 200 },
  });
  cleanups.push(() => runtime.stop());
  const online = () => getPlcStatus(f.db, new Date()).online;
  await vi.waitFor(() => expect(online()).toBe(true), WAIT);
  return { ...f, cpu, plc, port, runtime, log, online };
}

type Db = Awaited<ReturnType<typeof system>>["db"];

function locker(db: Db, id: string) {
  return listLockers(db).find((l) => l.id === id);
}

function lastCommandOf(db: Db, lockerId: string): string {
  const row = db
    .prepare(
      "SELECT id FROM commands WHERE locker_id = ? ORDER BY rowid DESC LIMIT 1",
    )
    .get(lockerId) as { id: string } | undefined;
  if (!row) throw new Error(`no command for ${lockerId}`);
  return command(db, row.id).status;
}

describe(
  "S7 end to end: runtime + nodes7 + fake CPU running the SCL logic",
  { timeout: 20_000 },
  () => {
    it("stores and retrieves through OPEN_REQ, OPEN_ACK and DOOR_OPEN", async () => {
      const t = await system();
      // A01 is in use from the fixture: IN_USE_1 lights the LED.
      expect(t.cpu.word(0) & 0x7fff).toBe(0b10);
      await vi.waitFor(() => expect(t.plc.led(0)).toBe(true), WAIT);
      expect(releaseLockerByAdmin(t.db, "A01", t.adminId, new Date()).ok).toBe(
        true,
      );

      expect(scanBarcode(t.db, t.barcode, "store", "A02", new Date()).ok).toBe(
        true,
      );
      await vi.waitFor(
        () => expect(lastCommandOf(t.db, "A02")).toBe("done"),
        WAIT,
      );
      expect(t.plc.pulses[1]).toBe(1);
      // OPEN_REQ_2 dropped after the ack, IN_USE_2 on, A01 released.
      await vi.waitFor(() => expect(t.cpu.word(0) & 0x7fff).toBe(0b1000), WAIT);
      await vi.waitFor(() => expect(t.plc.led(1)).toBe(true), WAIT);

      t.plc.doorSwitch[1] = true;
      await vi.waitFor(
        () =>
          expect(locker(t.db, "A02")).toMatchObject({
            door: "open",
            phase: "depositing",
          }),
        WAIT,
      );
      t.plc.doorSwitch[1] = false;
      await vi.waitFor(
        () =>
          expect(locker(t.db, "A02")).toMatchObject({
            door: "closed",
            status: "assigned",
            phase: "stored",
          }),
        WAIT,
      );
      // REQ held at 0 after the ack: no second pulse.
      expect(t.plc.pulses[1]).toBe(1);

      expect(
        scanBarcode(t.db, t.barcode, "retrieve", null, new Date()).ok,
      ).toBe(true);
      await vi.waitFor(() => expect(t.plc.pulses[1]).toBe(2), WAIT);
      await vi.waitFor(
        () => expect(lastCommandOf(t.db, "A02")).toBe("done"),
        WAIT,
      );
      t.plc.doorSwitch[1] = true;
      await vi.waitFor(
        () => expect(locker(t.db, "A02")?.door).toBe("open"),
        WAIT,
      );
      t.plc.doorSwitch[1] = false;
      await vi.waitFor(
        () =>
          expect(locker(t.db, "A02")).toMatchObject({
            status: "available",
            phase: null,
          }),
        WAIT,
      );
      await vi.waitFor(() => expect(t.cpu.word(0) & 0x7fff).toBe(0), WAIT);
      await vi.waitFor(() => expect(t.plc.led(1)).toBe(false), WAIT);
      // Only DBW0 (CMD) is ever written; reads cover DBW0 and DBW2.
      const kinds = new Set(
        t.cpu.accesses.map(
          (a) => `${a.kind} DB${a.db} +${a.offset} ${a.bytes}`,
        ),
      );
      expect([...kinds].sort()).toEqual(["read DB10 +0 4", "write DB10 +0 2"]);
    });

    it("reports the PLC not responding when PLC_HB freezes, and recovers", async () => {
      const t = await system();
      t.plc.halt(); // CPU in STOP: S7 still answers, the program does not run
      await vi.waitFor(() => expect(t.online()).toBe(false), WAIT);
      await vi.waitFor(
        () =>
          expect(getPlcLinkInfo(t.db)?.lastError).toMatch(
            /not responding: PLC_HB/,
          ),
        WAIT,
      );
      expect(locker(t.db, "A01")?.door).toBe("unknown");
      t.plc.run(10);
      await vi.waitFor(() => expect(t.online()).toBe(true), WAIT);
      await vi.waitFor(
        () => expect(locker(t.db, "A01")?.door).toBe("closed"),
        WAIT,
      );
    });

    it("goes offline when the connection drops or the CPU is gone, and back online", async () => {
      const t = await system();
      t.cpu.dropClients();
      await vi.waitFor(() => expect(t.cpu.connections).toBe(2), WAIT);
      await vi.waitFor(() => expect(t.online()).toBe(true), WAIT);

      await t.cpu.stop();
      await vi.waitFor(() => expect(t.online()).toBe(false), WAIT);
      await vi.waitFor(
        () =>
          expect(getPlcLinkInfo(t.db)?.lastError).toMatch(
            /offline: .*(closed|ECONNREFUSED|ECONNRESET|connect)/,
          ),
        WAIT,
      );
      // The restarted CPU lost its (non-retain) data block: CMD is written again.
      await t.cpu.start(t.port);
      t.cpu.setWord(0, 0);
      await vi.waitFor(() => expect(t.online()).toBe(true), WAIT);
      await vi.waitFor(() => expect(t.cpu.word(0) & 0x7fff).toBe(0b10), WAIT);
      expect(t.log.lines.map((l) => l.message)).toContain(
        "S7 link back online",
      );
    });

    it("lets the PLC drop its LEDs once loker-nx stops (SYS_HB watchdog)", async () => {
      const t = await system();
      await vi.waitFor(() => expect(t.plc.led(0)).toBe(true), WAIT);
      expect(t.plc.linkOk).toBe(true);
      await t.runtime.stop();
      await vi.waitFor(() => expect(t.plc.linkOk).toBe(false), WAIT);
      expect(t.plc.led(0)).toBe(false);
      // The last CMD written on stop carries no OPEN_REQ.
      expect(t.cpu.word(0) & 0b0101_0101_0101).toBe(0);
    });
  },
);
