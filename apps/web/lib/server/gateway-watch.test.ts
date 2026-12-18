import {
  GATEWAY_STALE_MS,
  getAlertState,
  recordAttempt,
  recordHeartbeat,
  type Database,
} from "@loker/core";
import type { Mailer, MailMessage } from "@loker/mailer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addUser, useMemoryDb } from "@/test/helpers";
import { setDb } from "./db";
import {
  GATEWAY_ALERT_KEY,
  checkGateway,
  checkPlcClients,
  startGatewayWatch,
} from "./gateway-watch";
import { setMailer } from "./mail";

const T0 = new Date("2026-12-07T10:00:00.000Z");
const at = (ms: number) => new Date(T0.getTime() + ms);
const AFTER = 60_000;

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

describe("checkGateway", () => {
  let db: Database;
  beforeEach(() => {
    db = useMemoryDb();
    addUser(db, "admin@contoh.com", "admin");
    addUser(db, "budi@contoh.com");
  });
  afterEach(() => setDb(undefined));

  it("stays quiet while the gateway beats", async () => {
    const { mailer, sent } = fakeMailer();
    recordHeartbeat(db, true, T0);
    expect(await checkGateway(db, mailer, at(1000), AFTER)).toBe("ok");
    expect(sent).toEqual([]);
  });

  it("alerts admins once after the threshold, counted from the last beat", async () => {
    const { mailer, sent } = fakeMailer();
    recordHeartbeat(db, true, T0);
    expect(await checkGateway(db, mailer, at(GATEWAY_STALE_MS), AFTER)).toBe(
      "down",
    );
    expect(await checkGateway(db, mailer, at(AFTER - 1), AFTER)).toBe("down");
    expect(await checkGateway(db, mailer, at(AFTER), AFTER)).toBe("alerted");
    expect(await checkGateway(db, mailer, at(AFTER + 10_000), AFTER)).toBe(
      "down",
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: ["admin@contoh.com"],
      subject: "[Loker] Gateway mati",
    });
  });

  it("sends a recovery email only after an alert", async () => {
    const { mailer, sent } = fakeMailer();
    recordHeartbeat(db, true, T0);
    await checkGateway(db, mailer, at(10_000), AFTER);
    recordHeartbeat(db, true, at(20_000));
    expect(await checkGateway(db, mailer, at(20_000), AFTER)).toBe("ok");
    expect(sent).toEqual([]);

    await checkGateway(db, mailer, at(20_000 + AFTER), AFTER);
    recordHeartbeat(db, true, at(5 * 60_000));
    expect(await checkGateway(db, mailer, at(5 * 60_000), AFTER)).toBe(
      "recovered",
    );
    expect(sent.map((m) => m.subject)).toEqual([
      "[Loker] Gateway mati",
      "[Loker] Gateway hidup kembali",
    ]);
    expect(getAlertState(db, GATEWAY_ALERT_KEY)).toBeNull();
  });

  it("counts from now when the gateway never reported", async () => {
    const { mailer, sent } = fakeMailer();
    await checkGateway(db, mailer, T0, AFTER);
    await checkGateway(db, mailer, at(AFTER), AFTER);
    expect(sent[0]?.text).toContain("belum pernah melapor");
  });

  it("does not retry a failed send every check", async () => {
    const { mailer } = fakeMailer(true);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    await checkGateway(db, mailer, T0, AFTER);
    expect(await checkGateway(db, mailer, at(AFTER), AFTER)).toBe("alerted");
    expect(await checkGateway(db, mailer, at(AFTER + 1), AFTER)).toBe("down");
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });
});

describe("startGatewayWatch", () => {
  afterEach(() => {
    setMailer(undefined);
    setDb(undefined);
    vi.useRealTimers();
  });

  it("does nothing without mail", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    setMailer(null);
    const stop = startGatewayWatch();
    expect(info).toHaveBeenCalledWith(
      "[loker] gateway alert email off (SMTP_HOST unset)",
    );
    stop();
    info.mockRestore();
  });

  it("checks on an interval, starts once, and stops", async () => {
    vi.useFakeTimers({ now: T0 });
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const db = useMemoryDb();
    addUser(db, "admin@contoh.com", "admin");
    const { mailer } = fakeMailer();
    setMailer(mailer);
    const stop = startGatewayWatch(1000);
    expect(startGatewayWatch(1000)).toBe(stop);
    await vi.advanceTimersByTimeAsync(1000);
    expect(getAlertState(db, GATEWAY_ALERT_KEY)).not.toBeNull();
    stop();
    info.mockRestore();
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
