import {
  MIN_PASSWORD_LENGTH,
  loginRequestSchema,
  registerRequestSchema,
} from "@loker/contracts";
import {
  RATE_LIMITS,
  hitRateLimit,
  login,
  register,
  type Database,
  type NewSession,
} from "@loker/core";

export type AuthField = "name" | "email" | "nim" | "identifier" | "password";
export type FieldErrors = Partial<Record<AuthField, string>>;

export type AuthOutcome =
  | { readonly ok: true; readonly session: NewSession }
  | {
      readonly ok: false;
      readonly message: string;
      readonly fieldErrors: FieldErrors;
    };

const FIELD_MESSAGES: Readonly<Record<AuthField, string>> = {
  name: "Nama wajib diisi, maksimal 100 karakter",
  email: "Email tidak valid",
  nim: "NIM tidak valid",
  identifier: "NIM atau email tidak valid",
  password: `Password minimal ${MIN_PASSWORD_LENGTH} karakter`,
};

const RATE_LIMIT_MESSAGE = "Terlalu banyak percobaan, coba lagi nanti";

function failure(message: string, fieldErrors: FieldErrors = {}): AuthOutcome {
  return { ok: false, message, fieldErrors };
}

function isAuthField(field: unknown): field is AuthField {
  return typeof field === "string" && field in FIELD_MESSAGES;
}

function fieldErrorsFrom(issues: readonly { path: PropertyKey[] }[]) {
  return issues.reduce<FieldErrors>((acc, issue) => {
    const field = issue.path[0];
    if (!isAuthField(field)) return acc;
    return acc[field] ? acc : { ...acc, [field]: FIELD_MESSAGES[field] };
  }, {});
}

export type LoginInput = {
  readonly identifier: string;
  readonly password: string;
};

/**
 * Two limits before core login: identifier (NIM or email) + IP (a stranger
 * cannot lock someone else out by failing their identifier) and IP alone
 * (bounds the scrypt work one device can trigger by rotating identifiers).
 */
export async function performLogin(
  db: Database,
  input: LoginInput,
  ip: string,
  now: Date,
): Promise<AuthOutcome> {
  const parsed = loginRequestSchema.safeParse(input);
  if (!parsed.success) {
    const errors = fieldErrorsFrom(parsed.error.issues);
    const fieldErrors = errors.password
      ? { ...errors, password: "Password wajib diisi" }
      : errors;
    return failure("Periksa kembali isian kamu", fieldErrors);
  }
  const bySource = hitRateLimit(db, `login-ip:${ip}`, RATE_LIMITS.loginIp, now);
  const byAccount = hitRateLimit(
    db,
    `login:${parsed.data.identifier}:${ip}`,
    RATE_LIMITS.login,
    now,
  );
  if (!bySource.allowed || !byAccount.allowed) {
    return failure(RATE_LIMIT_MESSAGE);
  }
  const result = await login(db, parsed.data, now);
  if (!result.ok) return failure(result.message);
  return { ok: true, session: result.value.session };
}

/** One identity per sign-up: the form sends the email or the NIM, not both. */
export type RegisterInput = {
  readonly name: string;
  readonly email?: string;
  readonly nim?: string;
  readonly password: string;
};

/** Rate limit keyed by client IP, then core register. */
export async function performRegister(
  db: Database,
  input: RegisterInput,
  ip: string,
  now: Date,
): Promise<AuthOutcome> {
  const parsed = registerRequestSchema.safeParse(input);
  if (!parsed.success) {
    return failure(
      "Periksa kembali isian kamu",
      fieldErrorsFrom(parsed.error.issues),
    );
  }
  const limit = hitRateLimit(db, `register:${ip}`, RATE_LIMITS.register, now);
  if (!limit.allowed) return failure(RATE_LIMIT_MESSAGE);
  const result = await register(db, parsed.data, now);
  if (!result.ok) {
    const fieldErrors: FieldErrors =
      result.code === "conflict"
        ? {
            [result.message.startsWith("NIM") ? "nim" : "email"]:
              result.message,
          }
        : {};
    return failure(result.message, fieldErrors);
  }
  return { ok: true, session: result.value.session };
}
