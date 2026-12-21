import path from "node:path";
import { getPlcLinkInfo, getPlcStatus, listEventsAfter } from "@loker/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigError, loadPlcConfig } from "./config.js";
import { parseProbeArgs, runProbe, makeNodeS7Link } from "./s7-probe.js";
import { startPlcRuntime } from "./runtime.js";
import { captureLog, fixture } from "./test-support.js";
import { FakeS7Plc } from "./test-support/fake-s7-plc.js";

const cwd = path.resolve("/srv/loker/apps/web");
const WAIT = { timeout: 6000, interval: 20 };

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const signals = (...items: Record<string, unknown>[]) => JSON.stringify(items);

describe("extra feedback settings", () => {
  it("is off by default: no extra section in the config", () => {
    const config = loadPlcConfig({}, cwd);
    expect(config.s7.extra).toBeUndefined();
    expect(Object.keys(config.s7)).not.toContain("extra");
  });

  it("reads the signals and the two timeouts with their defaults", () => {
    const config = loadPlcConfig(
      {
        S7_EXTRA_SIGNALS: signals({
          key: "pump",
          label: "Pump",
          address: "M22.0",
          kind: "fault",
        }),
      },
      cwd,
    );
    expect(config.s7.extra).toMatchObject({
      heartbeatTimeoutS: 5,
      doneTimeoutMs: 3000,
    });
    expect(config.s7.extra?.signals).toHaveLength(1);
  });

  it("validates the timeout ranges", () => {
    for (const env of [
      { S7_HEARTBEAT_TIMEOUT_S: "1" },
      { S7_HEARTBEAT_TIMEOUT_S: "61" },
      { S7_DONE_TIMEOUT_MS: "100" },
    ]) {
      expect(() => loadPlcConfig(env, cwd)).toThrow(ConfigError);
    }
    expect(
      loadPlcConfig(
        {
          S7_HEARTBEAT_TIMEOUT_S: "2",
          S7_DONE_TIMEOUT_MS: "30000",
          S7_EXTRA_SIGNALS: signals({
            key: "k",
            label: "K",
            address: "M22.0",
            kind: "info",
          }),
        },
        cwd,
      ).s7.extra,
    ).toMatchObject({ heartbeatTimeoutS: 2, doneTimeoutMs: 30_000 });
  });

  it("rejects a signal on a command byte, using the configured bytes", () => {
    const item = { key: "k", label: "K", address: "M12.0", kind: "info" };
    expect(() =>
      loadPlcConfig({ S7_EXTRA_SIGNALS: signals(item) }, cwd),
    ).not.toThrow();
    expect(() =>
      loadPlcConfig(
        { S7_STORE_BYTE: "12", S7_EXTRA_SIGNALS: signals(item) },
        cwd,
      ),
    ).toThrow(/S7_EXTRA_SIGNALS: .*command byte/);
  });
});

describe("pnpm s7:probe --extra-byte", () => {
  it("parses a repeatable flag without duplicates", () => {
    const o = parseProbeArgs([
      "--host",
      "h",
      "--extra-byte",
      "22",
      "--extra-byte",
      "23",
      "--extra-byte",
      "22",
    ]);
    expect(o.extraBytes).toEqual([22, 23]);
    expect(parseProbeArgs(["--host", "h"]).extraBytes).toEqual([]);
    expect(() => parseProbeArgs(["--host", "h", "--extra-byte", "x"])).toThrow(
      /--extra-byte/,
    );
  });

  it("reads the extra bytes, read only", async () => {
    const plc = new FakeS7Plc({ db: 10 });
    await plc.start(0);
    cleanups.push(() => plc.stop());
    plc.setMerkerByte(22, 0b101);
    const lines: string[] = [];
    const code = await runProbe(
      {
        ...parseProbeArgs(["--host", "127.0.0.1", "--extra-byte", "22"]),
        endpoint: {
          host: "127.0.0.1",
          port: plc.port,
          rack: 0,
          slot: 1,
          timeoutMs: 1000,
        },
      },
      makeNodeS7Link,
      (l) => lines.push(l),
    );
    expect(code).toBe(0);
    expect(lines).toContain("items: MB10, MB11, MB20, MB21, MB22");
    expect(lines).toContain("OK   Extra     MB22 = 5 (0x05, 00000101)");
    expect(plc.accesses.every((a) => a.kind === "read")).toBe(true);
  });
});

async function system(env: Record<string, string>) {
  const cpu = new FakeS7Plc({ db: 10 });
  const port = await cpu.start(0);
  cleanups.push(() => cpu.stop());
  const f = fixture(new Date());
  const runtime = await startPlcRuntime({
    db: f.db,
    config: loadPlcConfig(
      {
        DRIVER: "s7",
        S7_HOST: "127.0.0.1",
        S7_PORT: String(port),
        S7_TIMEOUT_MS: "300",
        POLL_MS: "50",
        ...env,
      },
      cwd,
    ),
    log: captureLog(),
    s7Tuning: { minBackoffMs: 50, maxBackoffMs: 200 },
  });
  cleanups.push(() => runtime.stop());
  const online = () => getPlcStatus(f.db, new Date()).online;
  await vi.waitFor(() => expect(online()).toBe(true), WAIT);
  return { ...f, cpu, online };
}

