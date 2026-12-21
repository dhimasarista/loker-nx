import type { MerkerBitWrite } from "./merker-map.js";

/**
 * The slice of an S7 client (S7comm over ISO-on-TCP, PUT/GET) the S7 driver
 * needs. @loker/plc-runtime wraps `nodes7` behind it; tests pass a fake.
 *
 * Every call must settle within a bounded time. After any rejection the
 * link counts as disconnected: the driver calls close() and later
 * connect() again.
 */
export interface S7Link {
  /** Opens TCP, the COTP connection and the S7 communication setup. */
  connect(): Promise<void>;
  /** Reads whole Merker bytes (MB<n>), one per number, in order. */
  readMerkerBytes(bytes: readonly number[]): Promise<number[]>;
  /**
   * Writes single Merker bits (M<byte>.<bit>), in one request. Other bits of
   * the same byte are never touched.
   */
  writeMerkerBits(writes: readonly MerkerBitWrite[]): Promise<void>;
  /** Drops the connection and every timer; safe to call at any time. */
  close(): Promise<void>;
}

export type S7ErrorCode =
  | "connect_failed"
  | "timeout"
  | "read_failed"
  | "write_failed"
  | "not_connected"
  | "busy";

export class S7Error extends Error {
  constructor(
    readonly code: S7ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "S7Error";
  }
}
