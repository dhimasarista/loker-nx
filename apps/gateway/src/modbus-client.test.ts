import { describe, expect, it } from "vitest";
import type { ModbusConfig } from "./config.js";
import { ModbusSerialClient, type ModbusMaster } from "./modbus-client.js";
import { captureLog } from "./test-support.js";

const TCP: ModbusConfig = {
  transport: "tcp",
  host: "10.0.0.5",
  port: 1502,
  serialPath: null,
  baud: 9600,
  unitId: 3,
  timeoutMs: 50,
};

type Behaviour = {
  connect?: () => Promise<void>;
  write?: () => Promise<unknown>;
  inputs?: boolean[];
};

class FakeMaster implements ModbusMaster {
  isOpen = false;
  calls: string[] = [];
  errorListener: ((error: unknown) => unknown) | null = null;
  constructor(private readonly behaviour: Behaviour) {}

  async connectTCP(host: string, options: { port: number }) {
    this.calls.push(`tcp ${host}:${options.port}`);
    await this.open();
  }
  async connectRTUBuffered(path: string, options: { baudRate: number }) {
    this.calls.push(`rtu ${path}@${options.baudRate}`);
    await this.open();
  }
  setID(id: number) {
    this.calls.push(`id ${id}`);
  }
  setTimeout(ms: number) {
    this.calls.push(`timeout ${ms}`);
  }
  writeCoil(address: number, value: boolean) {
    this.calls.push(`coil ${address}=${value}`);
    return this.behaviour.write?.() ?? Promise.resolve({});
  }
  async readDiscreteInputs(address: number, length: number) {
    this.calls.push(`inputs ${address}+${length}`);
    return { data: this.behaviour.inputs ?? [] };
  }
  close(callback?: () => void) {
    if (!this.isOpen) throw new Error("port not open");
    this.isOpen = false;
    this.calls.push("close");
    callback?.();
  }
  on(_event: "error", listener: (error: unknown) => unknown) {
    this.errorListener = listener;
    return this;
  }
  private async open() {
    await this.behaviour.connect?.();
    this.isOpen = true;
  }
}

function setup(behaviours: Behaviour[], config: ModbusConfig = TCP) {
  const masters: FakeMaster[] = [];
  let clock = 0;
  const log = captureLog();
  const client = new ModbusSerialClient({
    config,
    log,
    clock: () => clock,
    backoff: { initialMs: 1000, maxMs: 3000 },
    createMaster: () => {
      const master = new FakeMaster(behaviours[masters.length] ?? {});
      masters.push(master);
      return master;
    },
  });
  return {
    client,
    masters,
    log,
    advance: (ms: number) => {
      clock += ms;
    },
  };
}

const refuse = () => Promise.reject(new Error("ECONNREFUSED"));

describe("ModbusSerialClient", () => {
  it("connects over TCP once and forwards requests", async () => {
    const t = setup([{ inputs: [true, false, true, false, false] }]);
    await t.client.writeCoil(4, true);
    expect(await t.client.readDiscreteInputs(0, 3)).toEqual([
      true,
      false,
      true,
    ]);
    expect(t.masters).toHaveLength(1);
    expect(t.masters[0]?.calls).toEqual([
      "tcp 10.0.0.5:1502",
      "id 3",
      "timeout 50",
      "coil 4=true",
      "inputs 0+3",
    ]);
  });

  it("connects over RTU with the serial path and baud rate", async () => {
    const t = setup([{}], { ...TCP, transport: "rtu", serialPath: "COM3" });
    await t.client.readDiscreteInputs(0, 1);
    expect(t.masters[0]?.calls[0]).toBe("rtu COM3@9600");
  });

  it("backs off between failed connects, doubling up to the max", async () => {
    const t = setup([
      { connect: refuse },
      { connect: refuse },
      { connect: refuse },
      { connect: refuse },
      {},
    ]);
    await expect(t.client.writeCoil(0, true)).rejects.toThrow("ECONNREFUSED");
    await expect(t.client.writeCoil(0, true)).rejects.toThrow(
      "modbus reconnect in 1000 ms",
    );
    t.advance(1000);
    await expect(t.client.writeCoil(0, true)).rejects.toThrow("ECONNREFUSED");
    t.advance(2000);
    await expect(t.client.writeCoil(0, true)).rejects.toThrow("ECONNREFUSED");
    await expect(t.client.writeCoil(0, true)).rejects.toThrow(
      "modbus reconnect in 3000 ms",
    );
    t.advance(3000);
    await expect(t.client.writeCoil(0, true)).rejects.toThrow("ECONNREFUSED");
    t.advance(3000);
    await t.client.writeCoil(0, true);
    expect(t.masters).toHaveLength(5);
    const warnings = t.log.lines.filter((l) => l.level === "warn");
    expect(warnings).toHaveLength(4);
  });

  it("drops the connection after a failed request and reconnects", async () => {
    const t = setup([
      { write: () => Promise.reject(new Error("Timed out")) },
      {},
    ]);
    await expect(t.client.writeCoil(1, true)).rejects.toThrow("Timed out");
    expect(t.masters[0]?.calls.at(-1)).toBe("close");
    await t.client.writeCoil(1, true);
    expect(t.masters).toHaveLength(2);
  });

  it("guards a request that never settles", async () => {
    const t = setup([{ write: () => new Promise(() => undefined) }]);
    await expect(t.client.writeCoil(1, true)).rejects.toThrow(
      "modbus writeCoil timed out after 300 ms",
    );
  });

  it("guards a connect that never settles", async () => {
    const t = setup([{ connect: () => new Promise(() => undefined) }]);
    await expect(t.client.readDiscreteInputs(0, 1)).rejects.toThrow(
      "modbus connect timed out",
    );
  });

  it("shares one connect between concurrent calls", async () => {
    const t = setup([{ inputs: [true] }]);
    await Promise.all([
      t.client.readDiscreteInputs(0, 1),
      t.client.readDiscreteInputs(0, 1),
    ]);
    expect(t.masters).toHaveLength(1);
  });

  it("logs port errors and closes on demand", async () => {
    const t = setup([{}]);
    t.client.close();
    await t.client.writeCoil(0, true);
    t.masters[0]?.errorListener?.(new Error("ECONNRESET"));
    expect(t.log.lines).toContainEqual({
      level: "warn",
      message: "modbus port error",
    });
    t.client.close();
    expect(t.masters[0]?.isOpen).toBe(false);
  });
});
