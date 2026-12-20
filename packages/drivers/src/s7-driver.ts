import {
  RegisterLink,
  checkInt,
  type RegisterLinkOptions,
} from "./register-link.js";
import type { S7Link } from "./s7-link.js";
import { describeError } from "./types.js";

/** CMD is rewritten at least this often even when it did not change. */
export const CMD_REFRESH_MS = 1000;
/** First wait after a failed exchange; doubles up to MAX_BACKOFF_MS. */
export const MIN_BACKOFF_MS = 1000;
export const MAX_BACKOFF_MS = 10_000;
/** A last CMD write on stop (OPEN_REQ cleared) may take at most this long. */
const STOP_WRITE_MS = 1000;

/** Where the two words live in the PLC: data block and byte offsets. */
export type S7Words = {
  readonly db: number;
  readonly cmdOffset: number;
  readonly fbOffset: number;
};

export type S7DriverLog = {
  info(message: string, context?: Readonly<Record<string, unknown>>): void;
  warn(message: string, context?: Readonly<Record<string, unknown>>): void;
};

export type S7DriverOptions = RegisterLinkOptions &
  S7Words & {
    readonly link: S7Link;
    readonly pollMs: number;
    readonly log?: S7DriverLog;
    readonly minBackoffMs?: number;
    readonly maxBackoffMs?: number;
  };

export type S7LinkStatus = {
  readonly connected: boolean;
  /** Epoch ms of the last complete exchange. */
  readonly lastExchangeAt: number | null;
  readonly lastError: string | null;
  readonly lastErrorAt: number | null;
};

const silent: S7DriverLog = { info: () => undefined, warn: () => undefined };

/**
 * DRIVER=s7: loker-nx is the active S7 client and polls the PLC's data
 * block. Every `pollMs` one exchange reads CMD and FB in one request, feeds
 * FB to the register lifecycle and writes CMD when it changed, right after
 * (re)connecting, and at least every second (SYS_HB). A failed exchange
 * takes the link offline, closes it and retries after 1 s, doubling to
 * 10 s. Nothing ever throws out of the poll loop.
 */
export class S7Driver extends RegisterLink {
  private readonly link: S7Link;
  private readonly words: S7Words;
  private readonly pollMs: number;
  private readonly log: S7DriverLog;
  private readonly minBackoffMs: number;
  private readonly maxBackoffMs: number;
  private running = false;
  private connected = false;
  private cancelNext: (() => void) | null = null;
  private inFlight: Promise<number> | null = null;
  private backoffMs = 0;
  private lastWritten: number | null = null;
  private lastWriteAt = Number.NEGATIVE_INFINITY;
  private lastError: { message: string; at: number } | null = null;

  constructor(options: S7DriverOptions) {
    super(options);
    this.link = options.link;
    this.words = checkWords(options);
    this.pollMs = checkInt("pollMs", options.pollMs, options.pollMs);
    this.log = options.log ?? silent;
    this.minBackoffMs = checkInt(
      "minBackoffMs",
      options.minBackoffMs,
      MIN_BACKOFF_MS,
    );
    this.maxBackoffMs = Math.max(
      this.minBackoffMs,
      checkInt("maxBackoffMs", options.maxBackoffMs, MAX_BACKOFF_MS),
    );
  }

  /**
   * Starts polling. Resolves once the first exchange settled (succeeded or
   * failed, within the link timeout), so a caller can wait for the first
   * real state before reading it. Never rejects.
   */
  start(): Promise<void> {
    if (this.running) return Promise.resolve();
    this.running = true;
    const first = this.loop();
    return this.inFlight ? this.inFlight.then(() => undefined) : first;
  }

  /**
   * Stops polling, fails waiting unlocks, writes CMD once more without
   * OPEN_REQ (best effort) and closes the connection.
   */
  async stop(): Promise<void> {
    this.running = false;
    this.cancelNext?.();
    this.cancelNext = null;
    await this.inFlight;
    this.close();
    if (this.connected) {
      await withTimeout(
        this.link.writeWord(
          this.words.db,
          this.words.cmdOffset,
          this.cmdWord(),
        ),
        STOP_WRITE_MS,
      ).catch(() => undefined);
    }
    this.connected = false;
    await this.link.close().catch(() => undefined);
  }

  status(): S7LinkStatus {
    return {
      connected: this.connected,
      lastExchangeAt: this.lastExchangeAt(),
      lastError: this.lastError?.message ?? null,
      lastErrorAt: this.lastError?.at ?? null,
    };
  }

  /** One exchange; resolves with the delay before the next. Never rejects. */
  async exchange(): Promise<number> {
    const { db, cmdOffset, fbOffset } = this.words;
    try {
      if (!this.connected) {
        await this.link.connect();
        this.connected = true;
        // A fresh connection rewrites CMD: OPEN_REQ as we hold them now.
        this.lastWritten = null;
        this.log.info("S7 link connected");
      }
      const [, fb] = await this.link.readWords(db, [cmdOffset, fbOffset]);
      if (fb === undefined) throw new Error("FB missing from the S7 read");
      this.feedback(fb);
      await this.writeCmdIfDue();
      this.exchanged();
      if (this.backoffMs > 0) this.log.info("S7 link back online");
      this.backoffMs = 0;
      return this.pollMs;
    } catch (error) {
      return this.fail(describeError(error));
    }
  }

  private async writeCmdIfDue(): Promise<void> {
    const cmd = this.cmdWord();
    const now = this.clock();
    if (cmd === this.lastWritten && now - this.lastWriteAt < CMD_REFRESH_MS) {
      return;
    }
    const { db, cmdOffset } = this.words;
    await this.link.writeWord(db, cmdOffset, cmd);
    this.lastWritten = cmd;
    this.lastWriteAt = now;
  }

  private async fail(message: string): Promise<number> {
    const first = this.backoffMs === 0;
    this.backoffMs = first
      ? this.minBackoffMs
      : Math.min(this.maxBackoffMs, this.backoffMs * 2);
    this.lastError = { message, at: this.clock() };
    this.linkDown(message);
    this.connected = false;
    const context = { error: message, retryInMs: this.backoffMs };
    // Once per failure streak at warn level; the retries are quieter.
    if (first) this.log.warn("S7 link failed", context);
    else this.log.info("S7 link retry failed", context);
    await this.link.close().catch(() => undefined);
    return this.backoffMs;
  }

  private async loop(): Promise<void> {
    this.cancelNext = null;
    if (!this.running) return;
    this.inFlight = this.exchange();
    const delay = await this.inFlight;
    this.inFlight = null;
    if (this.running) {
      this.cancelNext = this.schedule(() => void this.loop(), delay);
    }
  }
}

const MAX_OFFSET = 65_534;
const MAX_DB = 65_535;

function checkWords(words: S7Words): S7Words {
  const { db, cmdOffset, fbOffset } = words;
  if (!Number.isSafeInteger(db) || db < 1 || db > MAX_DB) {
    throw new RangeError(`db must be 1..${MAX_DB}, got ${db}`);
  }
  for (const [name, value] of [
    ["cmdOffset", cmdOffset],
    ["fbOffset", fbOffset],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_OFFSET) {
      throw new RangeError(`${name} must be 0..${MAX_OFFSET}, got ${value}`);
    }
  }
  if (Math.abs(cmdOffset - fbOffset) < 2) {
    throw new RangeError(
      `CMD (offset ${cmdOffset}) and FB (offset ${fbOffset}) overlap`,
    );
  }
  return { db, cmdOffset, fbOffset };
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
