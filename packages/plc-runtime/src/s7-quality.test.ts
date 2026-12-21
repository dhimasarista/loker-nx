import { afterEach, describe, expect, it } from "vitest";
import { NodeS7Link } from "./s7-client.js";
import { makeNodeS7Link, parseProbeArgs, runProbe } from "./s7-probe.js";
import { describeBadItem } from "./s7-quality.js";
import { FakeS7Plc } from "./test-support/fake-s7-plc.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function cpu() {
  const plc = new FakeS7Plc({ db: 10, size: 16 });
  await plc.start(0);
  cleanups.push(() => plc.stop());
  return plc;
}

function endpoint(port: number) {
  return { host: "127.0.0.1", port, rack: 0, slot: 1, timeoutMs: 1000 };
}

async function readError(plc: FakeS7Plc, byte: number) {
  const link = new NodeS7Link(endpoint(plc.port));
  cleanups.push(() => link.close());
  await link.connect();
  return link.readMerkerBytes([byte]).then(
    () => "",
    (e: Error) => e.message,
  );
}

describe("S7 return code hints (real nodes7 against the fake CPU)", () => {
  it("maps access denied (0x03) to PUT/GET or protection, not to optimized blocks", async () => {
    const plc = await cpu();
    plc.putGet = false;
    const message = await readError(plc, 20);
    expect(message).toContain(
      "MB20: access denied (0x03) - PUT/GET is not permitted on the CPU, or the CPU protection level blocks it",
    );
    expect(message.toLowerCase()).not.toContain("optimized");
  });

  it("maps address out of range (0x05)", async () => {
    const plc = new FakeS7Plc({ db: 10, merkerSize: 32 });
    await plc.start(0);
    cleanups.push(() => plc.stop());
    expect(await readError(plc, 100)).toContain(
      "MB100: address out of range (0x05) - the CPU has no Merker memory at this byte",
    );
  });

  it("keeps the code of the right MB item when two bytes are read together", async () => {
    const plc = await cpu();
    plc.putGet = false;
    const link = new NodeS7Link(endpoint(plc.port));
    cleanups.push(() => link.close());
    await link.connect();
    const message = await link.readMerkerBytes([20, 21]).then(
      () => "",
      (e: Error) => e.message,
    );
    expect(message).toContain("MB20: access denied (0x03)");
    expect(message).toContain("MB21: access denied (0x03)");
  });
});

describe("describeBadItem", () => {
  it("covers the other codes and unknown input", () => {
    expect(describeBadItem("MB20", "BAD 6")).toContain("(0x06)");
    expect(describeBadItem("MB20", "BAD 7")).toContain("(0x07)");
    expect(describeBadItem("MB20", "BAD 10")).toContain(
      "object does not exist (0x0A) - this Merker address is not in the CPU",
    );
    expect(describeBadItem("MB20", "BAD 99")).toContain(
      "unknown S7 return code (0x63)",
    );
    expect(describeBadItem("MB20", "BAD 255")).toContain("no data");
    expect(describeBadItem("X", "weird")).toBe("X: weird");
    expect(describeBadItem("X", undefined)).toBe("X: no value");
    expect(describeBadItem("MB20", "BAD 3")).not.toMatch(/optimized/i);
  });

  it("prefers the CPU's own return code over nodes7's BAD 255", () => {
    expect(describeBadItem("MB20", "BAD 255", 3)).toContain(
      "access denied (0x03)",
    );
  });
});

describe("s7 probe", () => {
  const probeOptions = (port: number) => ({
    endpoint: endpoint(port),
    store: 10,
    take: 11,
    door: 20,
    occupied: 21,
  });

  it("parses arguments with defaults and the pnpm separator", () => {
    const o = parseProbeArgs(["--", "--host", "10.0.0.5", "--door", "30"]);
    expect(o.endpoint).toMatchObject({ host: "10.0.0.5", port: 102, slot: 1 });
    expect([o.store, o.take, o.door, o.occupied]).toEqual([10, 11, 30, 21]);
    expect(() => parseProbeArgs([])).toThrow(/--host is required/);
    expect(() => parseProbeArgs(["--host", "h", "--door", "x"])).toThrow(
      /--door/,
    );
    expect(() => parseProbeArgs(["host"])).toThrow(/unexpected/);
  });

  it("prints one OK line per byte, exits 0 and never writes", async () => {
    const plc = await cpu();
    plc.setMerkerByte(11, 0b101);
    plc.setMerkerByte(20, 0b1);
    plc.setMerkerByte(21, 0xff);
    const lines: string[] = [];
    const code = await runProbe(probeOptions(plc.port), makeNodeS7Link, (l) =>
      lines.push(l),
    );
    expect(code).toBe(0);
    expect(lines).toContain("items: MB10, MB11, MB20, MB21");
    expect(lines).toContain("OK   Store cmd MB10 = 0 (0x00, 00000000)");
    expect(lines).toContain("OK   Take cmd  MB11 = 5 (0x05, 00000101)");
    expect(lines).toContain("OK   Door      MB20 = 1 (0x01, 00000001)");
    expect(lines).toContain("OK   Occupied  MB21 = 255 (0xFF, 11111111)");
    expect(lines.at(-1)).toBe("result: OK");
    expect(plc.accesses.length).toBe(4);
    expect(plc.accesses.every((a) => a.kind === "read")).toBe(true);
  });

  it("prints a FAIL line with the hint per item and exits 1 when the CPU refuses", async () => {
    const plc = await cpu();
    plc.putGet = false;
    const lines: string[] = [];
    const code = await runProbe(probeOptions(plc.port), makeNodeS7Link, (l) =>
      lines.push(l),
    );
    expect(code).toBe(1);
    const fails = lines.filter((l) => l.startsWith("FAIL"));
    expect(fails).toHaveLength(4);
    expect(fails[0]).toMatch(/FAIL Store cmd MB10: .*access denied \(0x03\)/);
    expect(fails[3]).toMatch(/FAIL Occupied {2}MB21: .*access denied/);
    expect(lines.at(-1)).toBe("result: FAILED");
  });

  it("reports the items that work and the ones that do not", async () => {
    const plc = new FakeS7Plc({ db: 10, merkerSize: 15 });
    await plc.start(0);
    cleanups.push(() => plc.stop());
    const lines: string[] = [];
    const code = await runProbe(probeOptions(plc.port), makeNodeS7Link, (l) =>
      lines.push(l),
    );
    expect(code).toBe(1);
    expect(lines.filter((l) => l.startsWith("OK"))).toHaveLength(2);
    expect(lines.join(" | ")).toMatch(
      /FAIL Door {6}MB20: .*address out of range/,
    );
  });

  it("fails cleanly when nothing listens", async () => {
    const lines: string[] = [];
    const code = await runProbe(
      { ...probeOptions(1), endpoint: { ...endpoint(1), timeoutMs: 500 } },
      makeNodeS7Link,
      (l) => lines.push(l),
    );
    expect(code).toBe(1);
    expect(lines.join(" | ")).toContain("FAIL Store cmd");
  });
});
