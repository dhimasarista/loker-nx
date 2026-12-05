/** Reads a text field; files and missing fields become "". */
export function formText(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

/** Parses a whole-number field; anything else is NaN so validation rejects it. */
export function formInt(formData: FormData, key: string): number {
  const raw = formText(formData, key).trim();
  return /^-?\d+$/.test(raw) ? Number(raw) : Number.NaN;
}
