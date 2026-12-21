import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMemoryDb } from "@/test/helpers";
import { getPlcConfig } from "./env";
import { setMailer } from "./mail";

const startPlcRuntime = vi.fn();
vi.mock("@loker/plc-runtime", () => ({ startPlcRuntime }));

const { startPlcRuntimeOnce, stopPlcRuntime, stopPlcRuntimeOnSignal } =
  await import("./plc-runtime");

describe("getPlcConfig", () => {
  it("reads the PLC variables from the web environment", () => {
    const config = getPlcConfig(
      { DRIVER: "s7", S7_HOST: "192.168.20.20", S7_STORE_BYTE: "12" },
      "/srv/loker/apps/web",
    );
    expect(config.driver).toBe("s7");
    expect(config.s7).toMatchObject({
      host: "192.168.20.20",
      port: 102,
      storeByte: 12,
    });
  });

  it("defaults to the simulator", () => {
    expect(getPlcConfig({}).driver).toBe("simulated");
  });
});

describe("startPlcRuntimeOnce", () => {
  beforeEach(() => {
    useMemoryDb();
    setMailer(null);
    startPlcRuntime.mockReset();
  });
  afterEach(async () => {
    await stopPlcRuntime();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("starts one runtime per process however often it is called", async () => {
    const stop = vi.fn(async () => {});
    startPlcRuntime.mockResolvedValue({ listenAddress: null, stop });
    const first = await startPlcRuntimeOnce();
    const second = await startPlcRuntimeOnce();
    expect(second).toBe(first);
    expect(startPlcRuntime).toHaveBeenCalledTimes(1);
    expect(startPlcRuntime.mock.calls[0]?.[0]).toMatchObject({
      config: { driver: "simulated" },
      mailer: null,
    });
    await stopPlcRuntime();
    expect(stop).toHaveBeenCalledTimes(1);
    await startPlcRuntimeOnce();
    expect(startPlcRuntime).toHaveBeenCalledTimes(2);
  });

  it("keeps the web running when the PLC settings are invalid", async () => {
    vi.stubEnv("DRIVER", "plc");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await startPlcRuntimeOnce()).toBeNull();
    expect(startPlcRuntime).not.toHaveBeenCalled();
    expect(String(error.mock.calls[0]?.[1])).toMatch(/DRIVER must be one of/);
    await stopPlcRuntime();
  });

  it("stops the runtime on SIGTERM, then exits", async () => {
    const stop = vi.fn(async () => {});
    startPlcRuntime.mockResolvedValue({ listenAddress: null, stop });
    const handlers = new Map<string, (signal: NodeJS.Signals) => void>();
    vi.spyOn(process, "once").mockImplementation(((
      event: string,
      handler: (signal: NodeJS.Signals) => void,
    ) => {
      handlers.set(event, handler);
      return process;
    }) as typeof process.once);
    const exit = vi
      .spyOn(process, "exit")
      .mockImplementation((() => undefined) as never);
    await startPlcRuntimeOnce();
    stopPlcRuntimeOnSignal();
    stopPlcRuntimeOnSignal();
    expect([...handlers.keys()]).toEqual(["SIGINT", "SIGTERM"]);
    handlers.get("SIGTERM")?.("SIGTERM");
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(143));
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
