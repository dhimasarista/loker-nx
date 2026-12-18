import { describe, expect, it } from "vitest";
import {
  activityLine,
  formatClock,
  formatHour,
  formatRemaining,
  formatShortTime,
} from "./monitor-format";

const NOW = new Date("2026-12-18T10:00:00.000Z");
const later = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe("formatRemaining", () => {
  it("uses whole days from one day up", () => {
    expect(formatRemaining(later(2 * DAY + 5 * HOUR), NOW)).toBe("sisa 2 hari");
    expect(formatRemaining(later(DAY), NOW)).toBe("sisa 1 hari");
  });

  it("uses hours below a day and minutes below an hour", () => {
    expect(formatRemaining(later(5 * HOUR + 59 * MIN), NOW)).toBe("sisa 5 jam");
    expect(formatRemaining(later(HOUR), NOW)).toBe("sisa 1 jam");
    expect(formatRemaining(later(40 * MIN + 10_000), NOW)).toBe(
      "sisa 40 menit",
    );
    expect(formatRemaining(later(5_000), NOW)).toBe("sisa 1 menit");
  });

  it("says the rental has ended when the end has passed", () => {
    expect(formatRemaining(later(0), NOW)).toBe("berakhir");
    expect(formatRemaining(later(-HOUR), NOW)).toBe("berakhir");
  });
});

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
    expect(activityLine("Loker A05", "extended")).toBe(
      "Loker A05 diperpanjang",
    );
    expect(activityLine("Loker A09", "expired")).toBe("Loker A09 kedaluwarsa");
  });
});
