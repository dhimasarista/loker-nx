import { appendAudit } from "./audit.js";
import type { Database } from "./database.js";
import { fail, iso, ok, type Result } from "./result.js";

/**
 * Contact details on the HMI's Bantuan overlay. Admins edit them on the
 * Sistem page; the texts are shown to locker users exactly as saved, so they
 * are plain Indonesian written by the site. Empty fields are not shown.
 */
export type HelpSettings = {
  readonly title: string;
  readonly contactName: string;
  readonly phone: string;
  readonly whatsapp: string;
  readonly email: string;
  readonly hours: string;
  readonly note: string;
};

export const HELP_FIELDS = [
  "title",
  "contactName",
  "phone",
  "whatsapp",
  "email",
  "hours",
  "note",
] as const satisfies readonly (keyof HelpSettings)[];

export const HELP_MAX_LENGTH: Readonly<Record<keyof HelpSettings, number>> = {
  title: 60,
  contactName: 80,
  phone: 20,
  whatsapp: 20,
  email: 254,
  hours: 80,
  note: 240,
};

export const DEFAULT_HELP_TITLE = "Butuh bantuan?";
/** Shown when nothing else is filled, so the overlay never looks empty. */
export const DEFAULT_HELP_NOTE = "Hubungi petugas di lokasi.";

export const DEFAULT_HELP: HelpSettings = {
  title: DEFAULT_HELP_TITLE,
  contactName: "",
  phone: "",
  whatsapp: "",
  email: "",
  hours: "",
  note: "",
};

const KEY = "help";
const PHONE_PATTERN = /^\+?[0-9]+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Saved contact details, or the defaults when none were saved yet. */
export function getHelpSettings(db: Database): HelpSettings {
  const row = db
    .prepare("SELECT value FROM app_settings WHERE key = ?")
    .get(KEY) as { value: string } | undefined;
  if (!row) return DEFAULT_HELP;
  try {
    const parsed = JSON.parse(row.value) as Record<string, unknown>;
    const out = { ...DEFAULT_HELP };
    for (const field of HELP_FIELDS) out[field] = readString(parsed[field]);
    if (out.title === "") out.title = DEFAULT_HELP_TITLE;
    return out;
  } catch {
    // A damaged row falls back to the defaults; the admin saves it again.
    return DEFAULT_HELP;
  }
}

/** Trims every field; phone numbers lose spaces and dashes typed for readability. */
export function normalizeHelp(input: Partial<HelpSettings>): HelpSettings {
  const out = { ...DEFAULT_HELP };
  for (const field of HELP_FIELDS) out[field] = (input[field] ?? "").trim();
  out.phone = out.phone.replace(/[\s()-]/g, "");
  out.whatsapp = out.whatsapp.replace(/[\s()-]/g, "");
  return out;
}

function validate(help: HelpSettings): string | null {
  for (const field of HELP_FIELDS) {
    if (help[field].length > HELP_MAX_LENGTH[field]) {
      return `${field}: at most ${HELP_MAX_LENGTH[field]} characters`;
    }
  }
  for (const field of ["phone", "whatsapp"] as const) {
    if (help[field] !== "" && !PHONE_PATTERN.test(help[field])) {
      return `${field}: digits and an optional leading + only`;
    }
  }
  if (help.email !== "" && !EMAIL_PATTERN.test(help.email)) {
    return "email: not a valid address";
  }
  return null;
}

export function saveHelpSettings(
  db: Database,
  input: Partial<HelpSettings>,
  actor: string,
  now: Date,
): Result<HelpSettings> {
  const help = normalizeHelp(input);
  const problem = validate(help);
  if (problem) return fail("validation_failed", problem);
  const stored = { ...help, title: help.title || DEFAULT_HELP_TITLE };
  db.prepare(
    `INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(KEY, JSON.stringify(stored), iso(now));
  appendAudit(db, { actor, action: "help_save", result: "ok" }, now);
  return ok(stored);
}

export type HelpLine = {
  readonly key: Exclude<keyof HelpSettings, "title">;
  readonly label: string;
  readonly value: string;
  /** Phone numbers are shown large so they can be read from a step back. */
  readonly large: boolean;
};

const LINE_LABELS: Readonly<Record<HelpLine["key"], string>> = {
  contactName: "Petugas",
  phone: "Telepon",
  whatsapp: "WhatsApp",
  email: "Email",
  hours: "Jam layanan",
  note: "",
};

/**
 * What the Bantuan overlay shows: the filled fields in a fixed order, or the
 * default line when nothing is filled.
 */
export function helpLines(help: HelpSettings): HelpLine[] {
  const keys: HelpLine["key"][] = [
    "contactName",
    "phone",
    "whatsapp",
    "email",
    "hours",
    "note",
  ];
  const lines = keys
    .filter((key) => help[key].trim() !== "")
    .map((key) => ({
      key,
      label: LINE_LABELS[key],
      value: help[key].trim(),
      large: key === "phone" || key === "whatsapp",
    }));
  if (lines.length > 0) return lines;
  return [{ key: "note", label: "", value: DEFAULT_HELP_NOTE, large: false }];
}
