import { describe, expect, it } from "vitest";
import {
  activityLine,
  formatClock,
  formatHour,
  formatShortTime,
} from "./monitor-format";

const NOW = new Date("2026-12-18T10:00:00.000Z");
describe("clock formats", () => {
  it("formats HH:MM:SS and HH:MM with colons in a fixed zone", () => {
    expect(formatClock("2026-12-18T07:04:09.000Z", "Asia/Jakarta")).toBe(
      "14:04:09",
    );
    expect(formatHour("2026-12-18T23:00:00.000Z", "Asia/Jakarta")).toBe(
      "06:00",
    );
  });

  it("drops the date for today and keeps it for older times", () => {
    expect(
      formatShortTime("2026-12-18T09:15:00.000Z", NOW, "Asia/Jakarta"),
    ).toBe("16:15");
    expect(
      formatShortTime("2026-12-16T09:15:00.000Z", NOW, "Asia/Jakarta"),
    ).toBe("16 Des 16:15");
  });
});

describe("activityLine", () => {
  it("names the locker and what happened, nothing about who", () => {
    expect(activityLine("Loker A03", "taken")).toBe("Loker A03 dipakai");
    expect(activityLine("Loker A07", "opened")).toBe("Loker A07 dibuka");
    expect(activityLine("Loker A02", "released")).toBe("Loker A02 dilepas");
    expect(activityLine("Loker A05", "stored")).toBe("Loker A05 terisi");
  });
});
