import net from "node:net";
import path from "node:path";
import type { Mailer } from "@loker/mailer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadPlcConfig } from "./config.js";
import { startModbusServer } from "./modbus-server.js";
import {
  listenAddressOf,
  startPlcRuntime,
  type PlcRuntime,
} from "./runtime.js";
import { captureLog, fixture, T0 } from "./test-support.js";

const cwd = path.resolve("/srv/loker/apps/web");

function freePort(): Promise<number> {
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

/** Resolves true when something accepts a TCP connection on the port. */
function accepts(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

const running: PlcRuntime[] = [];
afterEach(async () => {
  await Promise.all(running.splice(0).map((r) => r.stop()));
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

describe("listenAddressOf", () => {
  it("is null for every driver except modbus-server", () => {
    for (const driver of ["simulated", "modbus"]) {
      const config = loadPlcConfig(
        { DRIVER: driver, MODBUS_HOST: "10.0.0.5" },
        cwd,
      );
      expect(listenAddressOf(config)).toBeNull();
    }
    const server = loadPlcConfig(
      { DRIVER: "modbus-server", MODBUS_SERVER_HOST: "10.0.0.2" },
      cwd,
    );
    expect(listenAddressOf(server)).toBe("10.0.0.2:502");
  });
});

describe("startPlcRuntime", () => {
  it("opens no TCP listener on the simulator, even with MODBUS_SERVER_* set", async () => {
    const port = await freePort();
    const listen = vi.fn(startModbusServer);
    const t = await start(
      {
        DRIVER: "simulated",
        MODBUS_SERVER_HOST: "127.0.0.1",
        MODBUS_SERVER_PORT: String(port),
      },
      { listen },
    );
    expect(listen).not.toHaveBeenCalled();
    expect(t.runtime.listenAddress).toBeNull();
    expect(await accepts(port)).toBe(false);
    expect(t.log.lines[0]?.message).toBe("PLC runtime starting");
  });

  it("opens no TCP listener on the master driver", async () => {
    const port = await freePort();
    const listen = vi.fn(startModbusServer);
    const t = await start(
      {
        DRIVER: "modbus",
        MODBUS_HOST: "127.0.0.1",
        MODBUS_PORT: String(await freePort()),
        MODBUS_TIMEOUT_MS: "100",
        MODBUS_SERVER_HOST: "127.0.0.1",
        MODBUS_SERVER_PORT: String(port),
      },
      { listen },
    );
    expect(listen).not.toHaveBeenCalled();
    expect(t.runtime.listenAddress).toBeNull();
    expect(await accepts(port)).toBe(false);
  });

  it("listens on modbus-server and releases the port on stop", async () => {
    const port = await freePort();
    const t = await start({
      DRIVER: "modbus-server",
      MODBUS_SERVER_HOST: "127.0.0.1",
      MODBUS_SERVER_PORT: String(port),
    });
    expect(t.runtime.listenAddress).toBe(`127.0.0.1:${port}`);
    expect(await accepts(port)).toBe(true);
    await vi.waitFor(() =>
      expect(t.log.lines.map((l) => l.message)).toContain(
        "modbus client connected",
      ),
    );
    await t.runtime.stop();
    await t.runtime.stop();
    expect(await accepts(port)).toBe(false);
    // The probe's disconnect is logged before stop() resolves, never after.
    const messages = t.log.lines.map((l) => l.message);
    expect(messages).toContain("modbus client disconnected");
    expect(messages.at(-1)).toBe("PLC runtime stopped");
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
