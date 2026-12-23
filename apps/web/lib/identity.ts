/** What the shell (sidebar, header) shows about the signed-in user. */
export type Identity = {
  readonly name: string;
  /** Email, else NIM. */
  readonly label: string;
  readonly role: "user" | "admin";
};

/** Email, else NIM: what to call an account in titles, messages and the header. */
export function userLabel(user: {
  readonly email: string | null;
  readonly nim: string | null;
}): string {
  return user.email ?? user.nim ?? "";
}

export function initials(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
  return letters || "?";
}
