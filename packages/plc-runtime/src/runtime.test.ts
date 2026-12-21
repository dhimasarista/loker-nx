import net from "node:net";
import path from "node:path";
import { getPlcLinkInfo, getPlcStatus } from "@loker/core";
import type { Mailer } from "@loker/mailer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPlcConfig } from "./config.js";
import { plcAddressOf, startPlcRuntime, type PlcRuntime } from "./runtime.js";
import { captureLog, fixture, T0 } from "./test-support.js";
import { FakeS7Plc } from "./test-support/fake-s7-plc.js";

const cwd = path.resolve("/srv/loker/apps/web");

function closedPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

const running: PlcRuntime[] = [];
const cpus: FakeS7Plc[] = [];
afterEach(async () => {
  await Promise.all(running.splice(0).map((r) => r.stop()));
  await Promise.all(cpus.splice(0).map((c) => c.stop()));
});

async function start(
  env: Record<string, string>,
  extra: Partial<Parameters<typeof startPlcRuntime>[0]> = {},
) {
  const f = fixture(new Date());
  const log = captureLog();
  const runtime = await startPlcRuntime({
    db: f.db,
    config: loadPlcConfig({ POLL_MS: "50", ...env }, cwd),
    log,
    ...extra,
  });
  running.push(runtime);
  return { ...f, log, runtime };
}

async function cpu(): Promise<FakeS7Plc> {
  const plc = new FakeS7Plc({ db: 10 });
  await plc.start(0);
  cpus.push(plc);
  return plc;
}

describe("plcAddressOf", () => {
  it("is null on the simulator and the PLC address on s7", () => {
    expect(plcAddressOf(loadPlcConfig({}, cwd))).toBeNull();
    expect(
      plcAddressOf(loadPlcConfig({ DRIVER: "s7", S7_HOST: "10.0.0.2" }, cwd)),
    ).toBe("10.0.0.2:102");
  });
});

describe("startPlcRuntime", () => {
  it("runs the simulator without touching the network", async () => {
    const t = await start({ DRIVER: "simulated", S7_HOST: "127.0.0.1" });
    expect(t.runtime.plcAddress).toBeNull();
    expect(t.log.lines[0]?.message).toBe("PLC runtime starting");
    expect(getPlcLinkInfo(t.db)).toMatchObject({
      driver: "simulated",
      endpoint: "simulator",
    });
  });

  it("connects to the S7 PLC, clears stale command bits and reads the door byte, and closes on stop", async () => {
    const plc = await cpu();
    // Command bits left at 1 by an earlier run (a crash mid-pulse).
    plc.setMerkerByte(10, 0b0011_1111);
    plc.setMerkerByte(11, 0b0010_0100);
    plc.setMerkerByte(20, 0b0000_0010);
    const t = await start({
      DRIVER: "s7",
      S7_HOST: "127.0.0.1",
      S7_PORT: String(plc.port),
    });
    expect(t.runtime.plcAddress).toBe(`127.0.0.1:${plc.port}`);
    await vi.waitFor(() => expect(plc.merkerByte(10)).toBe(0));
    expect(plc.merkerByte(11)).toBe(0);
    await vi.waitFor(() =>
      expect(getPlcStatus(t.db, new Date()).online).toBe(true),
    );
    expect(getPlcLinkInfo(t.db)).toMatchObject({
      driver: "s7",
      endpoint: `s7 127.0.0.1:${plc.port} rack 0 slot 1`,
      s7: {
        storeByte: 10,
        takeByte: 11,
        doorByte: 20,
        occupiedByte: 21,
        pulseMs: 500,
        doorDebounceMs: 500,
      },
    });
    expect(plc.connections).toBe(1);
    await t.runtime.stop();
    await t.runtime.stop();
    expect(t.log.lines.map((l) => l.message).at(-1)).toBe(
      "PLC runtime stopped",
    );
    await vi.waitFor(() => expect(plc.openConnections()).toBe(0));
  });

  it("starts with an unreachable PLC, reports it and retries", async () => {
    const t = await start({
      DRIVER: "s7",
      S7_HOST: "127.0.0.1",
      S7_PORT: String(await closedPort()),
      S7_TIMEOUT_MS: "500",
    });
    await vi.waitFor(() =>
      expect(getPlcLinkInfo(t.db)?.lastError).toMatch(/ECONNREFUSED/),
    );
    expect(getPlcStatus(t.db, new Date()).online).toBe(false);
    expect(t.log.lines.map((l) => l.message)).toContain("S7 link failed");
  });

  it("turns the PLC alert on only with a mailer", async () => {
    const mailer: Mailer = { send: vi.fn(async () => {}), close: () => {} };
    const on = await start({}, { mailer, now: () => T0 });
    expect(on.log.lines.map((l) => l.message)).toContain("PLC alert email on");
    const off = await start({});
    expect(off.log.lines.map((l) => l.message)).toContain(
      "PLC alert email off",
    );
  });
});
