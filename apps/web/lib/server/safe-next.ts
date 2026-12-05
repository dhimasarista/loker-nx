export const DEFAULT_AFTER_LOGIN = "/app/dashboard";

const MAX_NEXT_LENGTH = 512;
const UNSAFE_CHARS = /[\\\u0000-\u001f\u007f]/;

/**
 * Only same-site relative paths survive: must start with a single "/", no
 * protocol-relative "//", no backslashes or control characters.
 */
export function safeNextPath(raw: unknown): string {
  if (typeof raw !== "string" || raw.length === 0) return DEFAULT_AFTER_LOGIN;
  if (raw.length > MAX_NEXT_LENGTH) return DEFAULT_AFTER_LOGIN;
  if (!raw.startsWith("/") || raw.startsWith("//")) return DEFAULT_AFTER_LOGIN;
  if (UNSAFE_CHARS.test(raw)) return DEFAULT_AFTER_LOGIN;
  return raw;
}
