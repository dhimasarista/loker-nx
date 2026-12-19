import { randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { MIN_PASSWORD_LENGTH } from "@loker/contracts";

const KEY_LENGTH = 64;
const SALT_BYTES = 16;
/** N = 2^15 (OWASP minimum for scrypt), r = 8, p = 1. */
const COST = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, KEY_LENGTH, COST, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

/**
 * scrypt from node:crypto: no native addon to build on the server PC and no
 * 72-byte input limit like bcrypt. Format: scrypt$N$r$p$salt$hash (base64url).
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const key = await derive(password, salt);
  return [
    "scrypt",
    COST.N,
    COST.r,
    COST.p,
    salt.toString("base64url"),
    key.toString("base64url"),
  ].join("$");
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const [scheme, n, r, p, salt, hash] = stored.split("$");
  if (
    scheme !== "scrypt" ||
    Number(n) !== COST.N ||
    Number(r) !== COST.r ||
    Number(p) !== COST.p ||
    !salt ||
    !hash
  ) {
    return false;
  }
  const expected = Buffer.from(hash, "base64url");
  const actual = await derive(password, Buffer.from(salt, "base64url"));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

let dummyHash: Promise<string> | undefined;

/**
 * Compared against when the email is unknown, so a login for a missing
 * account takes as long as one with a wrong password.
 */
export function dummyPasswordHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(16).toString("hex"));
  return dummyHash;
}

export const MAX_PASSWORD_LENGTH = 128;

/** The one rule for every new password (register, reset, change). */
export function newPasswordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password minimal ${MIN_PASSWORD_LENGTH} karakter`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Password maksimal ${MAX_PASSWORD_LENGTH} karakter`;
  }
  return null;
}

/** No 0/O, 1/l/I: the admin reads it out or writes it on paper. */
const TEMP_ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const TEMP_PASSWORD_LENGTH = 12;

export function generateTempPassword(): string {
  let out = "";
  for (let i = 0; i < TEMP_PASSWORD_LENGTH; i++) {
    out += TEMP_ALPHABET[randomInt(TEMP_ALPHABET.length)];
  }
  return out;
}
