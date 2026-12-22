/**
 * The Merker (%M) bit map of docs/spesifikasi-s7-plc.md. Four bytes of
 * Merker memory, one bit per locker (locker slot s = bit s, 0..5; locker
 * n = slot n - 1), one owner each:
 * - store (default MB10): loker-nx pulses bit s to store into locker s.
 * - take (default MB11): loker-nx pulses bit s to take out of locker s.
 * - door (default MB20): bit s carries the door switch of locker s. Proven on
 *   the real PLC (2026-12-22): bit 0 = door OPEN, bit 1 = door CLOSED; the
 *   level that means open is `doorOpenLevel` (default 0).
 * - occupied (default MB21): the PLC sets bit s while locker s is occupied.
 * Merker needs no data block, so optimized block access does not matter.
 */

import {
  DEFAULT_DOOR_DEBOUNCE_MS,
  MAX_DOOR_DEBOUNCE_MS,
  MIN_DOOR_DEBOUNCE_MS,
} from "./door-debounce.js";

export const DEFAULT_STORE_BYTE = 10;
export const DEFAULT_TAKE_BYTE = 11;
export const DEFAULT_DOOR_BYTE = 20;
export const DEFAULT_OCCUPIED_BYTE = 21;
/** How long loker-nx holds a command bit at 1. */
export const DEFAULT_PULSE_MS = 500;
export const MIN_PULSE_MS = 50;
export const MAX_PULSE_MS = 10_000;
export {
  DEFAULT_DOOR_DEBOUNCE_MS,
  MAX_DOOR_DEBOUNCE_MS,
  MIN_DOOR_DEBOUNCE_MS,
} from "./door-debounce.js";
/** Door bit value that means "open": the site PLC gives 0 (closed = 1). */
export const DEFAULT_DOOR_OPEN_LEVEL = 0;
/** Lockers the bytes carry: slots 0..5. */
export const REGISTER_SLOTS = 6;
/** Highest Merker byte number loker-nx accepts. */
export const MAX_MERKER_BYTE = 65_534;

/** Where the four bytes live and how long a command pulse lasts. */
export type MerkerMap = {
  readonly storeByte: number;
  readonly takeByte: number;
  readonly doorByte: number;
  readonly occupiedByte: number;
  readonly pulseMs: number;
  /** A door change counts after it was read the same this long (0 = off). */
  readonly doorDebounceMs: number;
  /** Door bit value that means open: 0 (site PLC) or 1 (older assumption). */
  readonly doorOpenLevel: 0 | 1;
};

export const DEFAULT_MERKER_MAP: MerkerMap = {
  storeByte: DEFAULT_STORE_BYTE,
  takeByte: DEFAULT_TAKE_BYTE,
  doorByte: DEFAULT_DOOR_BYTE,
  occupiedByte: DEFAULT_OCCUPIED_BYTE,
  pulseMs: DEFAULT_PULSE_MS,
  doorDebounceMs: DEFAULT_DOOR_DEBOUNCE_MS,
  doorOpenLevel: DEFAULT_DOOR_OPEN_LEVEL,
};

/** One Merker bit: `M<byte>.<bit>`. */
export type MerkerBit = {
  readonly byte: number;
  readonly bit: number;
};

export type MerkerBitWrite = MerkerBit & { readonly value: boolean };

/** The first problem of a map, or null when it is usable. */
export function merkerMapProblem(map: MerkerMap): string | null {
  const bytes = [
    ["storeByte", map.storeByte],
    ["takeByte", map.takeByte],
    ["doorByte", map.doorByte],
    ["occupiedByte", map.occupiedByte],
  ] as const;
  for (const [name, value] of bytes) {
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_MERKER_BYTE) {
      return `${name} must be 0..${MAX_MERKER_BYTE}, got ${value}`;
    }
  }
  if (new Set(bytes.map(([, value]) => value)).size !== bytes.length) {
    return `the four Merker bytes must be distinct, got ${bytes.map(([n, v]) => `${n}=${v}`).join(", ")}`;
  }
  const { pulseMs } = map;
  if (
    !Number.isSafeInteger(pulseMs) ||
    pulseMs < MIN_PULSE_MS ||
    pulseMs > MAX_PULSE_MS
  ) {
    return `pulseMs must be ${MIN_PULSE_MS}..${MAX_PULSE_MS}, got ${pulseMs}`;
  }
  const { doorDebounceMs } = map;
  if (
    !Number.isSafeInteger(doorDebounceMs) ||
    doorDebounceMs < MIN_DOOR_DEBOUNCE_MS ||
    doorDebounceMs > MAX_DOOR_DEBOUNCE_MS
  ) {
    return `doorDebounceMs must be ${MIN_DOOR_DEBOUNCE_MS}..${MAX_DOOR_DEBOUNCE_MS}, got ${doorDebounceMs}`;
  }
  if (map.doorOpenLevel !== 0 && map.doorOpenLevel !== 1) {
    return `doorOpenLevel must be 0 or 1, got ${String(map.doorOpenLevel)}`;
  }
  return null;
}

export function checkMerkerMap(map: MerkerMap): MerkerMap {
  const problem = merkerMapProblem(map);
  if (problem) throw new RangeError(problem);
  const {
    storeByte,
    takeByte,
    doorByte,
    occupiedByte,
    pulseMs,
    doorDebounceMs,
    doorOpenLevel,
  } = map;
  return {
    storeByte,
    takeByte,
    doorByte,
    occupiedByte,
    pulseMs,
    doorDebounceMs,
    doorOpenLevel,
  };
}

/**
 * The one place the door polarity is applied: turns the raw door byte into a
 * byte whose bit s is 1 while the door of slot s is open, whatever level the
 * PLC uses for open. Everything after the read works on this byte.
 */
export function openDoorBits(rawByte: number, openLevel: 0 | 1): number {
  const byte = rawByte & ((1 << REGISTER_SLOTS) - 1);
  return openLevel === 1 ? byte : ~byte & ((1 << REGISTER_SLOTS) - 1);
}

export function isSlot(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < REGISTER_SLOTS;
}

export function bitOf(byte: number, bit: number): boolean {
  return ((byte >> bit) & 1) === 1;
}

/** "M10.3" */
export function merkerLabel(bit: MerkerBit): string {
  return `M${bit.byte}.${bit.bit}`;
}

/** Every command bit (store and take, all slots), for clearing in one go. */
export function commandBits(map: MerkerMap): MerkerBit[] {
  const bits: MerkerBit[] = [];
  for (const byte of [map.storeByte, map.takeByte]) {
    for (let bit = 0; bit < REGISTER_SLOTS; bit++) bits.push({ byte, bit });
  }
  return bits;
}
