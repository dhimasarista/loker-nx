import { describe, expect, it } from "vitest";
import { acceptedUnits, splitFrames } from "./modbus-server.js";

/** FC01 read of one coil at address 0, as a Modbus TCP frame. */
function frame(unitId: number, transaction = 1): Buffer {
  return Buffer.from([0, transaction, 0, 0, 0, 6, unitId, 1, 0, 0, 0, 1]);
}

describe("acceptedUnits", () => {
  it("answers the configured id and 255", () => {
    expect([...acceptedUnits(1, false)!]).toEqual([1, 255]);
  });

  it("answers every id for 0, 255 or the unit-any switch", () => {
    expect(acceptedUnits(0, false)).toBeNull();
    expect(acceptedUnits(255, false)).toBeNull();
    expect(acceptedUnits(1, true)).toBeNull();
  });
});

describe("splitFrames", () => {
  const units = new Set([1, 255]);

  it("keeps frames for accepted ids and reports the others", () => {
    const data = Buffer.concat([frame(1, 1), frame(9, 2), frame(255, 3)]);
    const split = splitFrames(data, units);
    expect(split.kept).toEqual(Buffer.concat([frame(1, 1), frame(255, 3)]));
    expect(split.ignored).toEqual([9]);
    expect(split.rest.length).toBe(0);
    expect(split.broken).toBe(false);
  });

  it("waits for the rest of a frame split across chunks", () => {
    const whole = frame(1);
    const first = splitFrames(whole.subarray(0, 4), units);
    expect(first.kept.length).toBe(0);
    expect(first.rest).toEqual(whole.subarray(0, 4));
    const second = splitFrames(
      Buffer.concat([first.rest, whole.subarray(4, 9)]),
      units,
    );
    expect(second.kept.length).toBe(0);
    const third = splitFrames(
      Buffer.concat([second.rest, whole.subarray(9)]),
      units,
    );
    expect(third.kept).toEqual(whole);
    expect(third.rest.length).toBe(0);
  });

  it("flags an impossible length field as broken", () => {
    const bad = frame(1);
    bad.writeUInt16BE(1, 4);
    expect(splitFrames(bad, units).broken).toBe(true);
    bad.writeUInt16BE(300, 4);
    expect(splitFrames(bad, units).broken).toBe(true);
  });
});
