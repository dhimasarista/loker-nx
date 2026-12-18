import { recordAttempt, type Database } from "@loker/core";
import type { Mailer, MailMessage } from "@loker/mailer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addUser, useMemoryDb } from "@/test/helpers";
import { setDb } from "./db";
import { checkPlcClients, startPlcClientWatch } from "./plc-client-watch";
import { setMailer } from "./mail";

const T0 = new Date("2026-12-07T10:00:00.000Z");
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

describe("startPlcClientWatch", () => {
  afterEach(() => {
    setMailer(undefined);
    setDb(undefined);
    vi.useRealTimers();
  });

  it("does nothing without mail", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    setMailer(null);
    const stop = startPlcClientWatch();
    expect(info).toHaveBeenCalledWith(
      "[loker] PLC client email off (SMTP_HOST unset)",
    );
    stop();
    info.mockRestore();
  });

  it("checks on an interval, starts once, and stops", async () => {
    vi.useFakeTimers({ now: T0 });
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const db = useMemoryDb();
    addUser(db, "admin@contoh.com", "admin");
    recordAttempt(db, "10.0.0.9", 1, T0);
    const { mailer, sent } = fakeMailer();
    setMailer(mailer);
    const stop = startPlcClientWatch(1000);
    expect(startPlcClientWatch(1000)).toBe(stop);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toHaveLength(1);
    stop();
    info.mockRestore();
  });

  it("logs a failed check and keeps going", async () => {
    vi.useFakeTimers({ now: T0 });
    vi.spyOn(console, "info").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = useMemoryDb();
    db.close();
    setMailer(fakeMailer().mailer);
    const stop = startPlcClientWatch(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(String(error.mock.calls[0]?.[0])).toContain(
      "PLC client watch failed",
    );
    stop();
    vi.restoreAllMocks();
  });
});

describe("checkPlcClients", () => {
  let db: Database;
  beforeEach(() => {
    db = useMemoryDb();
    addUser(db, "admin@contoh.com", "admin");
  });
  afterEach(() => setDb(undefined));

  it("emails admins once per new pending ip", async () => {
    const { mailer, sent } = fakeMailer();
    recordAttempt(db, "10.0.0.5", 1, T0);
    expect(
      await checkPlcClients(db, mailer, at(1000), "https://loker.test/"),
    ).toEqual(["10.0.0.5"]);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toEqual(["admin@contoh.com"]);
    expect(sent[0]?.subject).toContain("10.0.0.5");
    expect(sent[0]?.text).toContain("https://loker.test/app/system");

    recordAttempt(db, "10.0.0.5", 1, at(2000));
    expect(await checkPlcClients(db, mailer, at(3000))).toEqual([]);
    recordAttempt(db, "10.0.0.6", 1, at(4000));
    expect(await checkPlcClients(db, mailer, at(5000))).toEqual(["10.0.0.6"]);
    expect(sent).toHaveLength(2);
  });

  it("does not retry a mail that failed to send", async () => {
    const { mailer } = fakeMailer(true);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    recordAttempt(db, "10.0.0.5", 1, T0);
    await checkPlcClients(db, mailer, at(1000));
    expect(await checkPlcClients(db, mailer, at(2000))).toEqual([]);
    error.mockRestore();
  });
});
