import {
  assignLocker,
  extendOwnAssignment,
  listDueReminders,
  type Database,
} from "@loker/core";
import type { Mailer, MailMessage } from "@loker/mailer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addUser, useMemoryDb } from "@/test/helpers";
import { setDb } from "./db";
import { setMailer } from "./mail";
import { checkReminders, startReminderWatch } from "./reminder-watch";

const T0 = new Date("2026-12-07T10:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const at = (ms: number) => new Date(T0.getTime() + ms);

function fakeMailer(fail = false) {
  const sent: MailMessage[] = [];
  const mailer: Mailer = {
    async send(message) {
      if (fail) throw new Error("ECONNREFUSED");
      sent.push(message);
    },
    close() {},
  };
  return { mailer, sent };
}

function book(db: Database, email: string, lockerId: string, days: number) {
  const { user } = addUser(db, email);
  assignLocker(db, { userId: user.id, lockerId, days, actor: user.id }, T0);
  return user;
}

describe("checkReminders", () => {
  let db: Database;
  beforeEach(() => {
    db = useMemoryDb();
  });
  afterEach(() => setDb(undefined));

  it("sends one email per due assignment and only once", async () => {
    const { mailer, sent } = fakeMailer();
    book(db, "budi@contoh.com", "A01", 2);
    book(db, "sari@contoh.com", "A02", 5);
    expect(await checkReminders(db, mailer, at(DAY - 1000))).toEqual({
      sent: 0,
      failed: 0,
    });
    expect(
      await checkReminders(db, mailer, at(DAY + 1000), "http://x.io:3000/"),
    ).toEqual({ sent: 1, failed: 0 });
    expect(await checkReminders(db, mailer, at(DAY + 2000))).toEqual({
      sent: 0,
      failed: 0,
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toEqual(["budi@contoh.com"]);
    expect(sent[0]?.text).toContain("http://x.io:3000/app/dashboard");
  });

  it("leaves a failed send unmarked so the next pass retries", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    book(db, "budi@contoh.com", "A01", 1);
    const broken = fakeMailer(true);
    expect(await checkReminders(db, broken.mailer, T0)).toEqual({
      sent: 0,
      failed: 1,
    });
    expect(listDueReminders(db, T0)).toHaveLength(1);
    const working = fakeMailer();
    expect(await checkReminders(db, working.mailer, at(60_000))).toEqual({
      sent: 1,
      failed: 0,
    });
    error.mockRestore();
  });

  it("reminds again after an extension", async () => {
    const { mailer, sent } = fakeMailer();
    const user = book(db, "budi@contoh.com", "A01", 1);
    await checkReminders(db, mailer, T0);
    extendOwnAssignment(db, user.id, 3, T0);
    await checkReminders(db, mailer, at(2 * DAY));
    expect(sent).toHaveLength(1);
    await checkReminders(db, mailer, at(3 * DAY + 1000));
    expect(sent).toHaveLength(2);
  });
});

describe("startReminderWatch", () => {
  afterEach(() => {
    setMailer(undefined);
    setDb(undefined);
    vi.useRealTimers();
  });

  it("does nothing without mail", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    setMailer(null);
    startReminderWatch()();
    expect(info).toHaveBeenCalledWith(
      "[loker] expiry reminder email off (SMTP_HOST unset)",
    );
    info.mockRestore();
  });

  it("checks on an interval, starts once, and stops", async () => {
    vi.useFakeTimers({ now: T0 });
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const db = useMemoryDb();
    book(db, "budi@contoh.com", "A01", 1);
    const { mailer, sent } = fakeMailer();
    setMailer(mailer);
    const stop = startReminderWatch(1000);
    expect(startReminderWatch(1000)).toBe(stop);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toHaveLength(1);
    stop();
    info.mockRestore();
  });
});