const FAULTS = signals(
  { key: "pump", label: "Pump", address: "M22.0", kind: "fault" },
  {
    key: "door-fault",
    label: "Door",
    address: "M23.0",
    scope: "locker",
    kind: "fault",
  },
  {
    key: "info",
    label: "Info",
    address: "M22.5",
    kind: "info",
    activeHigh: false,
  },
);

describe("extra feedback end to end (fake CPU, nodes7)", () => {
  it("changes nothing when no signal is configured", async () => {
    const t = await system({});
    await new Promise((r) => setTimeout(r, 200));
    expect(getPlcLinkInfo(t.db)).not.toHaveProperty("extraFeedback");
    const reads = t.cpu.accesses.filter((a) => a.kind === "read");
    expect(new Set(reads.map((a) => `${a.offset}+${a.bytes}`))).toEqual(
      new Set(["20+2"]),
    );
    expect(listEventsAfter(t.db, 0).filter((e) => e.kind === "fault")).toEqual(
      [],
    );
  });

  it("reads the extra bytes in one request and shows them on the link info", async () => {
    const t = await system({ S7_EXTRA_SIGNALS: FAULTS });
    await vi.waitFor(
      () => expect(getPlcLinkInfo(t.db)?.extraFeedback?.length).toBe(1 + 6 + 1),
      WAIT,
    );
    const reads = t.cpu.accesses.filter((a) => a.kind === "read");
    // MB20..MB23 are neighbours: nodes7 sends them as one item of 4 bytes.
    expect(new Set(reads.map((a) => `${a.offset}+${a.bytes}`))).toEqual(
      new Set(["20+4"]),
    );
    const info = getPlcLinkInfo(t.db)?.extraFeedback ?? [];
    expect(info.find((e) => e.address === "M22.5")).toMatchObject({
      active: true, // activeHigh false and the bit is 0
    });
    expect(
      t.cpu.accesses.some((a) => a.kind === "write" && a.offset >= 20),
    ).toBe(false);
  });

  it("logs a fault event once on each edge, per locker for locker scope", async () => {
    const t = await system({ S7_EXTRA_SIGNALS: FAULTS });
    const faults = () =>
      listEventsAfter(t.db, 0).filter((e) => e.kind === "fault");
    await new Promise((r) => setTimeout(r, 200));
    expect(faults()).toEqual([]);

    t.cpu.setMerkerBit(22, 0, true);
    await vi.waitFor(() => expect(faults()).toHaveLength(1), WAIT);
    await new Promise((r) => setTimeout(r, 300));
    expect(faults()).toHaveLength(1);
    expect(faults()[0]).toMatchObject({
      lockerId: null,
      payload: { signal: "pump", active: true, address: "M22.0" },
    });

    t.cpu.setMerkerBit(22, 0, false);
    await vi.waitFor(() => expect(faults()).toHaveLength(2), WAIT);
    expect(faults()[1]?.payload).toMatchObject({ active: false });

    t.cpu.setMerkerBit(23, 2, true); // locker 3
    await vi.waitFor(() => expect(faults()).toHaveLength(3), WAIT);
    expect(faults()[2]).toMatchObject({
      lockerId: "A03",
      payload: { signal: "door-fault", locker: 3, active: true },
    });
  });

  it("marks the PLC offline when the heartbeat stops and recovers when it toggles", async () => {
    const t = await system({
      S7_HEARTBEAT_TIMEOUT_S: "2",
      S7_EXTRA_SIGNALS: signals({
        key: "hb",
        label: "Heartbeat",
        address: "M22.7",
        kind: "heartbeat",
      }),
    });
    let on = false;
    let beating = true;
    const timer = setInterval(() => {
      if (!beating) return;
      on = !on;
      t.cpu.setMerkerBit(22, 7, on);
    }, 100);
    cleanups.push(() => clearInterval(timer));
    await new Promise((r) => setTimeout(r, 600));
    expect(t.online()).toBe(true);

    beating = false; // the CPU goes to STOP: it still answers, but no toggle
    await vi.waitFor(() => expect(t.online()).toBe(false), {
      timeout: 6000,
      interval: 50,
    });
    expect(getPlcLinkInfo(t.db)?.lastError).toMatch(
      /CPU not running \/ no heartbeat/,
    );

    beating = true;
    await vi.waitFor(() => expect(t.online()).toBe(true), WAIT);
  }, 20_000);
});
