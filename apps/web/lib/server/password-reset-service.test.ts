import { createUser, findSessionUser, type Database } from "@loker/core";
import type { Mailer, MailMessage } from "@loker/mailer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addUser, useMemoryDb } from "@/test/helpers";
import { setDb } from "./db";
import { getMailer, setMailer } from "./mail";
import {
  MAIL_OFF_MESSAGE,
  RESET_SENT_MESSAGE,
  performForgotPassword,
  performResetPassword,
} from "./password-reset-service";

const BASE = "http://192.168.1.10:3000";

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

function tokenFrom(message: MailMessage | undefined): string {
  const match = /reset-password\?t=([\w%-]+)/.exec(message?.text ?? "");
  if (!match?.[1]) throw new Error("no link in email");
  return decodeURIComponent(match[1]);
}

describe("performForgotPassword", () => {
  let db: Database;
  beforeEach(() => {
    db = useMemoryDb();
    addUser(db, "budi@contoh.com");
  });
  afterEach(() => setDb(undefined));

  it("emails a reset link built on the public base URL", async () => {
    const { mailer, sent } = fakeMailer();
    const outcome = await performForgotPassword(
      db,
      mailer,
      { email: " Budi@Contoh.com ", ip: "10.0.0.1", baseUrl: `${BASE}/` },
      new Date(),
    );
    expect(outcome).toEqual({ ok: true, message: RESET_SENT_MESSAGE });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe("budi@contoh.com");
    expect(sent[0]?.text).toContain(`${BASE}/reset-password?t=`);
  });

  it("answers the same for an unknown email and sends nothing", async () => {
    const { mailer, sent } = fakeMailer();
    const outcome = await performForgotPassword(
      db,
      mailer,
      { email: "siapa@contoh.com", ip: "10.0.0.1", baseUrl: BASE },
      new Date(),
    );
    expect(outcome).toEqual({ ok: true, message: RESET_SENT_MESSAGE });
    expect(sent).toEqual([]);
  });

  it("sends nothing for a NIM, and leaves NIM-only accounts to the admin reset", async () => {
    const { mailer, sent } = fakeMailer();
    const created = createUser(
      db,
      { nim: "2021001", name: "Sari", passwordHash: "x", role: "user" },
      new Date(),
    );
    expect(created.ok).toBe(true);
    const byNim = await performForgotPassword(
      db,
      mailer,
      { email: "2021001", ip: "10.0.0.1", baseUrl: BASE },
      new Date(),
    );
    expect(byNim).toEqual({ ok: false, message: "Email tidak valid" });
    const byGuess = await performForgotPassword(
      db,
      mailer,
      { email: "2021001@contoh.com", ip: "10.0.0.1", baseUrl: BASE },
      new Date(),
    );
    expect(byGuess).toEqual({ ok: true, message: RESET_SENT_MESSAGE });
    expect(sent).toEqual([]);
  });

  it("refuses when mail or the base URL is missing, and bad emails", async () => {
    const { mailer } = fakeMailer();
    const input = { email: "budi@contoh.com", ip: "1", baseUrl: BASE };
    expect(await performForgotPassword(db, null, input, new Date())).toEqual({
      ok: false,
      message: MAIL_OFF_MESSAGE,
    });
    expect(
      await performForgotPassword(
        db,
        mailer,
        { ...input, baseUrl: null },
        new Date(),
      ),
    ).toMatchObject({ ok: false, message: MAIL_OFF_MESSAGE });
    expect(
      await performForgotPassword(
        db,
        mailer,
        { ...input, email: "x" },
        new Date(),
      ),
    ).toMatchObject({ ok: false, message: "Email tidak valid" });
  });

  it("reports a send failure", async () => {
    const { mailer } = fakeMailer(true);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const outcome = await performForgotPassword(
      db,
      mailer,
      { email: "budi@contoh.com", ip: "1", baseUrl: BASE },
      new Date(),
    );
    expect(outcome.ok).toBe(false);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it("rate limits per email even from different IPs", async () => {
    const { mailer } = fakeMailer();
    const results = [];
    for (let i = 0; i < 6; i++) {
      results.push(
        await performForgotPassword(
          db,
          mailer,
          { email: "budi@contoh.com", ip: `10.0.0.${i}`, baseUrl: BASE },
          new Date(),
        ),
      );
    }
    expect(results.slice(0, 5).every((r) => r.ok)).toBe(true);
    expect(results[5]?.ok).toBe(false);
  });
});

describe("performResetPassword", () => {
  afterEach(() => setDb(undefined));

  it("resets with the emailed token and signs the user out", async () => {
    const db = useMemoryDb();
    const budi = addUser(db, "budi@contoh.com");
    const { mailer, sent } = fakeMailer();
    await performForgotPassword(
      db,
      mailer,
      { email: "budi@contoh.com", ip: "1", baseUrl: BASE },
      new Date(),
    );
    const token = tokenFrom(sent[0]);

    expect(
      await performResetPassword(
        db,
        { token, password: "baru-12345", confirm: "beda-12345" },
        new Date(),
      ),
    ).toMatchObject({ ok: false, message: "Konfirmasi password tidak sama" });

    const done = await performResetPassword(
      db,
      { token, password: "baru-12345", confirm: "baru-12345" },
      new Date(),
    );
    expect(done.ok).toBe(true);
    expect(findSessionUser(db, budi.token, new Date())).toBeNull();

    expect(
      await performResetPassword(
        db,
        { token, password: "lagi-12345", confirm: "lagi-12345" },
        new Date(),
      ),
    ).toMatchObject({ ok: false });
  });
});

describe("getMailer", () => {
  afterEach(() => {
    setMailer(undefined);
    vi.unstubAllEnvs();
  });

  it("is null without SMTP_HOST and builds one with it", () => {
    vi.stubEnv("SMTP_HOST", "");
    setMailer(undefined);
    expect(getMailer()).toBeNull();
    vi.stubEnv("SMTP_HOST", "localhost");
    setMailer(undefined);
    const mailer = getMailer();
    expect(mailer).not.toBeNull();
    expect(getMailer()).toBe(mailer);
    mailer?.close();
  });

  it("logs and disables mail on a bad config", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("SMTP_HOST", "localhost");
    vi.stubEnv("SMTP_PORT", "nope");
    setMailer(undefined);
    expect(getMailer()).toBeNull();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it("returns an injected mailer", () => {
    const { mailer } = fakeMailer();
    setMailer(mailer);
    expect(getMailer()).toBe(mailer);
  });
});
