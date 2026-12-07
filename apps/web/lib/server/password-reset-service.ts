import {
  PASSWORD_RESET_TTL_MS,
  RATE_LIMITS,
  createPasswordReset,
  hitRateLimit,
  resetPassword,
  type Database,
} from "@loker/core";
import { passwordResetEmail, type Mailer } from "@loker/mailer";
import { z } from "zod";

export type ResetOutcome = { readonly ok: boolean; readonly message: string };

/** Same answer for known and unknown emails, so the form reveals nothing. */
export const RESET_SENT_MESSAGE =
  "Kalau email itu terdaftar, tautan atur ulang password sudah dikirim. Cek inbox dan folder spam.";
export const MAIL_OFF_MESSAGE =
  "Email belum diaktifkan di server ini. Hubungi admin untuk mengatur ulang password.";
const SEND_FAILED_MESSAGE =
  "Email gagal dikirim. Coba lagi nanti atau hubungi admin.";
const RATE_LIMIT_MESSAGE = "Terlalu banyak permintaan, coba lagi nanti";

const emailSchema = z.email().max(254);

export type ForgotPasswordInput = {
  readonly email: string;
  readonly ip: string;
  /**
   * Where the emailed link points. Must come from PUBLIC_BASE_URL in
   * production: a Host header would let anyone aim a victim's reset link at
   * their own server.
   */
  readonly baseUrl: string | null;
};

export async function performForgotPassword(
  db: Database,
  mailer: Mailer | null,
  input: ForgotPasswordInput,
  now: Date,
): Promise<ResetOutcome> {
  if (!mailer || !input.baseUrl)
    return { ok: false, message: MAIL_OFF_MESSAGE };
  const email = input.email.trim().toLowerCase();
  if (!emailSchema.safeParse(email).success) {
    return { ok: false, message: "Email tidak valid" };
  }
  const byIp = hitRateLimit(
    db,
    `reset:${input.ip}`,
    RATE_LIMITS.passwordReset,
    now,
  );
  const byEmail = hitRateLimit(
    db,
    `reset:${email}`,
    RATE_LIMITS.passwordReset,
    now,
  );
  if (!byIp.allowed || !byEmail.allowed) {
    return { ok: false, message: RATE_LIMIT_MESSAGE };
  }
  const reset = createPasswordReset(db, email, now);
  if (!reset) return { ok: true, message: RESET_SENT_MESSAGE };
  const url = `${input.baseUrl.replace(/\/+$/, "")}/reset-password?t=${encodeURIComponent(reset.token)}`;
  const content = passwordResetEmail({
    name: reset.name,
    url,
    validMinutes: PASSWORD_RESET_TTL_MS / 60_000,
  });
  try {
    await mailer.send({ to: reset.email, ...content });
  } catch (error) {
    console.error("[mail] password reset email failed:", error);
    return { ok: false, message: SEND_FAILED_MESSAGE };
  }
  return { ok: true, message: RESET_SENT_MESSAGE };
}

export type ResetPasswordInput = {
  readonly token: string;
  readonly password: string;
  readonly confirm: string;
};

export async function performResetPassword(
  db: Database,
  input: ResetPasswordInput,
  now: Date,
): Promise<ResetOutcome> {
  if (input.password !== input.confirm) {
    return { ok: false, message: "Konfirmasi password tidak sama" };
  }
  const result = await resetPassword(db, input.token, input.password, now);
  if (!result.ok) return { ok: false, message: result.message };
  return {
    ok: true,
    message: "Password sudah diganti. Silakan masuk dengan password baru.",
  };
}
