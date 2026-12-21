import {
  MAX_MERKER_BYTE,
  REGISTER_SLOTS,
  bitOf,
  type MerkerMap,
} from "./merker-map.js";

/**
 * Optional extra feedback signals the PLC may add later (docs/spesifikasi-s7-plc.md,
 * section "Sinyal umpan balik tambahan"). They are read only: loker-nx never
 * writes these addresses. No signal configured = the feature is off.
 */

export const SIGNAL_KINDS = ["info", "fault", "heartbeat", "done"] as const;
export type SignalKind = (typeof SIGNAL_KINDS)[number];
export const SIGNAL_SCOPES = ["global", "locker"] as const;
export type SignalScope = (typeof SIGNAL_SCOPES)[number];

export const MAX_EXTRA_SIGNALS = 16;
export const MIN_HEARTBEAT_TIMEOUT_S = 2;
export const MAX_HEARTBEAT_TIMEOUT_S = 60;
export const DEFAULT_HEARTBEAT_TIMEOUT_S = 5;
export const MIN_DONE_TIMEOUT_MS = 200;
export const MAX_DONE_TIMEOUT_MS = 30_000;
export const DEFAULT_DONE_TIMEOUT_MS = 3000;

/** One configured signal. A locker-scope signal covers 6 consecutive bits. */
export type ExtraSignal = {
  readonly key: string;
  readonly label: string;
  readonly byte: number;
  /** Global: the bit. Locker scope: the bit of locker 1 (locker n = bit + n - 1). */
  readonly bit: number;
  readonly scope: SignalScope;
  readonly kind: SignalKind;
  readonly activeHigh: boolean;
};

/** One bit of one signal as last read (a locker-scope signal has 6 entries). */
export type ExtraFeedbackEntry = {
  readonly key: string;
  readonly label: string;
  readonly kind: SignalKind;
  readonly scope: SignalScope;
  /** "M22.3" */
  readonly address: string;
  /** 1..6 for a locker-scope signal, otherwise null. */
  readonly locker: number | null;
  /** After polarity; null while the PLC has not been read (or is offline). */
  readonly active: boolean | null;
  /** Epoch ms of the last change this program saw; null = none seen yet. */
  readonly changedAt: number | null;
  /** The raw bit, before polarity; null = unknown. */
  readonly raw: boolean | null;
};

const KEY_PATTERN = /^[a-z][a-z0-9_-]{0,31}$/;
const ADDRESS_PATTERN = /^M(\d{1,5})\.([0-7])$/i;
const MAX_LABEL = 60;

export function signalAddress(byte: number, bit: number): string {
  return `M${byte}.${bit}`;
}

/** Bits a signal occupies. */
export function signalWidth(signal: Pick<ExtraSignal, "scope">): number {
  return signal.scope === "locker" ? REGISTER_SLOTS : 1;
}

export type ParsedSignals =
  | { readonly ok: true; readonly signals: readonly ExtraSignal[] }
  | { readonly ok: false; readonly issues: readonly string[] };

type RawSignal = Record<string, unknown>;

function parseOne(raw: unknown, index: number, issues: string[]) {
  const where = `signal ${index + 1}`;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    issues.push(`${where} must be an object`);
    return null;
  }
  const r = raw as RawSignal;
  const key = typeof r.key === "string" ? r.key.trim() : "";
  const label = typeof r.label === "string" ? r.label.trim() : "";
  const address = typeof r.address === "string" ? r.address.trim() : "";
  const match = ADDRESS_PATTERN.exec(address);
  const scope = r.scope ?? "global";
  const activeHigh = r.activeHigh ?? true;
  const before = issues.length;
  if (!KEY_PATTERN.test(key)) {
    issues.push(
      `${where}: key must be a slug like "pump-fault" (a-z, 0-9, - _)`,
    );
  }
  if (label === "" || label.length > MAX_LABEL) {
    issues.push(`${where}: label is required, at most ${MAX_LABEL} characters`);
  }
  if (!match) {
    issues.push(`${where}: address must look like M22.0 (bit 0 to 7)`);
  }
  if (!SIGNAL_SCOPES.includes(scope as SignalScope)) {
    issues.push(`${where}: scope must be global or locker`);
  }
  if (!SIGNAL_KINDS.includes(r.kind as SignalKind)) {
    issues.push(`${where}: kind must be ${SIGNAL_KINDS.join(", ")}`);
  }
  if (typeof activeHigh !== "boolean") {
    issues.push(`${where}: activeHigh must be true or false`);
  }
  if (issues.length > before || !match) return null;
  return {
    key,
    label,
    byte: Number(match[1]),
    bit: Number(match[2]),
    scope: scope as SignalScope,
    kind: r.kind as SignalKind,
    activeHigh: activeHigh as boolean,
  } satisfies ExtraSignal;
}

/** Bit positions (byte*8+bit) a signal covers, or null when it runs off the byte. */
function positions(signal: ExtraSignal): number[] | null {
  const width = signalWidth(signal);
  if (signal.bit + width > 8) return null;
  return Array.from(
    { length: width },
    (_, i) => signal.byte * 8 + signal.bit + i,
  );
}

/**
 * Checks a list of signals against the rest of the Merker map: addresses
 * valid, unique, not overlapping the command bytes or the used door and
 * occupied bits. Returns every problem found.
 */
