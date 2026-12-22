import path from "node:path";
import {
  getPlcLinkInfo,
  getIoRequest,
  getPlcStatus,
  listLockers,
  releaseLockerByAdmin,
  requestIo,
  requestAdminUnlock,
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
 * S7comm to the fake CPU, whose Merker memory is scanned by a JS port of
 * FB_LokerLogic (docs/plc/loker-plc.scl). Times are shortened: command pulse
 * 100 ms, solenoid pulse 100 ms.
 */

const cwd = path.resolve("/srv/loker/apps/web");
const WAIT = { timeout: 5000, interval: 20 };

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function system(pulseMs = 100, latchOnDoorOpen = false) {
  const cpu = new FakeS7Plc({ db: 10 });
  const port = await cpu.start(0);
  cleanups.push(() => cpu.stop());
  const plc = new LockerPlcProgram(cpu, { pulseMs: 100, latchOnDoorOpen });
  // Limit switch input 1 = door CLOSED: all six doors start closed.
  plc.doorSwitch.fill(true);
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
        S7_PULSE_MS: String(pulseMs),
        POLL_MS: "50",
      },
      cwd,
    ),
    log,
    s7Tuning: { minBackoffMs: 50, maxBackoffMs: 200 },
  });
  cleanups.push(() => runtime.stop());
  const online = () => getPlcStatus(f.db, new Date()).online;
  await vi.waitFor(() => expect(online()).toBe(true), WAIT);
  await vi.waitFor(
    () =>
      expect(listLockers(f.db).every((l) => l.door === "closed")).toBe(true),
    WAIT,
  );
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
    it("stores and retrieves through command pulses, door bits and occupied bits", async () => {
      const t = await system();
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
      // An empty locker gets the store bit (M10.1), once, and it is back at 0.
      expect(t.plc.stores[1]).toBe(1);
      expect(t.plc.takes[1]).toBe(0);
      expect(t.plc.pulses[1]).toBe(1);
      expect(t.cpu.merkerByte(10)).toBe(0);
      expect(t.cpu.merkerByte(11)).toBe(0);
      await vi.waitFor(() => expect(t.plc.occupied(1)).toBe(true), WAIT);
      await vi.waitFor(() => expect(t.cpu.merkerByte(21)).toBe(0b10), WAIT);

      t.plc.doorSwitch[1] = false;
      await vi.waitFor(
        () =>
          expect(locker(t.db, "A02")).toMatchObject({
            door: "open",
            phase: "depositing",
          }),
        WAIT,
      );
      // The real PLC: an open door reads 0 (bit 1 of MB20), closed reads 1.
      expect(t.cpu.merkerByte(20)).toBe(0b11_1101);
      t.plc.doorSwitch[1] = true;
      await vi.waitFor(
        () => expect(t.cpu.merkerByte(20)).toBe(0b11_1111),
        WAIT,
      );
      await vi.waitFor(
        () =>
          expect(locker(t.db, "A02")).toMatchObject({
            door: "closed",
            status: "assigned",
            phase: "stored",
          }),
        WAIT,
      );
      expect(t.plc.pulses[1]).toBe(1);

      expect(
        scanBarcode(t.db, t.barcode, "retrieve", null, new Date()).ok,
      ).toBe(true);
      await vi.waitFor(() => expect(t.plc.takes[1]).toBe(1), WAIT);
      await vi.waitFor(
        () => expect(lastCommandOf(t.db, "A02")).toBe("done"),
        WAIT,
      );
      expect(t.plc.stores[1]).toBe(1);
      t.plc.doorSwitch[1] = false;
      await vi.waitFor(
        () => expect(locker(t.db, "A02")?.door).toBe("open"),
        WAIT,
      );
      t.plc.doorSwitch[1] = true;
      await vi.waitFor(
        () =>
          expect(locker(t.db, "A02")).toMatchObject({
            status: "available",
            phase: null,
          }),
        WAIT,
      );
      await vi.waitFor(() => expect(t.cpu.merkerByte(21)).toBe(0), WAIT);
      expect(t.cpu.merkerByte(10)).toBe(0);
      expect(t.cpu.merkerByte(11)).toBe(0);
      // loker-nx only ever writes single command bits in MB10 and MB11 and
      // reads the door and occupied bytes together; no DB, no MB20/MB21 writes.
      const kinds = new Set(
        t.cpu.accesses.map(
          (a) => `${a.kind} ${a.area} MB${a.offset} ${a.bytes}`,
        ),
      );
      expect([...kinds].sort()).toEqual([
        "read merker MB20 2",
        "write merker MB10 1",
        "write merker MB11 1",
      ]);
    });

    it("admin Buka on an empty locker clears the PLC latch once the door is shut", async () => {
      const t = await system(100, true);
      const admin = { id: t.adminId, role: "admin" } as const;
      expect(requestAdminUnlock(t.db, admin, "A03", new Date()).ok).toBe(true);
      await vi.waitFor(() => expect(t.plc.stores[2]).toBe(1), WAIT);
      // The PLC (real-site model) latches occupied and the LED: the lamp is lit for nobody.
      await vi.waitFor(() => expect(t.plc.led(2)).toBe(true), WAIT);
      t.plc.doorSwitch[2] = false;
      await vi.waitFor(
        () => expect(locker(t.db, "A03")?.door).toBe("open"),
        WAIT,
      );
      // Door still open: no take pulse yet.
      expect(t.plc.takes[2]).toBe(0);
      t.plc.doorSwitch[2] = true;
      await vi.waitFor(() => expect(t.plc.takes[2]).toBe(1), WAIT);
      await vi.waitFor(() => expect(t.plc.led(2)).toBe(false), WAIT);
      expect(t.cpu.merkerByte(21) & 0b100).toBe(0);
      await vi.waitFor(() => expect(t.cpu.merkerByte(11)).toBe(0), WAIT);
      expect(locker(t.db, "A03")?.status).toBe("available");
    });

    it("admin Buka on a locker with a holder sends no take pulse", async () => {
      const t = await system(100, true);
      const admin = { id: t.adminId, role: "admin" } as const;
      expect(requestAdminUnlock(t.db, admin, "A01", new Date()).ok).toBe(true);
      await vi.waitFor(() => expect(t.plc.stores[0]).toBe(1), WAIT);
      t.plc.doorSwitch[0] = false;
      await vi.waitFor(
        () => expect(locker(t.db, "A01")?.door).toBe("open"),
        WAIT,
      );
      t.plc.doorSwitch[0] = true;
      await vi.waitFor(
        () => expect(locker(t.db, "A01")?.door).toBe("closed"),
        WAIT,
      );
      await new Promise((r) => setTimeout(r, 400));
      expect(t.plc.takes[0]).toBe(0);
      expect(locker(t.db, "A01")).toMatchObject({
        status: "assigned",
        phase: "stored",
      });
    });

    it("Sistem test panel: open lights the lamp, take clears it, live read shows both, database untouched", async () => {
      const t = await system(100, true);
      const admin = { id: t.adminId, role: "admin" } as const;
      const snapshot = () =>
        JSON.stringify([
          t.db.prepare("SELECT id, status FROM lockers ORDER BY id").all(),
          t.db.prepare("SELECT * FROM assignments").all(),
          t.db.prepare("SELECT id FROM commands").all(),
        ]);
      const before = snapshot();
      const ask = async (input: Parameters<typeof requestIo>[2]) => {
        const r = requestIo(t.db, admin, input, new Date());
        if (!r.ok) throw new Error(r.message);
        await vi.waitFor(
          () =>
            expect(getIoRequest(t.db, r.value.id, new Date())?.status).toBe(
              "done",
            ),
          WAIT,
        );
        return getIoRequest(t.db, r.value.id, new Date());
      };
      await ask({ kind: "write_coil", address: 2 });
      expect(t.plc.stores[2]).toBe(1);
      await vi.waitFor(() => expect(t.plc.led(2)).toBe(true), WAIT);
      await new Promise((r) => setTimeout(r, 300));
      const live = await ask({ kind: "read_live", address: 0, count: 6 });
      // Doors first (all closed), then lamps: only slot 2 is lit.
      expect(live?.values).toEqual([
        ...[false, false, false, false, false, false],
        ...[false, false, true, false, false, false],
      ]);
      await ask({ kind: "pulse_take", address: 2 });
      expect(t.plc.takes[2]).toBe(1);
      await vi.waitFor(() => expect(t.plc.led(2)).toBe(false), WAIT);
      expect(snapshot()).toBe(before);
    });

    it("clears command bits a crashed run left at 1 when it connects", async () => {
      const cpu = new FakeS7Plc({ db: 10 });
      const port = await cpu.start(0);
      cleanups.push(() => cpu.stop());
      cpu.setMerkerByte(10, 0b11_1111);
      cpu.setMerkerByte(11, 0b00_1000);
      const f = fixture(new Date());
      const runtime = await startPlcRuntime({
        db: f.db,
        config: loadPlcConfig(
          { DRIVER: "s7", S7_HOST: "127.0.0.1", S7_PORT: String(port) },
          cwd,
        ),
        log: captureLog(),
      });
      cleanups.push(() => runtime.stop());
      await vi.waitFor(() => expect(cpu.merkerByte(10)).toBe(0), WAIT);
      expect(cpu.merkerByte(11)).toBe(0);
    });

    it("clears a running command pulse when loker-nx stops", async () => {
      const t = await system(5000);
      expect(releaseLockerByAdmin(t.db, "A01", t.adminId, new Date()).ok).toBe(
        true,
      );
      expect(scanBarcode(t.db, t.barcode, "store", "A02", new Date()).ok).toBe(
        true,
      );
      await vi.waitFor(() => expect(t.cpu.merkerBit(10, 1)).toBe(true), WAIT);
      await t.runtime.stop();
      expect(t.cpu.merkerByte(10)).toBe(0);
      expect(t.cpu.merkerByte(11)).toBe(0);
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
      // The restarted CPU comes back with its Merker memory in whatever state.
      await t.cpu.start(t.port);
      t.cpu.setMerkerByte(10, 0b100);
      await vi.waitFor(() => expect(t.online()).toBe(true), WAIT);
      await vi.waitFor(() => expect(t.cpu.merkerByte(10)).toBe(0), WAIT);
      expect(t.log.lines.map((l) => l.message)).toContain(
        "S7 link back online",
      );
    });
  },
);
