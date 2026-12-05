import { describe, expect, it } from "vitest";
import { SimulatedDriver } from "./index.js";

const instant = () => Promise.resolve();

function makeDriver(
  overrides: Partial<ConstructorParameters<typeof SimulatedDriver>[0]> = {},
) {
  return new SimulatedDriver({
    lockerIds: ["A01", "A02"],
    delay: instant,
    ...overrides,
  });
}

async function doorOf(driver: SimulatedDriver, lockerId: string) {
  const result = await driver.readState();
  if (!result.ok) throw new Error(`readState failed: ${result.code}`);
  return result.states.find((s) => s.lockerId === lockerId)?.door;
}

describe("SimulatedDriver", () => {
  it("starts with every door closed", async () => {
    const result = await makeDriver().readState();
    expect(result).toEqual({
      ok: true,
      states: [
        { lockerId: "A01", door: "closed" },
        { lockerId: "A02", door: "closed" },
      ],
    });
  });

  it("opens the door on unlock", async () => {
    const driver = makeDriver();
    expect(await driver.unlock("A01")).toEqual({ ok: true });
    expect(await doorOf(driver, "A01")).toBe("open");
    expect(await doorOf(driver, "A02")).toBe("closed");
  });

  it("closes the door when the user shuts it", async () => {
    const driver = makeDriver();
    await driver.unlock("A01");
    driver.closeDoor("A01");
    expect(await doorOf(driver, "A01")).toBe("closed");
  });

  it("rejects an unknown locker", async () => {
    const result = await makeDriver().unlock("Z99");
    expect(result).toMatchObject({ ok: false, code: "unknown_locker" });
  });

  it("reports offline for unlock and readState", async () => {
    const driver = makeDriver();
    driver.setOffline(true);
    expect(await driver.unlock("A01")).toMatchObject({
      ok: false,
      code: "offline",
    });
    expect(await driver.readState()).toMatchObject({
      ok: false,
      code: "offline",
    });
  });

  it("recovers after coming back online", async () => {
    const driver = makeDriver();
    driver.setOffline(true);
    driver.setOffline(false);
    expect(await driver.unlock("A01")).toEqual({ ok: true });
  });

  it("keeps a stuck door closed and reports door_stuck", async () => {
    const driver = makeDriver();
    driver.setStuck("A01", true);
    expect(await driver.unlock("A01")).toMatchObject({
      ok: false,
      code: "door_stuck",
    });
    expect(await doorOf(driver, "A01")).toBe("closed");
  });

  it("opens again once the door is no longer stuck", async () => {
    const driver = makeDriver();
    driver.setStuck("A01", true);
    driver.setStuck("A01", false);
    expect(await driver.unlock("A01")).toEqual({ ok: true });
  });

  it("injects io_error when the random draw is below failureRate", async () => {
    const driver = makeDriver({ failureRate: 0.5, random: () => 0.49 });
    expect(await driver.unlock("A01")).toMatchObject({
      ok: false,
      code: "io_error",
    });
    expect(await doorOf(driver, "A01")).toBe("closed");
  });

  it("succeeds when the random draw is at or above failureRate", async () => {
    const driver = makeDriver({ failureRate: 0.5, random: () => 0.5 });
    expect(await driver.unlock("A01")).toEqual({ ok: true });
  });

  it("waits latencyMs before answering", async () => {
    const waits: number[] = [];
    const driver = makeDriver({
      latencyMs: 150,
      delay: (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    });
    await driver.unlock("A01");
    await driver.readState();
    expect(waits).toEqual([150, 150]);
  });

  it("uses a real timer by default", async () => {
    const driver = new SimulatedDriver({ lockerIds: ["A01"], latencyMs: 0 });
    expect(await driver.unlock("A01")).toEqual({ ok: true });
  });

  it("throws on control calls for an unknown locker", () => {
    const driver = makeDriver();
    expect(() => driver.closeDoor("Z99")).toThrow(/Z99/);
    expect(() => driver.setStuck("Z99", true)).toThrow(/Z99/);
  });

  it.each([
    [{ lockerIds: [] }, /at least one/],
    [{ lockerIds: ["A01", "A01"] }, /duplicate/i],
    [{ lockerIds: ["A01"], failureRate: 1.5 }, /failureRate/],
    [{ lockerIds: ["A01"], failureRate: -0.1 }, /failureRate/],
    [{ lockerIds: ["A01"], latencyMs: -1 }, /latencyMs/],
    [{ lockerIds: ["A01"], failureRate: Number.NaN }, /failureRate/],
    [{ lockerIds: ["A01"], latencyMs: Number.POSITIVE_INFINITY }, /latencyMs/],
  ])("rejects invalid options %o", (options, message) => {
    expect(() => new SimulatedDriver(options)).toThrow(message);
  });
});
