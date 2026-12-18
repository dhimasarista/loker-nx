import { describe, expect, it } from "vitest";
import { plcIndicator, plcIndicatorLabel, plcOnlineOf } from "./plc-indicator";

describe("plcIndicator", () => {
  it("follows the PLC while the stream is open, connecting or retrying", () => {
    for (const live of ["open", "connecting", "retrying"] as const) {
      expect(plcIndicator(live, true)).toBe("online");
      expect(plcIndicator(live, false)).toBe("offline");
    }
  });

  it("is unknown, never online, once the stream is lost", () => {
    expect(plcIndicator("lost", true)).toBe("unknown");
    expect(plcIndicator("lost", false)).toBe("unknown");
  });
});

describe("plcIndicatorLabel", () => {
  it("names the state in plain Indonesian", () => {
    expect(plcIndicatorLabel("online")).toBe("PLC online");
    expect(plcIndicatorLabel("offline")).toBe("PLC offline");
    expect(plcIndicatorLabel("unknown")).toBe("PLC tidak diketahui");
  });
});

describe("plcOnlineOf", () => {
  it("reads plc.online from a snapshot payload", () => {
    expect(plcOnlineOf(JSON.stringify({ plc: { online: true } }))).toBe(true);
    expect(plcOnlineOf(JSON.stringify({ plc: { online: false } }))).toBe(false);
  });

  it("returns null for payloads without a boolean plc.online", () => {
    expect(plcOnlineOf("not json")).toBeNull();
    expect(plcOnlineOf("null")).toBeNull();
    expect(plcOnlineOf("{}")).toBeNull();
    expect(plcOnlineOf(JSON.stringify({ plc: null }))).toBeNull();
    expect(plcOnlineOf(JSON.stringify({ plc: { online: "yes" } }))).toBeNull();
  });
});
