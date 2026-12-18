import { describe, expect, it } from "vitest";
import { createLogger, describeError } from "./logger.js";

describe("createLogger", () => {
  it("writes timestamped lines, info to out and the rest to err", () => {
    const out: string[] = [];
    const err: string[] = [];
    const log = createLogger({
      out: { write: (line: string) => out.push(line) },
      err: { write: (line: string) => err.push(line) },
      clock: () => new Date("2026-12-05T10:00:00.000Z"),
    });
    log.info("started", { pollMs: 200 });
    log.warn("slow");
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    log.error("bad", circular);
    expect(out).toEqual([
      `2026-12-05T10:00:00.000Z INFO started {"pollMs":200}\n`,
    ]);
    expect(err).toEqual([
      "2026-12-05T10:00:00.000Z WARN slow\n",
      "2026-12-05T10:00:00.000Z ERROR bad [unserialisable context]\n",
    ]);
  });

  it("defaults to the process streams", () => {
    expect(() => createLogger()).not.toThrow();
  });

  it("describes errors and other thrown values", () => {
    expect(describeError(new Error("x"))).toBe("x");
    expect(describeError(42)).toBe("42");
  });
});