export function signalProblems(
  signals: readonly ExtraSignal[],
  map: Pick<MerkerMap, "storeByte" | "takeByte" | "doorByte" | "occupiedByte">,
): string[] {
  const issues: string[] = [];
  if (signals.length > MAX_EXTRA_SIGNALS) {
    issues.push(`at most ${MAX_EXTRA_SIGNALS} signals, got ${signals.length}`);
  }
  const keys = new Set<string>();
  const used = new Map<number, string>();
  for (const signal of signals) {
    if (keys.has(signal.key)) issues.push(`duplicate key "${signal.key}"`);
    keys.add(signal.key);
    if (signal.byte > MAX_MERKER_BYTE) {
      issues.push(`${signal.key}: byte must be 0..${MAX_MERKER_BYTE}`);
    }
    if (signal.byte === map.storeByte || signal.byte === map.takeByte) {
      issues.push(
        `${signal.key}: ${signalAddress(signal.byte, signal.bit)} is in a command byte (MB${map.storeByte}, MB${map.takeByte}); extra signals are read only and must not use them`,
      );
    }
    const covered = positions(signal);
    if (!covered) {
      issues.push(
        `${signal.key}: a locker signal needs 6 consecutive bits in one byte, so its start bit must be 0, 1 or 2`,
      );
      continue;
    }
    for (const position of covered) {
      const byte = Math.floor(position / 8);
      const bit = position % 8;
      const feedbackByte = byte === map.doorByte || byte === map.occupiedByte;
      if (feedbackByte && bit < REGISTER_SLOTS) {
        issues.push(
          `${signal.key}: ${signalAddress(byte, bit)} is a door or occupied bit already in use`,
        );
      }
      const owner = used.get(position);
      if (owner !== undefined) {
        issues.push(
          `${signal.key}: ${signalAddress(byte, bit)} is already used by ${owner}`,
        );
      }
      used.set(position, signal.key);
    }
  }
  const count = (kind: SignalKind) =>
    signals.filter((s) => s.kind === kind).length;
  if (count("heartbeat") > 1)
    issues.push("only one heartbeat signal is allowed");
  if (count("done") > 1) issues.push("only one done signal is allowed");
  for (const s of signals) {
    if (s.kind === "heartbeat" && s.scope !== "global") {
      issues.push(`${s.key}: a heartbeat signal must have scope global`);
    }
    if (s.kind === "done" && s.scope !== "locker") {
      issues.push(`${s.key}: a done signal must have scope locker`);
    }
  }
  return [...new Set(issues)];
}

/**
 * Parses the stored text (a JSON array) into signals and validates it.
 * Blank text is "no signals" (the feature is off).
 */
export function parseExtraSignals(
  text: string | null | undefined,
  map: Pick<MerkerMap, "storeByte" | "takeByte" | "doorByte" | "occupiedByte">,
): ParsedSignals {
  const trimmed = text?.trim() ?? "";
  if (trimmed === "") return { ok: true, signals: [] };
  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch {
    return { ok: false, issues: ["the extra signals must be valid JSON"] };
  }
  if (!Array.isArray(data)) {
    return { ok: false, issues: ["the extra signals must be a list"] };
  }
  const issues: string[] = [];
  const signals: ExtraSignal[] = [];
  data.forEach((raw, index) => {
    const one = parseOne(raw, index, issues);
    if (one) signals.push(one);
  });
  if (issues.length > 0) return { ok: false, issues };
  const problems = signalProblems(signals, map);
  if (problems.length > 0) return { ok: false, issues: problems };
  return { ok: true, signals };
}

/** The Merker bytes the signals need, each once, in the order first needed. */
export function signalBytes(signals: readonly ExtraSignal[]): number[] {
  return [...new Set(signals.map((s) => s.byte))];
}

/** Every bit of every signal, as unread entries. */
export function emptyEntries(
  signals: readonly ExtraSignal[],
): ExtraFeedbackEntry[] {
  return signals.flatMap((signal) =>
    Array.from({ length: signalWidth(signal) }, (_, i) => ({
      key: signal.key,
      label: signal.label,
      kind: signal.kind,
      scope: signal.scope,
      address: signalAddress(signal.byte, signal.bit + i),
      locker: signal.scope === "locker" ? i + 1 : null,
      active: null,
      changedAt: null,
      raw: null,
    })),
  );
}

/**
 * Splits the read bytes into bits. A bit that differs from the previous raw
 * value gets `changedAt = now`; the first reading is not a change. Pure:
 * returns new entries.
 */
export function applyReading(
  signals: readonly ExtraSignal[],
  previous: readonly ExtraFeedbackEntry[],
  bytes: ReadonlyMap<number, number>,
  now: number,
): ExtraFeedbackEntry[] {
  const before = new Map(previous.map((e) => [e.address, e]));
  return emptyEntries(signals).map((entry) => {
    const signal = signals.find((s) => s.key === entry.key);
    const [, byteText, bitText] = /^M(\d+)\.(\d)$/.exec(entry.address) ?? [];
    const value = bytes.get(Number(byteText));
    if (!signal || value === undefined) return entry;
    const raw = bitOf(value, Number(bitText));
    const old = before.get(entry.address);
    const changed =
      old?.raw !== null && old?.raw !== undefined && old.raw !== raw;
    return {
      ...entry,
      raw,
      active: raw === signal.activeHigh,
      changedAt: changed ? now : (old?.changedAt ?? null),
    };
  });
}
