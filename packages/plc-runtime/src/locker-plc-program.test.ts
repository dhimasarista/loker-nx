import { afterEach, describe, expect, it } from "vitest";
import { FakeS7Plc } from "./test-support/fake-s7-plc.js";
import { LockerPlcProgram } from "./test-support/locker-plc-program.js";

const cpus: FakeS7Plc[] = [];
afterEach(async () => {
  for (const cpu of cpus.splice(0)) await cpu.stop();
});

async function rig(options: { doorOpenLevel?: 0 | 1 } = {}) {
  const cpu = new FakeS7Plc({ db: 10, slot: 1 });
  await cpu.start(0);
  cpus.push(cpu);
  const plc = new LockerPlcProgram(cpu, options);
  // doorSwitch true = limit switch input 1 = door CLOSED (site wiring).
  plc.doorSwitch.fill(true);
  return { cpu, plc };
}

describe("LockerPlcProgram door polarity", () => {
  it("copies the real PLC: all doors closed reads MB20 = 0b00111111", async () => {
    const { cpu, plc } = await rig();
    plc.scan();
    expect(cpu.merkerByte(20)).toBe(0b00111111);
  });

  it("an open door reads 0: lockers 2, 3 and 6 open give 0b00011001", async () => {
    const { cpu, plc } = await rig();
    for (const s of [1, 2, 5]) plc.doorSwitch[s] = false;
    plc.scan();
    expect(cpu.merkerByte(20)).toBe(0b00011001);
  });

  it("the older level (open = 1) is still available", async () => {
    const { cpu, plc } = await rig({ doorOpenLevel: 1 });
    plc.scan();
    expect(cpu.merkerByte(20)).toBe(0);
    plc.doorSwitch[1] = false;
    plc.scan();
    expect(cpu.merkerByte(20)).toBe(0b10);
  });

  it("MB21 bit 3 is the lamp of locker 4", async () => {
    const { cpu, plc } = await rig();
    cpu.setMerkerByte(10, 0b1000);
    plc.scan();
    expect(plc.led(3)).toBe(true);
    expect(cpu.merkerByte(21)).toBe(0b1000);
  });
});
