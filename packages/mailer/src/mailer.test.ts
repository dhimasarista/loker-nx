import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAIL_FROM,
  MailConfigError,
  createMailer,
  formatDuration,
  gatewayOfflineEmail,
  gatewayOnlineEmail,
  passwordResetEmail,
  plcOfflineEmail,
  plcOnlineEmail,
  rentalEndingEmail,
  readMailConfig,
  smtpTransport,
  type MailConfig,
  type MailTransport,
} from "./index.js";

const CONFIG: MailConfig = {
  host: "localhost",
  port: 25,
  secure: false,
  user: null,
  password: null,
  from: "Loker <loker@site.local>",
};

function fakeTransport() {
  const sent: Parameters<MailTransport["sendMail"]>[0][] = [];
  let closed = false;
  const transport: MailTransport = {
    async sendMail(message) {
      sent.push(message);
    },
    close() {
      closed = true;
    },
  };
  return { transport, sent, isClosed: () => closed };
}

describe("readMailConfig", () => {
  it("is off without SMTP_HOST", () => {
    expect(readMailConfig({})).toBeNull();
    expect(readMailConfig({ SMTP_HOST: "  " })).toBeNull();
  });

  it("defaults to plain port 25 without auth", () => {
    expect(readMailConfig({ SMTP_HOST: "localhost" })).toEqual({
      host: "localhost",
      port: 25,
      secure: false,
      user: null,
      password: null,
      from: DEFAULT_MAIL_FROM,
    });
  });

  it("reads every field", () => {
    expect(
      readMailConfig({
        SMTP_HOST: "smtp.example.com",
        SMTP_PORT: "465",
        SMTP_SECURE: "TRUE",
        SMTP_USER: "loker",
        SMTP_PASSWORD: "secret",
        MAIL_FROM: "Loker <noreply@example.com>",
      }),
    ).toEqual({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      user: "loker",
      password: "secret",
      from: "Loker <noreply@example.com>",
    });
  });

  it("lists every problem at once", () => {
    try {
      readMailConfig({
        SMTP_HOST: "x",
        SMTP_PORT: "70000",
        SMTP_SECURE: "yes",
        SMTP_USER: "only-user",
      });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(MailConfigError);
      expect((error as MailConfigError).issues).toHaveLength(3);
    }
    expect(() => readMailConfig({ SMTP_HOST: "x", SMTP_PORT: "abc" })).toThrow(
      "SMTP_PORT",
    );
  });
});

describe("createMailer", () => {
  it("sends from the configured address to one or many recipients", async () => {
    const fake = fakeTransport();
    const mailer = createMailer(CONFIG, fake.transport);
    await mailer.send({ to: "a@x.id", subject: "S", text: "T" });
    await mailer.send({ to: ["a@x.id", "b@x.id"], subject: "S2", text: "T2" });
    expect(fake.sent).toEqual([
      { from: CONFIG.from, to: "a@x.id", subject: "S", text: "T" },
      { from: CONFIG.from, to: "a@x.id, b@x.id", subject: "S2", text: "T2" },
    ]);
  });

  it("skips an empty recipient list and closes the transport", async () => {
    const fake = fakeTransport();
    const mailer = createMailer(CONFIG, fake.transport);
    await mailer.send({ to: [], subject: "S", text: "T" });
    expect(fake.sent).toEqual([]);
    mailer.close();
    expect(fake.isClosed()).toBe(true);
  });

  it("builds a real SMTP transport with and without auth", () => {
    const plain = smtpTransport(CONFIG);
    const authed = smtpTransport({ ...CONFIG, user: "u", password: "p" });
    expect(typeof plain.sendMail).toBe("function");
    expect(typeof authed.sendMail).toBe("function");
    plain.close?.();
    authed.close?.();
    expect(() => createMailer(CONFIG).close()).not.toThrow();
  });
});

describe("templates", () => {
  it("formats durations", () => {
    expect(formatDuration(10_000)).toBe("1 menit");
    expect(formatDuration(25 * 60_000)).toBe("25 menit");
    expect(formatDuration(120 * 60_000)).toBe("2 jam");
    expect(formatDuration(135 * 60_000)).toBe("2 jam 15 menit");
  });

  it("puts the link, expiry and context into the emails", () => {
    const reset = passwordResetEmail({
      name: "Budi",
      url: "http://10.0.0.2:3000/reset-password?t=abc",
      validMinutes: 30,
    });
    expect(reset.text).toContain("Halo Budi");
    expect(reset.text).toContain("reset-password?t=abc");
    expect(reset.text).toContain("30 menit");

    const offline = plcOfflineEmail({
      since: new Date("2026-12-07T10:00:00Z"),
      reason: "offline: timeout",
      endpoint: "tcp 192.168.10.5:502",
    });
    expect(offline.subject).toContain("PLC");
    expect(offline.text).toContain("offline: timeout");
    expect(offline.text).toContain("tcp 192.168.10.5:502");

    expect(
      plcOnlineEmail({ downForMs: 90 * 60_000, endpoint: "rtu COM3 9600" })
        .text,
    ).toContain("1 jam 30 menit");
  });
});

describe("gateway templates", () => {
  it("mentions the last heartbeat, or that there was none", () => {
    const seen = gatewayOfflineEmail({
      lastSeen: new Date("2026-12-07T10:00:00Z"),
    });
    expect(seen.subject).toBe("[Loker] Gateway mati");
    expect(seen.text).toContain("Heartbeat terakhir");
    expect(seen.text).toContain(String.raw`data\logs`);
    expect(gatewayOfflineEmail({ lastSeen: null }).text).toContain(
      "belum pernah melapor",
    );
    expect(gatewayOnlineEmail({ downForMs: 3 * 60_000 }).text).toContain(
      "3 menit",
    );
  });
});

describe("rental ending template", () => {
  it("names the locker, the end time and the optional link", () => {
    const withUrl = rentalEndingEmail({
      name: "Budi",
      lockerLabel: "Loker A01",
      endsAt: new Date("2026-12-07T10:00:00Z"),
      url: "http://10.0.0.2:3000/app/dashboard",
    });
    expect(withUrl.subject).toBe("[Loker] Masa pakai Loker A01 segera habis");
    expect(withUrl.text).toContain("Halo Budi");
    expect(withUrl.text).toContain("Loker A01");
    expect(withUrl.text).toContain("Perpanjang");
    expect(withUrl.text).toContain("http://10.0.0.2:3000/app/dashboard");

    const noUrl = rentalEndingEmail({
      name: "Budi",
      lockerLabel: "Loker A01",
      endsAt: new Date("2026-12-07T10:00:00Z"),
    });
    expect(noUrl.text).not.toContain("http");
  });
});
