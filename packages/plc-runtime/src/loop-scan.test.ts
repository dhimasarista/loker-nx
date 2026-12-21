import {
  getActiveAssignment,
  listAudit,
  listLockers,
  scanBarcode,
} from "@loker/core";
import { SimulatedDriver } from "@loker/drivers";
import { describe, expect, it } from "vitest";
import { createPlcLoop } from "./loop.js";
import { captureLog, eventKinds, fakeClock, fixture } from "./test-support.js";

/**
 * The whole two-scan flow against the simulator: the loop opens the door
 * for a scan, the person shuts it, and the next poll moves the assignment
 * on (door closed hook inside applyDoorStates).
 */
function setup() {
  const clock = fakeClock();
  const f = fixture(clock.now());
  const driver = new SimulatedDriver({ lockerIds: ["A01", "A02", "A03"] });
  const loop = createPlcLoop({
    db: f.db,
    getDriver: async () => driver,
    now: clock.now,
    log: captureLog(),
  });
  return { ...f, clock, driver, loop };
}

const holder = (t: ReturnType<typeof setup>, id: string) =>
  listLockers(t.db).find((l) => l.id === id);

describe("scan flow through the PLC loop", () => {
  it("Ambil opens the door; closing it releases the locker", async () => {
    const t = setup();
    await t.loop.tick();
    // The heartbeat of a tick carries the link state of the one before.
    await t.loop.tick();
    expect(
      scanBarcode(t.db, t.barcode, "retrieve", null, t.clock.now()),
    ).toMatchObject({ ok: true, value: { action: "retrieve" } });
    // The tick sends the unlock after reading doors; the next one sees it open.
    await t.loop.tick();
    t.clock.advance(200);
    await t.loop.tick();
    expect(holder(t, "A01")?.door).toBe("open");
    expect(getActiveAssignment(t.db, t.userId)?.phase).toBe("retrieving");

    t.driver.closeDoor("A01");
    t.clock.advance(200);
    await t.loop.tick();

    expect(getActiveAssignment(t.db, t.userId)).toBeNull();
    expect(holder(t, "A01")).toMatchObject({
      status: "available",
      door: "closed",
      holder: null,
    });
    expect(listAudit(t.db, 5).map((a) => a.action)).toContain("door_released");
    expect(eventKinds(t.db).slice(-2)).toEqual(["door_open", "door_closed"]);
  });

  it("Simpan on a chosen locker; closing the door stores the items", async () => {
    const t = setup();
    // Free the fixture's locker so the user can store again.
    t.db.prepare("UPDATE assignments SET status = 'released'").run();
    t.db.prepare("UPDATE lockers SET status = 'available'").run();
    await t.loop.tick();
    // The heartbeat of a tick carries the link state of the one before.
    await t.loop.tick();
    expect(
      scanBarcode(t.db, t.barcode, "store", "A02", t.clock.now()),
    ).toMatchObject({ ok: true, value: { action: "assign", lockerId: "A02" } });
    await t.loop.tick();
    t.clock.advance(200);
    await t.loop.tick();
    expect(holder(t, "A02")?.door).toBe("open");

    t.driver.closeDoor("A02");
    t.clock.advance(200);
    await t.loop.tick();

    expect(getActiveAssignment(t.db, t.userId)).toMatchObject({
      lockerId: "A02",
      phase: "stored",
    });
    expect(holder(t, "A02")?.status).toBe("assigned");
  });

  it("a door that stays shut changes nothing", async () => {
    const t = setup();
    await t.loop.tick();
    // The heartbeat of a tick carries the link state of the one before.
    await t.loop.tick();
    t.clock.advance(200);
    await t.loop.tick();
    expect(getActiveAssignment(t.db, t.userId)?.phase).toBe("stored");
  });
});
