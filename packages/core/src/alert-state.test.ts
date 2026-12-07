import { describe, expect, it } from "vitest";
import {
  clearAlertState,
  getAlertState,
  markAlerted,
  markDown,
} from "./index.js";
import { at, freshDb, T0 } from "./test-helpers.js";

describe("alert state", () => {
  it("keeps the first outage start and records the alert", () => {
    const db = freshDb(1);
    expect(getAlertState(db, "gateway")).toBeNull();
    markDown(db, "gateway", T0);
    const again = markDown(db, "gateway", at(5000));
    expect(again).toEqual({
      key: "gateway",
      downSince: T0.toISOString(),
      alertedAt: null,
    });
    markAlerted(db, "gateway", at(60_000));
    expect(getAlertState(db, "gateway")?.alertedAt).toBe(
      at(60_000).toISOString(),
    );
  });

  it("returns the ended outage once and then nothing", () => {
    const db = freshDb(1);
    markDown(db, "gateway", T0);
    expect(clearAlertState(db, "gateway")?.downSince).toBe(T0.toISOString());
    expect(clearAlertState(db, "gateway")).toBeNull();
  });
});
