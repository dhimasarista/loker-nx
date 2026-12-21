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

async function readError(plc: FakeS7Plc, db: number, offset: number) {
  const link = new NodeS7Link(endpoint(plc.port));
  cleanups.push(() => link.close());
  await link.connect();
  return link.readWords(db, [offset]).then(
    () => "",
    (e: Error) => e.message,
  );
}

describe("S7 return code hints (real nodes7 against the fake CPU)", () => {
  it("maps access denied (0x03)", async () => {
    const plc = await cpu();
    plc.putGet = false;
    expect(await readError(plc, 10, 0)).toContain(
      'DB10,WORD0: access denied (0x03) - the DB is "Optimized block access" or PUT/GET/protection blocks it',
    );
  });

  it("maps object does not exist (0x0A)", async () => {
    const plc = await cpu();
    expect(await readError(plc, 11, 0)).toContain(
      "DB11,WORD0: object does not exist (0x0A) - DB11 is not in the CPU",
    );
  });

  it("maps address out of range (0x05)", async () => {
    const plc = await cpu();
    expect(await readError(plc, 10, 100)).toContain(
      "DB10,WORD100: address out of range (0x05) - DB10 is smaller than offset+2",
    );
  });
});

describe("describeBadItem", () => {
  it("covers the other codes and unknown input", () => {
    expect(describeBadItem("DB1,WORD0", "BAD 6")).toContain("(0x06)");
    expect(describeBadItem("DB1,WORD0", "BAD 7")).toContain("(0x07)");
    expect(describeBadItem("DB1,WORD0", "BAD 99")).toContain(
      "unknown S7 return code (0x63)",
    );
    expect(describeBadItem("DB1,WORD0", "BAD 255")).toContain("no data");
    expect(describeBadItem("X", "weird")).toBe("X: weird");
    expect(describeBadItem("X", undefined)).toBe("X: no value");
    expect(describeBadItem("X", "BAD 5")).toContain("the DB is smaller");
  });
});

describe("s7 probe", () => {
  it("parses arguments with defaults and the pnpm separator", () => {
    const o = parseProbeArgs(["--", "--host", "10.0.0.5", "--db", "3"]);
    expect(o.endpoint).toMatchObject({ host: "10.0.0.5", port: 102, slot: 1 });
    expect([o.db, o.cmd, o.fb]).toEqual([3, 0, 2]);
    expect(() => parseProbeArgs([])).toThrow(/--host is required/);
    expect(() => parseProbeArgs(["--host", "h", "--db", "x"])).toThrow(/--db/);
    expect(() => parseProbeArgs(["host"])).toThrow(/unexpected/);
  });

  it("prints values, exits 0 and never writes", async () => {
    const plc = await cpu();
    plc.setWord(0, 0x8001);
    plc.setWord(2, 0x00ff);
    const lines: string[] = [];
    const code = await runProbe(
      { endpoint: endpoint(plc.port), db: 10, cmd: 0, fb: 2 },
      makeNodeS7Link,
      (l) => lines.push(l),
    );
    expect(code).toBe(0);
    expect(lines).toContain("items: DB10,WORD0, DB10,WORD2");
    expect(lines).toContain("OK   Cmd DB10,WORD0 = 32769 (0x8001)");
    expect(lines).toContain("OK   Fb DB10,WORD2 = 255 (0x00FF)");
    expect(plc.accesses.every((a) => a.kind === "read")).toBe(true);
  });

  it("prints the mapped hint and exits 1 when the CPU refuses", async () => {
    const plc = await cpu();
    plc.putGet = false;
    const lines: string[] = [];
    const code = await runProbe(
      { endpoint: endpoint(plc.port), db: 10, cmd: 0, fb: 2 },
      makeNodeS7Link,
      (l) => lines.push(l),
    );
    expect(code).toBe(1);
    expect(lines.join("\n")).toMatch(/FAIL Cmd DB10,WORD0: .*access denied/);
    expect(lines.at(-1)).toBe("result: FAILED");
  });

  it("fails cleanly when nothing listens", async () => {
    const lines: string[] = [];
    const code = await runProbe(
      { endpoint: { ...endpoint(1), timeoutMs: 500 }, db: 10, cmd: 0, fb: 2 },
      makeNodeS7Link,
      (l) => lines.push(l),
    );
    expect(code).toBe(1);
    expect(lines.join("\n")).toContain("FAIL Cmd");
  });
});
