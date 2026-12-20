import { describe, expect, it } from "vitest";
import {
  DEFAULT_CMD_OFFSET,
  DEFAULT_FB_OFFSET,
  DEFAULT_S7_DB,
  HEARTBEAT_BIT,
  REGISTER_SLOTS,
  bitOf,
  isSlot,
  packCmd,
  packFb,
  requestBit,
  stateBit,
  unpackFb,
} from "./register-map.js";

describe("CMD/FB word map", () => {
  it("puts CMD at DB10.DBW0 and FB at DB10.DBW2, six slots, heartbeat at bit 15", () => {
    expect(DEFAULT_S7_DB).toBe(10);
    expect(DEFAULT_CMD_OFFSET).toBe(0);
    expect(DEFAULT_FB_OFFSET).toBe(2);
    expect(REGISTER_SLOTS).toBe(6);
    expect(HEARTBEAT_BIT).toBe(15);
  });

  it("gives slot s bits 2s and 2s+1", () => {
    expect([0, 1, 2, 3, 4, 5].map(requestBit)).toEqual([0, 2, 4, 6, 8, 10]);
    expect([0, 1, 2, 3, 4, 5].map(stateBit)).toEqual([1, 3, 5, 7, 9, 11]);
    expect(() => requestBit(6)).toThrow(RangeError);
    expect(() => stateBit(-1)).toThrow(RangeError);
    expect(() => requestBit(1.5)).toThrow(RangeError);
    expect(isSlot(5)).toBe(true);
    expect(isSlot(6)).toBe(false);
  });

  it("packs the CMD examples of the spec", () => {
    expect(packCmd({ requests: [], inUse: [0, 1, 3], sysHb: false })).toBe(
      0x008a,
    );
    expect(packCmd({ requests: [1], inUse: [0, 1, 3], sysHb: false })).toBe(
      0x008e,
    );
    expect(packCmd({ requests: [1], inUse: [0, 1, 3], sysHb: true })).toBe(
      0x808e,
    );
    expect(
      packCmd({ requests: [0, 1, 2, 3, 4, 5], inUse: [], sysHb: false }),
    ).toBe(0x0555);
    expect(
      packCmd({ requests: [], inUse: [0, 1, 2, 3, 4, 5], sysHb: false }),
    ).toBe(0x0aaa);
  });

  it("unpacks the FB examples of the spec", () => {
    expect(unpackFb(0x000c)).toEqual({
      acks: [false, true, false, false, false, false],
      doorsOpen: [false, true, false, false, false, false],
      plcHb: false,
    });
    expect(unpackFb(0x8000)).toEqual({
      acks: [false, false, false, false, false, false],
      doorsOpen: [false, false, false, false, false, false],
      plcHb: true,
    });
    // Reserved bits 12..14 are ignored.
    expect(unpackFb(0x7000).plcHb).toBe(false);
    expect(unpackFb(0x7000).doorsOpen.every((d) => !d)).toBe(true);
  });

  it("round-trips FB words", () => {
    const word = packFb({ acks: [1], doorsOpen: [1, 5], plcHb: true });
    expect(word).toBe(0x800c | (1 << 11));
    expect(packFb({})).toBe(0);
    expect(bitOf(word, 15)).toBe(true);
    expect(unpackFb(word).doorsOpen[5]).toBe(true);
  });
});
