/** What the shell (sidebar, header) shows about the signed-in user. */
export type Identity = {
  readonly name: string;
  readonly email: string;
  readonly role: "user" | "admin";
};

export function initials(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
  return letters || "?";
}
