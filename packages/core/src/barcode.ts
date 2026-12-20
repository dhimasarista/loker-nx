import { randomInt } from "node:crypto";
import type { Database } from "./database.js";

/**
 * Static user barcodes: "LK" + 10 characters from an alphabet without the
 * look-alikes 0/O and 1/I, so a code read aloud or typed by hand still
 * works. 32^10 codes, so a collision is rare; the unique index catches it.
 */
export const BARCODE_PREFIX = "LK";
export const BARCODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const BARCODE_BODY_LENGTH = 10;

const BARCODE_PATTERN = new RegExp(
  `^${BARCODE_PREFIX}[${BARCODE_ALPHABET}]{${BARCODE_BODY_LENGTH}}$`,
);

/** Attempts before giving up on finding an unused code (never hit in practice). */
const MAX_ATTEMPTS = 20;

export type RandomIndex = (max: number) => number;

export function generateBarcode(random: RandomIndex = randomInt): string {
  let body = "";
  for (let i = 0; i < BARCODE_BODY_LENGTH; i++) {
    body += BARCODE_ALPHABET[random(BARCODE_ALPHABET.length)];
  }
  return BARCODE_PREFIX + body;
}

/**
 * What a keyboard-wedge scanner typed, cleaned up: whitespace and control
 * characters (the Enter or Tab suffix) removed, upper-cased. Null when the
 * result is not a barcode this system issues.
 */
export function normalizeBarcode(raw: string): string | null {
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[\s\u0000-\u001f\u007f]/g, "").toUpperCase();
  return BARCODE_PATTERN.test(cleaned) ? cleaned : null;
}

/** A code no user holds yet. */
export function newUniqueBarcode(
  db: Database,
  random: RandomIndex = randomInt,
): string {
  const taken = db.prepare("SELECT 1 FROM users WHERE barcode = ?");
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const code = generateBarcode(random);
    if (!taken.get(code)) return code;
  }
  throw new Error("cannot find an unused barcode");
}

/**
 * Gives every user without a barcode one. Runs after the migrations on every
 * open; on an up-to-date database it finds nothing.
 */
export function backfillBarcodes(db: Database): number {
  const rows = db
    .prepare("SELECT id FROM users WHERE barcode IS NULL")
    .all() as { id: string }[];
  const set = db.prepare("UPDATE users SET barcode = ? WHERE id = ?");
  for (const row of rows) set.run(newUniqueBarcode(db), row.id);
  return rows.length;
}
