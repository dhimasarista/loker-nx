import { createUser, openDatabase, type Database } from "@loker/core";
import type { Mailer, MailMessage } from "@loker/mailer";
import { describe, expect, it } from "vitest";
import { createPlcAlerter, DEFAULT_ALERT_AFTER_MS } from "./alerts.js";
import { captureLog, fakeClock, T0 } from "./test-support.js";

function fakeMailer(fail = false) {
  const sent: MailMessage[] = [];
  const mailer: Mailer = {
    async send(message) {
      if (fail) throw new Error("ECONNREFUSED 127.0.0.1:25");
      sent.push(message);
    },
    close() {},
  };
  return { mailer, sent };
}

function dbWithAdmins(...emails: string[]): Database {
  const db = openDatabase(":memory:");
  for (const email of emails) {
    const r = createUser(
      db,
      { email, name: "A", passwordHash: "x", role: "admin" },
      T0,
    );
    if (!r.ok) throw new Error(r.message);
  }
  return db;
}

function setup(options: { fail?: boolean; admins?: string[] } = {}) {
  const clock = fakeClock();
  const log = captureLog();
  const mail = fakeMailer(options.fail);
  const alerter = createPlcAlerter({
    db: dbWithAdmins(...(options.admins ?? ["a1@x.id", "a2@x.id"])),
    mailer: mail.mailer,
    now: clock.now,
    log,
    endpoint: "s7 10.0.0.5:102 rack 0 slot 1",
  });
  return { clock, log, alerter, sent: mail.sent };
}

describe("PLC alerter", () => {
  it("ignores a blip shorter than the threshold", async () => {
    const t = setup();
    await t.alerter.observe(false, "offline: timeout");
    t.clock.advance(DEFAULT_ALERT_AFTER_MS - 1);
    await t.alerter.observe(false, "offline: timeout");
    await t.alerter.observe(true, null);
    expect(t.sent).toEqual([]);
  });

  it("emails all admins once when offline long enough, then on recovery", async () => {
    const t = setup();
    await t.alerter.observe(false, "offline: timeout");
    t.clock.advance(DEFAULT_ALERT_AFTER_MS);
    await t.alerter.observe(false, "offline: timeout");
    t.clock.advance(1000);
    await t.alerter.observe(false, "offline: timeout");
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({
      to: ["a1@x.id", "a2@x.id"],
      subject: "[SIMAS Loker] PLC tidak terhubung",
    });
    expect(t.sent[0]?.text).toContain("offline: timeout");

    t.clock.advance(5 * 60_000);
    await t.alerter.observe(true, null);
    await t.alerter.observe(true, null);
    expect(t.sent).toHaveLength(2);
    expect(t.sent[1]?.subject).toBe("[SIMAS Loker] PLC terhubung kembali");
    expect(t.sent[1]?.text).toContain("6 menit");
  });

  it("starts counting again after recovery", async () => {
    const t = setup();
    await t.alerter.observe(false, null);
    t.clock.advance(DEFAULT_ALERT_AFTER_MS);
    await t.alerter.observe(false, null);
    await t.alerter.observe(true, null);
    await t.alerter.observe(false, null);
    await t.alerter.observe(false, null);
    expect(t.sent).toHaveLength(2);
    expect(t.sent[0]?.text).toContain("tidak diketahui");
  });

  it("logs mail failures instead of throwing, and skips with no admins", async () => {
    const failing = setup({ fail: true });
    await failing.alerter.observe(false, "x");
    failing.clock.advance(DEFAULT_ALERT_AFTER_MS);
    await expect(failing.alerter.observe(false, "x")).resolves.toBeUndefined();
    expect(
      failing.log.lines.some((l) => l.message === "alert email failed"),
    ).toBe(true);

    const lonely = setup({ admins: [] });
    await lonely.alerter.observe(false, "x");
    lonely.clock.advance(DEFAULT_ALERT_AFTER_MS);
    await lonely.alerter.observe(false, "x");
    expect(lonely.sent).toEqual([]);
  });
});
