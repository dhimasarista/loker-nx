import { createHash, timingSafeEqual } from "node:crypto";
import { getEnv } from "./env";

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Hashing first gives equal lengths, so the compare leaks neither content nor length. */
export function tokensMatch(expected: string, actual: string): boolean {
  return timingSafeEqual(digest(expected), digest(actual));
}

export function isKioskAuthorized(
  headers: Headers,
  expected: string = getEnv().KIOSK_TOKEN,
): boolean {
  const header = headers.get("authorization") ?? "";
  const match = /^Bearer (.+)$/.exec(header);
  if (!match?.[1]) return false;
  return tokensMatch(expected, match[1]);
}
