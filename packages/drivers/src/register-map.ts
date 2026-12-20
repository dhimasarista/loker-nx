/**
 * The CMD/FB word map of docs/spesifikasi-s7-plc.md. Two 16-bit words in the
 * PLC's data block `dbLoker`, one owner each:
 * - `Cmd` (default DB10.DBW0), written by loker-nx, read by the PLC program.
 * - `Fb` (default DB10.DBW2), written by the PLC program, read by loker-nx.
 * Locker slot s (0..5, the locker's `coil` column; locker n = s + 1) owns
 * bits 2s and 2s+1 of both words. Bit 15 is each side's heartbeat.
 */

/** Default data block number of `dbLoker`. */
export const DEFAULT_S7_DB = 10;
/** Default byte offset of `Cmd` in the data block. */
export const DEFAULT_CMD_OFFSET = 0;
/** Default byte offset of `Fb` in the data block. */
export const DEFAULT_FB_OFFSET = 2;
/** Lockers the two words can carry: slots 0..5. */
export const REGISTER_SLOTS = 6;
/** SYS_HB in CMD and PLC_HB in FB. */
export const HEARTBEAT_BIT = 15;

const WORD_MASK = 0xffff;

function checkSlot(slot: number): number {
  if (!Number.isInteger(slot) || slot < 0 || slot >= REGISTER_SLOTS) {
    throw new RangeError(
      `register slot must be 0..${REGISTER_SLOTS - 1}, got ${slot}`,
    );
  }
  return slot;
}

/** CMD bit OPEN_REQ of a slot; FB bit OPEN_ACK sits at the same position. */
export function requestBit(slot: number): number {
  return 2 * checkSlot(slot);
}

/** CMD bit IN_USE of a slot; FB bit DOOR_OPEN sits at the same position. */
export function stateBit(slot: number): number {
  return 2 * checkSlot(slot) + 1;
}

export function isSlot(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < REGISTER_SLOTS;
}

export function bitOf(word: number, bit: number): boolean {
  return ((word >> bit) & 1) === 1;
}

export type CmdBits = {
  /** Slots with OPEN_REQ = 1. */
  readonly requests: Iterable<number>;
  /** Slots with IN_USE = 1. */
  readonly inUse: Iterable<number>;
  readonly sysHb: boolean;
};

/** Packs the CMD word. Bits 12..14 stay 0. */
export function packCmd(bits: CmdBits): number {
  let word = 0;
  for (const slot of bits.requests) word |= 1 << requestBit(slot);
  for (const slot of bits.inUse) word |= 1 << stateBit(slot);
  if (bits.sysHb) word |= 1 << HEARTBEAT_BIT;
  return word & WORD_MASK;
}

export type FbBits = {
  /** OPEN_ACK per slot, index = slot. */
  readonly acks: readonly boolean[];
  /** DOOR_OPEN per slot, index = slot (true = open). */
  readonly doorsOpen: readonly boolean[];
  readonly plcHb: boolean;
};

/** Unpacks the FB word; reserved bits 12..14 are ignored. */
export function unpackFb(word: number): FbBits {
  const slots = Array.from({ length: REGISTER_SLOTS }, (_, s) => s);
  return {
    acks: slots.map((s) => bitOf(word, requestBit(s))),
    doorsOpen: slots.map((s) => bitOf(word, stateBit(s))),
    plcHb: bitOf(word, HEARTBEAT_BIT),
  };
}

/** Packs an FB word the way the PLC program does; for tests and bench tools. */
export function packFb(bits: {
  readonly acks?: Iterable<number>;
  readonly doorsOpen?: Iterable<number>;
  readonly plcHb?: boolean;
}): number {
  let word = 0;
  for (const slot of bits.acks ?? []) word |= 1 << requestBit(slot);
  for (const slot of bits.doorsOpen ?? []) word |= 1 << stateBit(slot);
  if (bits.plcHb) word |= 1 << HEARTBEAT_BIT;
  return word & WORD_MASK;
}
